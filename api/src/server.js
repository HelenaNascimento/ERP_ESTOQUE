import Fastify from 'fastify';
import fjwt from '@fastify/jwt';
import bcrypt from 'bcryptjs';
import { pool, esperarBanco, migrar, TZ } from './db.js';
import { aplicarOperacao, ErroOp } from './ops.js';
import { seedSeVazio } from './seed.js';
import { AREAS, PRESETS, OP_AREA, normalizar, perfilDe, gravarPermissoes, lerPermissoes } from './permissoes.js';

const JWT_SECRET = process.env.JWT_SECRET || 'troque-este-segredo-somente-demo';
if (!process.env.JWT_SECRET) console.warn('AVISO: JWT_SECRET não definido; usando segredo de demonstração.');

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, bodyLimit: 2_000_000, trustProxy: true });
await app.register(fjwt, { secret: JWT_SECRET, sign: { expiresIn: '12h' } });

// Autenticação: o token só identifica o usuário. Ativo/inativo, quiosque e permissões são lidos do banco
// a CADA requisição, então qualquer mudança feita pelo gestor vale já na próxima chamada.
const USUARIO_SQL = `SELECT u.id, u.nome, u.email, u.perfil, u.quiosque_id, u.ativo, q.nome AS quiosque_nome,
  COALESCE((SELECT json_object_agg(p.area, p.nivel) FROM permissoes_usuario p WHERE p.usuario_id = u.id), '{}'::json) AS permissoes
  FROM usuarios u LEFT JOIN quiosques q ON q.id = u.quiosque_id`;
function publico(u) {
  const permissoes = Object.fromEntries(AREAS.map((a) => [a.chave, Number(u.permissoes?.[a.chave] || 0)]));
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, quiosque_id: u.quiosque_id, quiosque_nome: u.quiosque_nome,
    todos_quiosques: u.quiosque_id == null, permissoes };
}
const auth = async (req, reply) => {
  try { await req.jwtVerify(); }
  catch { return reply.code(401).send({ erro: 'Sessão expirada. Entre novamente.' }); }
  const { rows } = await pool.query(USUARIO_SQL + ' WHERE u.id = $1', [Number(req.user.id)]);
  if (!rows[0] || !rows[0].ativo) return reply.code(401).send({ erro: 'Acesso desativado. Fale com o gestor.' });
  req.user = publico(rows[0]);
};
// exige(area, nivel): 1 = Ver, 2 = Editar. Responde 403 quando o usuário não tem o nível.
const exige = (area, nivel) => async (req, reply) => {
  if ((req.user.permissoes[area] || 0) < nivel)
    return reply.code(403).send({ erro: nivel >= 2 ? 'Você não tem permissão para alterar esta área.' : 'Você não tem permissão para acessar esta área.' });
};
// quiosque do usuário: quem tem quiosque_id fixo só enxerga o próprio; quem tem "todos" pode filtrar
function escopo(req, qid) {
  if (req.user.quiosque_id != null) return req.user.quiosque_id;
  const n = Number(qid);
  return Number.isInteger(n) && n > 0 ? n : null;
}
const A = { preHandler: [auth] };
const P = (area, nivel = 1) => ({ preHandler: [auth, exige(area, nivel)] });
class ErroHttp extends Error { constructor(status, msg) { super(msg); this.status = status; } }

app.get('/api/health', async () => ({ ok: true }));

// ---------- Autenticação ----------
const tentativas = new Map(); // limite simples contra força bruta (por IP)
app.post('/api/login', async (req, reply) => {
  const ip = req.ip; const agora = Date.now();
  const t = (tentativas.get(ip) || []).filter((x) => agora - x < 5 * 60_000);
  if (t.length >= 20) return reply.code(429).send({ erro: 'Muitas tentativas. Aguarde alguns minutos.' });
  const { email, senha } = req.body || {};
  const { rows } = await pool.query(
    `SELECT u.*, q.nome AS quiosque_nome FROM usuarios u LEFT JOIN quiosques q ON q.id=u.quiosque_id
     WHERE lower(u.email)=lower($1) AND u.ativo`, [String(email || '').trim()]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(String(senha || ''), u.senha_hash))) {
    t.push(agora); tentativas.set(ip, t);
    return reply.code(401).send({ erro: 'E-mail ou senha inválidos.' });
  }
  const completo = (await pool.query(USUARIO_SQL + ' WHERE u.id = $1', [u.id])).rows[0];
  const usuario = publico(completo);
  return { token: app.jwt.sign({ id: u.id }), usuario };
});
app.get('/api/me', A, async (req) => req.user);   // permissões atuais (o app consulta de tempos em tempos)

