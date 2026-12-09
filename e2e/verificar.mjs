// Verificação ponta a ponta (headless): logins, venda offline, sincronização sem duplicar, painel, screenshots.
// Uso: cd e2e && npm install && BASE_URL=http://localhost:8080 CHROME=/caminho/do/chrome node verificar.mjs
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const ok = (c, m) => { if (!c) { console.error('FALHOU: ' + m); process.exitCode = 1; } else console.log('OK: ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiLogin(email, senha) {
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha }) });
  return { status: r.status, ...(await r.json()) };
}
async function apiGet(token, path) { const r = await fetch(BASE + '/api' + path, { headers: { authorization: 'Bearer ' + token } }); return { status: r.status, body: await r.json() }; }

await mkdir('../docs', { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

// ---------- 0) Screenshot da tela "Usuários e permissões" (desktop) ----------
{
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Fortaleza' });
  const p = await c.newPage();
  await p.goto(BASE + '/');
  await p.getByRole('button', { name: 'Gestor' }).click();
  await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByText('Painel consolidado').waitFor();
  await p.getByRole('link', { name: 'Usuários' }).click();
  await p.getByRole('heading', { name: 'Usuários e permissões' }).waitFor();
  await p.locator('.cartao.usuario', { hasText: 'operador.centro@modelo.test' }).getByRole('button', { name: 'Editar' }).click();
  await p.getByRole('table', { name: 'Permissões por área' }).waitFor();
  await p.addStyleTag({ content: '.menu{position:static !important}' }); // menu fixo atrapalha a captura de página inteira
  await sleep(600);
  await p.screenshot({ path: '../docs/usuarios-permissoes-desktop.png', fullPage: true });
  ok(true, 'screenshot usuarios-permissoes-desktop.png');
  await c.close();
}

// ---------- 1) Regras de perfil na API ----------
const g = await apiLogin('gestor@modelo.test', 'gestor123');
const o = await apiLogin('operador.centro@modelo.test', 'operador123');
ok(g.token && g.usuario.perfil === 'gestor', 'login gestor');
ok(o.token && o.usuario.perfil === 'operador', 'login operador Centro');
ok((await apiLogin('gestor@modelo.test', 'errada')).status === 401, 'senha errada recusada');
const pg = await apiGet(g.token, '/painel');
const po = await apiGet(o.token, '/painel?quiosque_id=999');
ok(pg.body.quiosques.length === 3, 'gestor vê 3 quiosques no painel');
ok(po.body.quiosques.length === 1 && po.body.quiosques[0].id === o.usuario.quiosque_id, 'operador vê só o próprio quiosque (mesmo pedindo outro)');
ok((await apiGet(o.token, '/itens')).status === 403, 'operador não acessa cadastros');
const outro = pg.body.quiosques.find((q) => q.id !== o.usuario.quiosque_id).id;
const rej = await fetch(BASE + '/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + o.token },
  body: JSON.stringify({ ops: [{ id: crypto.randomUUID(), tipo: 'saida', quiosque_id: outro, itens: [{ item_id: 1, qtd: 1 }] }] }) }).then((r) => r.json());
ok(rej.rejeitadas.length === 1, 'operador não lança em outro quiosque: ' + rej.rejeitadas[0]?.erro);

// sanidade do painel: sugestão = consumo × prazo + mínimo − saldo
const linhas = pg.body.linhas;
const erroSug = linhas.filter((l) => { const b = l.consumo_diario * l.prazo + l.minimo - l.saldo; return b > 0.2 && Math.abs(l.sugestao - b) > 1.01; });
ok(erroSug.length === 0, 'fórmula da sugestão confere em ' + linhas.length + ' linhas');
ok(linhas.filter((l) => l.abaixo_minimo).length >= 3, 'há itens abaixo do mínimo: ' + linhas.filter((l) => l.abaixo_minimo).map((l) => l.quiosque.replace('Quiosque ', '') + '/' + l.item).join(', '));
ok(pg.body.vencendo.length >= 2, 'há lotes vencendo em até 7 dias: ' + pg.body.vencendo.length);
ok(linhas.every((l) => l.saldo >= -0.001), 'nenhum saldo negativo');

// ---------- 2) Venda OFFLINE pelo operador (celular) ----------
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Fortaleza' });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(BASE + '/');
await page.getByRole('button', { name: 'Operador · Centro' }).click();
await page.getByRole('button', { name: 'Entrar' }).click();
await page.getByRole('button', { name: 'Registrar venda' }).waitFor();
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload(); // garante página controlada pelo service worker
await page.getByRole('button', { name: 'Registrar venda' }).waitFor();
ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker ativo');

const tokenO = o.token;
const antes = (await apiGet(tokenO, '/relatorios/movimentos?tipo=venda')).body.linhas.length;
const saldoAntes = (await apiGet(tokenO, '/painel')).body.linhas.find((l) => l.item === 'Polpa de açaí').saldo;

await ctx.setOffline(true);
await page.getByTestId('status-rede').filter({ hasText: 'Sem internet' }).waitFor();
await page.getByRole('button', { name: 'Adicionar Açaí 500 ml', exact: true }).click();
await page.getByRole('button', { name: 'Adicionar Açaí 500 ml', exact: true }).click();
await page.getByRole('button', { name: 'Adicionar Açaí 300 ml' }).click();
await page.getByRole('button', { name: 'Registrar venda' }).click();
await page.getByTestId('badge-pendente').waitFor();
ok((await page.getByTestId('badge-pendente').innerText()).includes('1 pendente'), 'badge "pendente de sincronizar" aparece offline');
// recarregar SEM internet: app abre pelo service worker e a fila continua lá
await page.reload();
await page.getByRole('button', { name: 'Registrar venda' }).waitFor();
ok(await page.getByTestId('badge-pendente').isVisible(), 'app abre offline (service worker) e mantém a fila (IndexedDB)');
await page.screenshot({ path: '../docs/operador-offline-mobile.png' });
const filaAntes = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('estoque-modelo'); r.onsuccess = () => { const q = r.result.transaction('fila').objectStore('fila').getAll(); q.onsuccess = () => res(q.result); }; }));
ok((await apiGet(tokenO, '/relatorios/movimentos?tipo=venda')).body.linhas.length === antes, 'nada chegou ao servidor enquanto offline');