// ---------- Catálogo (cacheado no aparelho para uso offline) ----------
app.get('/api/catalogo', A, async (req) => {
  const [quiosques, fornecedores, itens, ficha, minimos] = await Promise.all([
    pool.query('SELECT * FROM quiosques ORDER BY id'),
    pool.query('SELECT * FROM fornecedores ORDER BY nome'),
    pool.query('SELECT * FROM itens ORDER BY tipo DESC, nome'),
    pool.query('SELECT * FROM ficha_tecnica'),
    pool.query('SELECT * FROM estoque_minimo WHERE ($1::int IS NULL OR quiosque_id=$1)', [escopo(req)]),
  ]);
  const produtos = itens.rows.filter((i) => i.tipo === 'produto')
    .map((p) => ({ ...p, ficha: ficha.rows.filter((f) => f.produto_id === p.id) }));
  return { quiosques: quiosques.rows, fornecedores: fornecedores.rows, itens: itens.rows, produtos, minimos: minimos.rows, gerado_em: new Date().toISOString() };
});

// ---------- Sincronização (fila offline do aparelho) ----------
app.post('/api/sync', A, async (req, reply) => {
  const ops = Array.isArray(req.body?.ops) ? req.body.ops : null;
  if (!ops) return reply.code(400).send({ erro: 'Envie { ops: [...] }' });
  if (ops.length > 500) return reply.code(413).send({ erro: 'Máximo de 500 operações por envio' });
  ops.sort((a, b) => String(a.ocorrido_em || '').localeCompare(String(b.ocorrido_em || '')));
  const aceitas = [], duplicadas = [], rejeitadas = [];
  for (const op of ops) {
    const area = OP_AREA[op?.tipo];
    if (!area || (req.user.permissoes[area] || 0) < 2) { // permissão vale também para a fila offline
      rejeitadas.push({ id: op?.id, erro: 'Sem permissão para registrar esta operação.' });
      continue;
    }
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await aplicarOperacao(c, op, req.user);
      await c.query('COMMIT');
      (r === 'aceita' ? aceitas : duplicadas).push(op.id);
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      if (e.code === '23505') duplicadas.push(op?.id);
      else {
        if (!(e instanceof ErroOp)) req.log.error(e);
        rejeitadas.push({ id: op?.id, erro: e instanceof ErroOp ? e.message : 'Erro ao processar a operação' });
      }
    } finally { c.release(); }
  }
  return { aceitas, duplicadas, rejeitadas };
});

// ---------- Painel consolidado ----------
const arred = (v, unidade) => unidade === 'unidade' ? Math.ceil(v - 1e-9) : Math.ceil(v * 10 - 1e-9) / 10;

app.get('/api/painel', P('painel'), async (req) => {
  const qid = escopo(req, req.query.quiosque_id);
  const dias = Math.min(30, Math.max(14, Number(req.query.dias) || 30));
  const [quiosques, base, vencendo, vendas] = await Promise.all([
    pool.query('SELECT id, nome FROM quiosques WHERE ativo AND ($1::int IS NULL OR id=$1) ORDER BY id', [qid]),
    pool.query(`
      WITH cons AS (
        SELECT quiosque_id, item_id, -SUM(quantidade) AS total FROM movimentos
        WHERE tipo IN ('venda','saida') AND ocorrido_em >= now() - make_interval(days => $2::int)
        GROUP BY 1,2)
      SELECT q.id AS quiosque_id, q.nome AS quiosque, i.id AS item_id, i.nome AS item, i.unidade,
             f.id AS fornecedor_id, f.nome AS fornecedor, COALESCE(f.prazo_dias,0) AS prazo,
             COALESCE(c.total,0) / $2::numeric AS consumo_diario, COALESCE(s.saldo,0) AS saldo, COALESCE(m.minimo,0) AS minimo
      FROM quiosques q CROSS JOIN itens i
      LEFT JOIN fornecedores f ON f.id=i.fornecedor_id
      LEFT JOIN cons c ON c.quiosque_id=q.id AND c.item_id=i.id
      LEFT JOIN v_saldo s ON s.quiosque_id=q.id AND s.item_id=i.id
      LEFT JOIN estoque_minimo m ON m.quiosque_id=q.id AND m.item_id=i.id
      WHERE q.ativo AND i.ativo AND i.tipo='insumo' AND ($1::int IS NULL OR q.id=$1)
      ORDER BY i.nome, q.id`, [qid, dias]),
    pool.query(`
      SELECT q.id AS quiosque_id, q.nome AS quiosque, i.nome AS item, i.unidade, l.codigo AS lote,
             to_char(l.validade,'YYYY-MM-DD') AS validade, s.saldo,
             (l.validade - (now() AT TIME ZONE $2)::date) AS dias
      FROM v_saldo_lote s JOIN lotes l ON l.id=s.lote_id JOIN itens i ON i.id=s.item_id JOIN quiosques q ON q.id=s.quiosque_id
      WHERE s.saldo > 0.0005 AND l.validade IS NOT NULL AND l.validade <= (now() AT TIME ZONE $2)::date + 7
        AND ($1::int IS NULL OR q.id=$1)
      ORDER BY l.validade, q.id`, [qid, TZ]),
    pool.query(`
      WITH v AS (SELECT DISTINCT op_id, produto_id, produto_qtd, quiosque_id, ocorrido_em FROM movimentos
                 WHERE tipo='venda' AND ocorrido_em >= now() - interval '8 days' AND ($1::int IS NULL OR quiosque_id=$1)),
           hoje AS (SELECT date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2 AS ini)
      SELECT v.quiosque_id,
             COALESCE(SUM(v.produto_qtd*p.preco_venda) FILTER (WHERE v.ocorrido_em >= hoje.ini),0) AS hoje_valor,
             COALESCE(SUM(v.produto_qtd) FILTER (WHERE v.ocorrido_em >= hoje.ini),0) AS hoje_unidades,
             COALESCE(SUM(v.produto_qtd*p.preco_venda) FILTER (WHERE v.ocorrido_em >= hoje.ini - interval '6 days'),0) AS semana_valor
      FROM v JOIN itens p ON p.id=v.produto_id CROSS JOIN hoje GROUP BY v.quiosque_id`, [qid, TZ]),
  ]);
  const linhas = base.rows.map((r) => {
    const bruto = r.consumo_diario * r.prazo + r.minimo - r.saldo;
    return { ...r, consumo_diario: Math.round(r.consumo_diario * 1000) / 1000, abaixo_minimo: r.minimo > 0 && r.saldo < r.minimo,
      sugestao: bruto > 0 ? arred(bruto, r.unidade) : 0 };
  });
  return { dias, gerado_em: new Date().toISOString(), quiosques: quiosques.rows, linhas, vencendo: vencendo.rows, vendas: vendas.rows };
});

// ---------- Relatórios ----------
const RELATORIO_SQL = `
  SELECT m.id, m.op_id, m.tipo, to_char(m.ocorrido_em AT TIME ZONE $5, 'DD/MM/YYYY HH24:MI') AS data,
         m.ocorrido_em, q.nome AS quiosque, i.nome AS item, i.unidade, m.quantidade, l.codigo AS lote,
         to_char(l.validade,'DD/MM/YYYY') AS validade, p.nome AS produto, m.produto_qtd,
         qc.nome AS contraparte, m.motivo, u.nome AS usuario
  FROM movimentos m JOIN quiosques q ON q.id=m.quiosque_id JOIN itens i ON i.id=m.item_id
  LEFT JOIN lotes l ON l.id=m.lote_id LEFT JOIN itens p ON p.id=m.produto_id
  LEFT JOIN quiosques qc ON qc.id=m.quiosque_contraparte_id LEFT JOIN usuarios u ON u.id=m.usuario_id
  WHERE m.ocorrido_em >= ($1::date)::timestamp AT TIME ZONE $5
    AND m.ocorrido_em <  ($2::date + 1)::timestamp AT TIME ZONE $5
    AND ($3::int IS NULL OR m.quiosque_id=$3) AND ($4::text IS NULL OR m.tipo=$4)
  ORDER BY m.ocorrido_em DESC, m.id LIMIT $6`;
const hojeISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
const csvCampo = (v) => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

app.get('/api/relatorios/movimentos', P('relatorios'), async (req, reply) => {
  const de = DATA_RE.test(req.query.de || '') ? req.query.de : hojeISO();
  const ate = DATA_RE.test(req.query.ate || '') ? req.query.ate : hojeISO();
  const tipo = ['entrada', 'saida', 'venda', 'transferencia', 'ajuste'].includes(req.query.tipo) ? req.query.tipo : null;
  const csv = req.query.formato === 'csv';
  const { rows } = await pool.query(RELATORIO_SQL, [de, ate, escopo(req, req.query.quiosque_id), tipo, TZ, csv ? 100000 : 2000]);
  if (!csv) return { de, ate, linhas: rows };
  const cab = ['data', 'tipo', 'quiosque', 'item', 'quantidade', 'unidade', 'lote', 'validade', 'produto', 'qtd_produto', 'contraparte', 'motivo', 'usuario', 'op_id'];
  const dec = (n) => (n == null ? '' : String(n).replace('.', ','));
  const corpo = rows.map((r) => [r.data, r.tipo, r.quiosque, r.item, dec(r.quantidade), r.unidade, r.lote, r.validade, r.produto,
    dec(r.produto_qtd), r.contraparte, r.motivo, r.usuario, r.op_id].map(csvCampo).join(';'));
  reply.header('Content-Type', 'text/csv; charset=utf-8')
       .header('Content-Disposition', `attachment; filename="movimentos_${de}_a_${ate}.csv"`);
  return '\ufeff' + [cab.join(';'), ...corpo].join('\r\n') + '\r\n';
});