await ctx.setOffline(false);
await page.getByTestId('badge-pendente').waitFor({ state: 'detached', timeout: 30000 });
ok(true, 'sincronizou sozinho ao voltar a internet');
const depois = (await apiGet(tokenO, '/relatorios/movimentos?tipo=venda')).body.linhas;
const daOp = depois.filter((l) => l.op_id === filaAntes[0].id);
ok(daOp.length > 0 && depois.length === antes + daOp.length, 'venda gravada uma vez (' + daOp.length + ' linhas de baixa de insumos)');
const saldoDepois = (await apiGet(tokenO, '/painel')).body.linhas.find((l) => l.item === 'Polpa de açaí').saldo;
ok(Math.abs((saldoAntes - saldoDepois) - (2 * 0.33 + 0.2)) < 0.001, `ficha técnica baixou ${(saldoAntes - saldoDepois).toFixed(3)} kg de açaí (esperado 0,860)`);

// reenvio da MESMA operação (ex.: conexão caiu antes da resposta) não duplica
const { _criado, _erro, ...op } = filaAntes[0];
const re = await fetch(BASE + '/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tokenO }, body: JSON.stringify({ ops: [op, op] }) }).then((r) => r.json());
const final = (await apiGet(tokenO, '/relatorios/movimentos?tipo=venda')).body.linhas.length;
ok(re.duplicadas.length === 2 && re.aceitas.length === 0 && final === depois.length, 'reenvio da mesma venda ignorado (sem duplicar)');
await ctx.close();

// ---------- 3) Gestor: painel consolidado (celular + desktop) ----------
for (const [nome, vp, mobile] of [['painel-gestor-mobile.png', { width: 390, height: 844 }, true], ['painel-gestor-desktop.png', { width: 1280, height: 900 }, false]]) {
  const c = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'pt-BR', timezoneId: 'America/Fortaleza' });
  const p = await c.newPage();
  await p.goto(BASE + '/');
  await p.getByRole('button', { name: 'Gestor' }).click();
  await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByText('Painel consolidado').waitFor();
  await p.getByText('Itens abaixo do estoque mínimo').waitFor();
  await sleep(500);
  await p.screenshot({ path: '../docs/' + nome, fullPage: !mobile ? true : false });
  if (mobile) await p.screenshot({ path: '../docs/painel-gestor-mobile-completo.png', fullPage: true });
  ok(true, 'screenshot ' + nome);
  await c.close();
}