// ---------- Cadastros (somente gestor) ----------
function crud(rota, tabela, campos) {
  const limpa = (b = {}) => Object.fromEntries(campos.filter((c) => c in b).map((c) => [c, b[c] === '' ? null : b[c]]));
  app.get(`/api/${rota}`, P('cadastros'), async () => (await pool.query(`SELECT * FROM ${tabela} ORDER BY id`)).rows);
  app.post(`/api/${rota}`, P('cadastros', 2), async (req, reply) => {
    const d = limpa(req.body); const ks = Object.keys(d);
    if (!ks.length) return reply.code(400).send({ erro: 'Nada para salvar' });
    try {
      const { rows } = await pool.query(`INSERT INTO ${tabela} (${ks.join(',')}) VALUES (${ks.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, ks.map((k) => d[k]));
      return rows[0];
    } catch (e) { return reply.code(400).send({ erro: mensagemPg(e) }); }
  });
  app.put(`/api/${rota}/:id`, P('cadastros', 2), async (req, reply) => {
    const d = limpa(req.body); const ks = Object.keys(d);
    if (!ks.length) return reply.code(400).send({ erro: 'Nada para salvar' });
    try {
      const { rows } = await pool.query(`UPDATE ${tabela} SET ${ks.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${ks.length + 1} RETURNING *`, [...ks.map((k) => d[k]), Number(req.params.id)]);
      if (!rows.length) return reply.code(404).send({ erro: 'Não encontrado' });
      return rows[0];
    } catch (e) { return reply.code(400).send({ erro: mensagemPg(e) }); }
  });
}
function mensagemPg(e) {
  if (e.code === '23505') return 'Já existe um cadastro com esse nome.';
  if (e.code === '23514' || e.code === '22P02' || e.code === '23502') return 'Dados inválidos. Confira os campos.';
  return 'Não foi possível salvar.';
}
crud('quiosques', 'quiosques', ['nome', 'endereco', 'ativo']);
crud('fornecedores', 'fornecedores', ['nome', 'contato', 'prazo_dias']);
crud('itens', 'itens', ['nome', 'tipo', 'unidade', 'fornecedor_id', 'preco_venda', 'ativo']);

app.put('/api/ficha/:produto_id', P('cadastros', 2), async (req, reply) => {
  const pid = Number(req.params.produto_id);
  const linhas = Array.isArray(req.body?.linhas) ? req.body.linhas : [];
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM ficha_tecnica WHERE produto_id=$1', [pid]);
    for (const l of linhas) {
      const qtd = Number(l.quantidade);
      if (!(qtd > 0)) continue;
      await c.query('INSERT INTO ficha_tecnica (produto_id, insumo_id, quantidade) VALUES ($1,$2,$3)', [pid, Number(l.insumo_id), qtd]);
    }
    await c.query('COMMIT');
    return { ok: true };
  } catch (e) { await c.query('ROLLBACK'); return reply.code(400).send({ erro: 'Ficha técnica inválida (insumo repetido?)' }); }
  finally { c.release(); }
});

app.put('/api/minimos', P('cadastros', 2), async (req, reply) => {
  const lista = Array.isArray(req.body?.minimos) ? req.body.minimos : [];
  for (const m of lista) {
    const v = Number(m.minimo);
    if (!(v >= 0)) return reply.code(400).send({ erro: 'Mínimo inválido' });
    await pool.query(`INSERT INTO estoque_minimo (quiosque_id,item_id,minimo) VALUES ($1,$2,$3)
      ON CONFLICT (quiosque_id,item_id) DO UPDATE SET minimo=EXCLUDED.minimo`, [Number(m.quiosque_id), Number(m.item_id), v]);
  }
  return { ok: true, total: lista.length };
});

// ---------- Usuários e permissões ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SENHA_MIN = 8;

async function auditar(c, req, alvo, acao, detalhes) {
  await c.query(`INSERT INTO auditoria_permissoes (autor_id, autor_nome, alvo_id, alvo_email, acao, detalhes) VALUES ($1,$2,$3,$4,$5,$6)`,
    [req.user.id, req.user.nome, alvo.id, alvo.email, acao, detalhes ? JSON.stringify(detalhes) : null]);
}
// Trava de segurança: sempre deve restar pelo menos um usuário ATIVO com Editar em "Usuários e permissões".
async function garantirEditorDeUsuarios(c) {
  const { rows } = await c.query(`SELECT count(*)::int AS n FROM usuarios u JOIN permissoes_usuario p
    ON p.usuario_id = u.id AND p.area = 'usuarios' AND p.nivel = 2 WHERE u.ativo`);
  if (rows[0].n < 1) throw new ErroHttp(409, 'Não é possível: o sistema precisa de pelo menos um usuário ativo com "Editar" em Usuários e permissões.');
}
async function emTransacao(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(4202, 1)'); // serializa mudanças de usuários/permissões
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
const tratar = (reply, e) => {
  if (e instanceof ErroHttp) return reply.code(e.status).send({ erro: e.message });
  if (e.code === '23505') return reply.code(400).send({ erro: 'Já existe um usuário com esse e-mail.' });
  if (e.code === '23503') return reply.code(400).send({ erro: 'Quiosque inválido.' });
  if (e.message && /^(Nível|Nome|E-mail|Senha|Informe)/.test(e.message)) return reply.code(400).send({ erro: e.message });
  throw e;
};
function validarDados(b, { criando }) {
  const nome = String(b.nome || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  if (nome.length < 2) throw new Error('Nome inválido.');
  if (!EMAIL_RE.test(email)) throw new Error('E-mail inválido.');
  if (criando && String(b.senha || '').length < SENHA_MIN) throw new Error(`Senha inicial deve ter ao menos ${SENHA_MIN} caracteres.`);
  const quiosque_id = b.quiosque_id === null || b.quiosque_id === '' || b.quiosque_id === 'todos' || b.quiosque_id === undefined ? null : Number(b.quiosque_id);
  if (quiosque_id !== null && !Number.isInteger(quiosque_id)) throw new Error('Quiosque inválido.');
  return { nome, email, quiosque_id, permissoes: normalizar(b.permissoes) };
}

app.get('/api/usuarios/modelo', P('usuarios'), async () => ({
  areas: AREAS,
  presets: Object.entries(PRESETS).map(([chave, p]) => ({ chave, ...p })),
}));
app.get('/api/usuarios', P('usuarios'), async () => {
  const { rows } = await pool.query(USUARIO_SQL + ' ORDER BY u.id');
  return rows.map((u) => ({ ...publico(u), ativo: u.ativo }));
});
app.get('/api/auditoria/permissoes', P('usuarios'), async () =>
  (await pool.query(`SELECT id, em, autor_nome, alvo_email, acao, detalhes FROM auditoria_permissoes ORDER BY id DESC LIMIT 300`)).rows);

app.post('/api/usuarios', P('usuarios', 2), async (req, reply) => {
  try {
    const d = validarDados(req.body || {}, { criando: true });
    const hash = await bcrypt.hash(String(req.body.senha), 10);
    const novo = await emTransacao(async (c) => {
      const perfil = perfilDe(d.permissoes);
      const { rows } = await c.query(`INSERT INTO usuarios (nome,email,senha_hash,perfil,quiosque_id) VALUES ($1,$2,$3,$4,$5) RETURNING id, email`,
        [d.nome, d.email, hash, perfil, d.quiosque_id]);
      await gravarPermissoes(c, rows[0].id, d.permissoes);
      await auditar(c, req, rows[0], 'criar_usuario', { nome: d.nome, quiosque_id: d.quiosque_id, modelo: perfil, permissoes: d.permissoes });
      return rows[0];
    });
    return { id: novo.id };
  } catch (e) { return tratar(reply, e); }
});

app.put('/api/usuarios/:id', P('usuarios', 2), async (req, reply) => {
  try {
    const id = Number(req.params.id);
    const d = validarDados(req.body || {}, { criando: false });
    const ativo = req.body.ativo !== false;
    await emTransacao(async (c) => {
      const ant = (await c.query('SELECT * FROM usuarios WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!ant) throw new ErroHttp(404, 'Usuário não encontrado.');
      const permAnt = await lerPermissoes(c, id);
      const perfil = perfilDe(d.permissoes);
      await c.query(`UPDATE usuarios SET nome=$2, email=$3, quiosque_id=$4, ativo=$5, perfil=$6, atualizado_em=now() WHERE id=$1`,
        [id, d.nome, d.email, d.quiosque_id, ativo, perfil]);
      await gravarPermissoes(c, id, d.permissoes);
      await garantirEditorDeUsuarios(c);
      const alvo = { id, email: d.email };
      const dados = {};
      if (ant.nome !== d.nome) dados.nome = [ant.nome, d.nome];
      if (ant.email !== d.email) dados.email = [ant.email, d.email];
      if (ant.quiosque_id !== d.quiosque_id) dados.quiosque_id = [ant.quiosque_id, d.quiosque_id];
      if (Object.keys(dados).length) await auditar(c, req, alvo, 'editar_usuario', dados);
      const dif = Object.fromEntries(AREAS.filter((a) => permAnt[a.chave] !== d.permissoes[a.chave]).map((a) => [a.chave, [permAnt[a.chave], d.permissoes[a.chave]]]));
      if (Object.keys(dif).length) await auditar(c, req, alvo, 'alterar_permissoes', { alteracoes: dif, modelo: perfil });
      if (ant.ativo !== ativo) await auditar(c, req, alvo, ativo ? 'ativar' : 'desativar', null);
    });
    return { ok: true };
  } catch (e) { return tratar(reply, e); }
});

app.post('/api/usuarios/:id/senha', P('usuarios', 2), async (req, reply) => {
  try {
    const senha = String(req.body?.senha || '');
    if (senha.length < SENHA_MIN) throw new Error(`Senha deve ter ao menos ${SENHA_MIN} caracteres.`);
    const hash = await bcrypt.hash(senha, 10);
    await emTransacao(async (c) => {
      const { rows } = await c.query('UPDATE usuarios SET senha_hash=$2, atualizado_em=now() WHERE id=$1 RETURNING id, email', [Number(req.params.id), hash]);
      if (!rows[0]) throw new ErroHttp(404, 'Usuário não encontrado.');
      await auditar(c, req, rows[0], 'redefinir_senha', null); // a senha nunca é registrada
    });
    return { ok: true };
  } catch (e) { return tratar(reply, e); }
});

// ---------- Inicialização ----------
await esperarBanco();
await migrar();
await seedSeVazio();
await app.listen({ host: process.env.HOST || '0.0.0.0', port: Number(process.env.PORT || 3000) });