// ---------- 4) Usuários e permissões ----------
const H = (t) => ({ 'content-type': 'application/json', authorization: 'Bearer ' + t });
const chamar = async (t, metodo, caminho, corpo) => { const r = await fetch(BASE + '/api' + caminho, { method: metodo, headers: H(t), body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const modeloG = (await chamar(g.token, 'GET', '/usuarios/modelo')).body;
const zero = Object.fromEntries(modeloG.areas.map((a) => [a.chave, 0]));
const EMAIL = 'teste.relatorios@modelo.test', SENHA = 'senhaTeste123';
const lista0 = (await chamar(g.token, 'GET', '/usuarios')).body;
let alvo = lista0.find((u) => u.email === EMAIL);
const permVer = { ...zero, relatorios: 1 };
if (!alvo) {
  const cr = await chamar(g.token, 'POST', '/usuarios', { nome: 'Teste Relatórios (fictício)', email: EMAIL, senha: SENHA, quiosque_id: null, permissoes: permVer });
  ok(cr.status === 200, 'gestor cria usuário com Ver-só em Relatórios');
  alvo = (await chamar(g.token, 'GET', '/usuarios')).body.find((u) => u.email === EMAIL);
} else {
  await chamar(g.token, 'PUT', '/usuarios/' + alvo.id, { nome: alvo.nome, email: EMAIL, ativo: true, quiosque_id: null, permissoes: permVer });
}
ok((await chamar(g.token, 'POST', '/usuarios', { nome: 'Dup', email: EMAIL.toUpperCase(), senha: SENHA + 'x', permissoes: zero })).status === 400, 'e-mail duplicado recusado (sem diferenciar maiúsculas)');
ok((await chamar(g.token, 'POST', '/usuarios', { nome: 'Curta', email: 'curta@modelo.test', senha: '123', permissoes: zero })).status === 400, 'senha inicial curta recusada');
const t = (await apiLogin(EMAIL, SENHA)).token;
ok(!!t, 'novo usuário consegue entrar');
const st = async (m, c, b) => (await chamar(t, m, c, b)).status;
ok(await st('GET', '/relatorios/movimentos') === 200, 'Relatórios (Ver): 200');
ok(await st('GET', '/relatorios/movimentos?formato=csv') === 200, 'Relatórios CSV (Ver): 200');
for (const [m, c, b] of [['GET', '/painel'], ['GET', '/itens'], ['GET', '/fornecedores'], ['POST', '/fornecedores', { nome: 'X' }], ['PUT', '/minimos', { minimos: [] }],
  ['GET', '/usuarios'], ['POST', '/usuarios', { nome: 'Xx', email: 'x@y.zz', senha: '12345678', permissoes: zero }], ['GET', '/auditoria/permissoes']])
  ok(await st(m, c, b) === 403, `sem permissão: ${m} /api${c} → 403`);
const venda403 = await chamar(t, 'POST', '/sync', { ops: [{ id: crypto.randomUUID(), tipo: 'venda', quiosque_id: 1, itens: [{ produto_id: 5, qtd: 1 }] }] });
ok(venda403.body.rejeitadas?.length === 1 && venda403.body.aceitas.length === 0, 'sync de venda sem permissão é rejeitado (fila offline também respeita)');

// menu e telas do usuário Ver-só Relatórios
{
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR' });
  const p = await c.newPage();
  await p.goto(BASE + '/');
  await p.getByLabel('E-mail').fill(EMAIL); await p.getByLabel('Senha').fill(SENHA);
  await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByRole('heading', { name: /Relatórios/ }).waitFor();
  const itensMenu = await p.locator('nav.menu a').allInnerTexts();
  ok(itensMenu.length === 1 && itensMenu[0] === 'Relatórios', 'menu mostra só Relatórios: ' + JSON.stringify(itensMenu));
  await p.goto(BASE + '/#cadastros');
  await sleep(400);
  ok(await p.getByRole('heading', { name: 'Cadastros' }).count() === 0, 'URL #cadastros não abre a tela sem permissão');
  await c.close();
}

// Ver x Editar em Cadastros e mudança de permissão valendo no mesmo token (sem novo login)
const mudarPerm = (mudancas) => chamar(g.token, 'PUT', '/usuarios/' + alvo.id, { nome: alvo.nome, email: EMAIL, ativo: true, quiosque_id: null, permissoes: { ...permVer, ...mudancas } });
ok((await mudarPerm({ cadastros: 1 })).status === 200, 'gestor concede Cadastros = Ver');
ok(await st('GET', '/fornecedores') === 200, 'Cadastros (Ver): leitura 200 no mesmo token');
ok(await st('POST', '/fornecedores', { nome: 'X' }) === 403 && await st('PUT', '/fornecedores/1', { nome: 'X' }) === 403 && await st('PUT', '/ficha/1', { linhas: [] }) === 403, 'Cadastros (Ver): escrita 403');
{
  const c = await browser.newContext({ viewport: { width: 1000, height: 800 }, locale: 'pt-BR' });
  const p = await c.newPage();
  await p.goto(BASE + '/');
  await p.getByLabel('E-mail').fill(EMAIL); await p.getByLabel('Senha').fill(SENHA);
  await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByRole('heading', { name: /Relatórios/ }).waitFor();
  await p.getByRole('link', { name: 'Cadastros' }).click();
  await p.getByTestId('aviso-leitura').waitFor();
  ok(await p.getByRole('button', { name: '+ Novo' }).count() === 0, 'Cadastros (Ver): UI somente leitura, sem botão "+ Novo"');
  await c.close();
}
ok((await mudarPerm({ cadastros: 2 })).status === 200, 'gestor concede Cadastros = Editar');
const before = (await chamar(g.token, 'GET', '/fornecedores')).body.find((f) => f.id === 4);
ok(await st('PUT', '/fornecedores/4', { nome: before.nome, prazo_dias: before.prazo_dias }) === 200, 'Cadastros (Editar): escrita 200 no mesmo token');
// Operação: Ver não lança, Editar lança
ok((await mudarPerm({ op_venda: 1 })).status === 200, 'Operação·Venda = Ver');
const opVenda = () => ({ id: crypto.randomUUID(), tipo: 'venda', quiosque_id: 1, itens: [{ produto_id: pg.body.linhas.length ? 0 : 0, qtd: 1 }] });
const prod = (await chamar(g.token, 'GET', '/catalogo')).body.produtos[0].id;
const mk = () => ({ id: crypto.randomUUID(), tipo: 'venda', quiosque_id: 1, itens: [{ produto_id: prod, qtd: 1 }] });
let rs = await chamar(t, 'POST', '/sync', { ops: [mk()] });
ok(rs.body.rejeitadas.length === 1, 'Operação·Venda (Ver): sync rejeitado');
{
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR' });
  const p = await c.newPage();
  await p.goto(BASE + '/');
  await p.getByLabel('E-mail').fill(EMAIL); await p.getByLabel('Senha').fill(SENHA);
  await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByRole('link', { name: 'Operação' }).click();
  await p.getByTestId('aviso-leitura').waitFor();
  const abas = await p.locator('.abas .aba').allInnerTexts();
  ok(abas.length === 1 && abas[0] === 'Venda rápida', 'Operação (Ver só venda): só a aba Venda rápida aparece');
  ok(await p.getByRole('button', { name: 'Registrar venda' }).isDisabled() && await p.getByRole('button', { name: 'Adicionar Açaí 500 ml', exact: true }).isDisabled(), 'Operação (Ver): botões desativados (somente leitura)');
  await c.close();
}
ok((await mudarPerm({ op_venda: 2 })).status === 200, 'Operação·Venda = Editar');
rs = await chamar(t, 'POST', '/sync', { ops: [mk()] });
ok(rs.body.aceitas.length === 1, 'Operação·Venda (Editar): sync aceito');
ok((await mudarPerm({ op_venda: 2, relatorios: 0 })).status === 200 && await st('GET', '/relatorios/movimentos') === 403, 'revogar Relatórios vale já na próxima chamada (403)');
// Escopo de quiosque
ok((await mudarPerm({ op_venda: 2, relatorios: 1 })).status === 200, 'restaura Relatórios = Ver');
await chamar(g.token, 'PUT', '/usuarios/' + alvo.id, { nome: alvo.nome, email: EMAIL, ativo: true, quiosque_id: 2, permissoes: { ...permVer, op_venda: 2 } });
const rq = await chamar(t, 'POST', '/sync', { ops: [{ ...mk(), quiosque_id: 1 }] });
ok(rq.body.rejeitadas?.length === 1, 'usuário limitado ao Quiosque Praia não lança no Centro');
const rel = (await chamar(t, 'GET', '/relatorios/movimentos?quiosque_id=1&de=2026-01-01&ate=2099-01-01')).body.linhas;
ok(rel.length > 0 && rel.every((l) => l.quiosque === 'Quiosque Praia'), 'usuário limitado só vê relatórios do próprio quiosque');
// Trava: último editor de usuários
const unico = (await chamar(g.token, 'GET', '/usuarios')).body.filter((u) => u.ativo && u.permissoes.usuarios === 2);
ok(unico.length === 1, 'só o gestor tem Editar em Usuários');
const gu = unico[0];
const semEditar = await chamar(g.token, 'PUT', '/usuarios/' + gu.id, { nome: gu.nome, email: gu.email, ativo: true, quiosque_id: null, permissoes: { ...gu.permissoes, usuarios: 1 } });
ok(semEditar.status === 409, 'trava: não remove Editar do último usuário: ' + semEditar.body.erro);
const desat = await chamar(g.token, 'PUT', '/usuarios/' + gu.id, { nome: gu.nome, email: gu.email, ativo: false, quiosque_id: null, permissoes: gu.permissoes });
ok(desat.status === 409, 'trava: não desativa o último usuário com Editar');
ok(await chamar(g.token, 'GET', '/me').then((r) => r.body.permissoes.usuarios === 2), 'gestor continua com Editar após tentativas bloqueadas');
// Redefinir senha, desativar
ok((await chamar(g.token, 'POST', '/usuarios/' + alvo.id + '/senha', { senha: 'novaSenha456' })).status === 200, 'gestor redefine senha');
ok((await apiLogin(EMAIL, SENHA)).status === 401 && !!(await apiLogin(EMAIL, 'novaSenha456')).token, 'senha antiga deixa de valer; nova funciona');
await chamar(g.token, 'PUT', '/usuarios/' + alvo.id, { nome: alvo.nome, email: EMAIL, ativo: false, quiosque_id: 2, permissoes: { ...permVer, op_venda: 2 } });
ok(await st('GET', '/relatorios/movimentos') === 401, 'usuário desativado perde acesso imediatamente (token antigo → 401)');
ok((await apiLogin(EMAIL, 'novaSenha456')).status === 401, 'usuário desativado não consegue entrar');
const aud = (await chamar(g.token, 'GET', '/auditoria/permissoes')).body;
const acoes = new Set(aud.map((a) => a.acao));
ok(['criar_usuario', 'alterar_permissoes', 'redefinir_senha', 'desativar'].every((a) => acoes.has(a)), 'auditoria registrou: ' + [...acoes].join(', '));
ok(aud.every((a) => a.autor_nome) && !JSON.stringify(aud).includes('novaSenha456'), 'auditoria tem autor e não guarda senhas');

await browser.close();
console.log(process.exitCode ? 'VERIFICAÇÃO COM FALHAS' : 'VERIFICAÇÃO CONCLUÍDA SEM FALHAS');
