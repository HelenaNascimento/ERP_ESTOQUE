// Dados 100% FICTÍCIOS para demonstração: rede "Açaí Modelo" com 3 quiosques.
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { pool } from './db.js';
import { aplicarOperacao } from './ops.js';
import { PRESETS, gravarPermissoes } from './permissoes.js';

const DIAS = 45;

function prng(seed) { // mulberry32 (determinístico)
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const QUIOSQUES = [
  { nome: 'Quiosque Centro', endereco: 'Praça Central, s/n (fictício)', fator: 1.0, fimDeSemana: 0.8, email: 'operador.centro@modelo.test', op: 'Ana Centro (fictícia)' },
  { nome: 'Quiosque Praia', endereco: 'Av. Beira-Mar, 1000 (fictício)', fator: 1.3, fimDeSemana: 1.6, email: 'operador.praia@modelo.test', op: 'Bruno Praia (fictício)' },
  { nome: 'Quiosque Shopping', endereco: 'Shopping Modelo, piso L1 (fictício)', fator: 1.0, fimDeSemana: 1.4, email: 'operador.shopping@modelo.test', op: 'Carla Shopping (fictícia)' },
];

const FORNECEDORES = [
  { chave: 'polpas', nome: 'Polpas do Norte (fictício)', contato: 'vendas@polpas.exemplo', prazo: 3, ciclo: 3 },
  { chave: 'doce', nome: 'Distribuidora Doce Ponto (fictício)', contato: 'pedidos@doceponto.exemplo', prazo: 5, ciclo: 7 },
  { chave: 'horti', nome: 'Hortifrúti Bom Dia (fictício)', contato: '(00) 0000-0000', prazo: 1, ciclo: 2 },
  { chave: 'emb', nome: 'Embalagens Brasil (fictício)', contato: 'comercial@embalagens.exemplo', prazo: 7, ciclo: 10 },
];

// validade em dias (null = sem controle de validade); lote = prefixo do código
const INSUMOS = [
  { nome: 'Polpa de açaí', un: 'kg', forn: 'polpas', val: 60, lote: 'ACA' },
  { nome: 'Creme de cupuaçu', un: 'kg', forn: 'polpas', val: 60, lote: 'CUP' },
  { nome: 'Granola', un: 'kg', forn: 'doce', val: 90, lote: 'GRA' },
  { nome: 'Leite condensado', un: 'kg', forn: 'doce', val: 120, lote: 'LCO' },
  { nome: 'Leite em pó', un: 'kg', forn: 'doce', val: 180, lote: 'LPO' },
  { nome: 'Paçoca', un: 'unidade', forn: 'doce', val: 120, lote: 'PAC' },
  { nome: 'Chocolate granulado', un: 'kg', forn: 'doce', val: 180, lote: 'GRN' },
  { nome: 'Água mineral 500 ml', un: 'unidade', forn: 'doce', val: 365, lote: 'AGU' },
  { nome: 'Banana', un: 'kg', forn: 'horti', val: 12, lote: 'BAN' },
  { nome: 'Morango', un: 'kg', forn: 'horti', val: 10, lote: 'MOR' },
  { nome: 'Copo 300 ml', un: 'unidade', forn: 'emb', val: null },
  { nome: 'Copo 500 ml', un: 'unidade', forn: 'emb', val: null },
  { nome: 'Copo 700 ml', un: 'unidade', forn: 'emb', val: null },
  { nome: 'Colher descartável', un: 'unidade', forn: 'emb', val: null },
];

// produto: preço, demanda média diária (Quiosque Centro, dia útil) e ficha técnica (unidade base)
const PRODUTOS = [
  { nome: 'Açaí 300 ml', preco: 14, demanda: 22, ficha: { 'Copo 300 ml': 1, 'Colher descartável': 1, 'Polpa de açaí': 0.2, 'Granola': 0.02, 'Leite condensado': 0.02, 'Banana': 0.04 } },
  { nome: 'Açaí 500 ml', preco: 20, demanda: 30, ficha: { 'Copo 500 ml': 1, 'Colher descartável': 1, 'Polpa de açaí': 0.33, 'Granola': 0.03, 'Leite condensado': 0.03, 'Banana': 0.06, 'Leite em pó': 0.01 } },
  { nome: 'Açaí 700 ml', preco: 26, demanda: 10, ficha: { 'Copo 700 ml': 1, 'Colher descartável': 1, 'Polpa de açaí': 0.46, 'Granola': 0.04, 'Leite condensado': 0.04, 'Morango': 0.06, 'Leite em pó': 0.015, 'Paçoca': 1 } },
  { nome: 'Cupuaçu 500 ml', preco: 22, demanda: 7, ficha: { 'Copo 500 ml': 1, 'Colher descartável': 1, 'Creme de cupuaçu': 0.33, 'Granola': 0.03, 'Chocolate granulado': 0.02 } },
  { nome: 'Açaí 500 ml com morango', preco: 23, demanda: 9, ficha: { 'Copo 500 ml': 1, 'Colher descartável': 1, 'Polpa de açaí': 0.33, 'Morango': 0.08, 'Leite condensado': 0.03, 'Granola': 0.02 } },
  { nome: 'Água mineral', preco: 4, demanda: 18, ficha: { 'Água mineral 500 ml': 1 } },
];

// Pares (quiosque, insumo) que ficam propositalmente ABAIXO do mínimo no fim da simulação
const ABAIXO = [['Quiosque Praia', 'Granola'], ['Quiosque Shopping', 'Leite em pó'], ['Quiosque Centro', 'Copo 700 ml'], ['Quiosque Centro', 'Chocolate granulado']];

const ymd = (d) => d.toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso do processo (TZ)
const addDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const arredEntrada = (q, un, nome) => un === 'unidade' ? Math.ceil(q / (nome.startsWith('Copo') || nome.startsWith('Colher') ? 50 : 12)) * (nome.startsWith('Copo') || nome.startsWith('Colher') ? 50 : 12) : Math.ceil(q);

export async function seedSeVazio() {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0].n > 0) return;
  const comDemo = process.env.SEED_DEMO !== '0';
  console.log(comDemo ? 'Banco vazio: criando dados fictícios de demonstração...' : 'Banco vazio: criando apenas o gestor inicial.');
  const t0 = Date.now();
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const hashG = await bcrypt.hash(process.env.SENHA_GESTOR || 'gestor123', 10);
    const gestor = (await c.query(`INSERT INTO usuarios (nome,email,senha_hash,perfil) VALUES ('Gestora Demo (fictícia)','gestor@modelo.test',$1,'gestor') RETURNING id, perfil`, [hashG])).rows[0];
    await gravarPermissoes(c, gestor.id, PRESETS.gestor.permissoes);
    if (!comDemo) { await c.query('COMMIT'); return; }

    const rnd = prng(20261208);
    const hashO = await bcrypt.hash('operador123', 10);
    const Q = [];
    for (const q of QUIOSQUES) {
      const id = (await c.query('INSERT INTO quiosques (nome,endereco) VALUES ($1,$2) RETURNING id', [q.nome, q.endereco])).rows[0].id;
      const uid = (await c.query(`INSERT INTO usuarios (nome,email,senha_hash,perfil,quiosque_id) VALUES ($1,$2,$3,'operador',$4) RETURNING id`, [q.op, q.email, hashO, id])).rows[0].id;
      await gravarPermissoes(c, uid, PRESETS.operador.permissoes);
      Q.push({ ...q, id, operador: { id: uid, quiosque_id: id } });
    }
    const F = {};
    for (const f of FORNECEDORES) F[f.chave] = { ...f, id: (await c.query('INSERT INTO fornecedores (nome,contato,prazo_dias) VALUES ($1,$2,$3) RETURNING id', [f.nome, f.contato, f.prazo])).rows[0].id };
    const I = {};
    for (const i of INSUMOS) I[i.nome] = { ...i, id: (await c.query(`INSERT INTO itens (nome,tipo,unidade,fornecedor_id) VALUES ($1,'insumo',$2,$3) RETURNING id`, [i.nome, i.un, F[i.forn].id])).rows[0].id };
    const P = [];
    for (const p of PRODUTOS) {
      const id = (await c.query(`INSERT INTO itens (nome,tipo,unidade,preco_venda) VALUES ($1,'produto','unidade',$2) RETURNING id`, [p.nome, p.preco])).rows[0].id;
      for (const [ins, qtd] of Object.entries(p.ficha)) await c.query('INSERT INTO ficha_tecnica VALUES ($1,$2,$3)', [id, I[ins].id, qtd]);
      P.push({ ...p, id });
    }

    // consumo diário estimado por quiosque/insumo => estoque mínimo (~2 dias; perecível 1,5 dia)
    const est = {};
    for (const q of Q) {
      est[q.id] = {};
      const media = q.fator * (5 + 2 * q.fimDeSemana) / 7;
      for (const p of P) for (const [ins, qtd] of Object.entries(p.ficha)) est[q.id][ins] = (est[q.id][ins] || 0) + p.demanda * media * qtd;
      for (const ins of INSUMOS) {
        const cd = est[q.id][ins.nome] || 0;
        const dias = ins.forn === 'horti' ? 1.5 : 2;
        const min = ins.un === 'unidade' ? Math.ceil(cd * dias / 10) * 10 : Math.ceil(cd * dias);
        await c.query('INSERT INTO estoque_minimo VALUES ($1,$2,$3)', [q.id, I[ins.nome].id, min]);
        I[ins.nome]['min' + q.id] = min;
      }
    }

    const saldo = async (qid, iid) => (await c.query('SELECT COALESCE(SUM(quantidade),0) AS s FROM movimentos WHERE quiosque_id=$1 AND item_id=$2', [qid, iid])).rows[0].s;
    const aplicar = (op, u) => aplicarOperacao(c, { id: randomUUID(), ...op }, u);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const horaAgora = new Date().getHours() + new Date().getMinutes() / 60;

    for (let d = DIAS; d >= 0; d--) {
      const dia = addDias(hoje, -d);
      const fds = dia.getDay() === 0 || dia.getDay() === 6;
      const em = (h, m = 0) => { const x = new Date(dia); x.setHours(h, m, Math.floor(rnd() * 60)); return x.toISOString(); };
      for (const [k, q] of Q.entries()) {
        // 1) Entregas dos fornecedores (08h)
        for (const f of Object.values(F)) {
          if (d !== DIAS && (DIAS - d + k) % f.ciclo !== 0) continue;
          const itens = [];
          for (const ins of INSUMOS.filter((x) => x.forn === f.chave)) {
            const cd = est[q.id][ins.nome] || 0; if (cd <= 0) continue;
            const min = I[ins.nome]['min' + q.id];
            const forcarBaixo = d <= 20 && ABAIXO.some(([qn, inn]) => qn === q.nome && inn === ins.nome);
            const alvo = forcarBaixo ? cd * d + 0.6 * min : cd * (f.ciclo + 1) * 1.15 + min;
            const falta = alvo - (await saldo(q.id, I[ins.nome].id));
            const qtd = forcarBaixo ? (ins.un === 'unidade' ? Math.floor(falta / 10) * 10 : Math.floor(falta * 10) / 10) : arredEntrada(falta, ins.un, ins.nome);
            if (qtd <= 0) continue;
            itens.push({ item_id: I[ins.nome].id, qtd, lote: ins.val ? `${ins.lote}-${ymd(dia).replaceAll('-', '').slice(2)}-${k + 1}` : null,
              validade: ins.val ? ymd(addDias(dia, ins.val)) : null });
          }
          if (itens.length) await aplicar({ tipo: 'entrada', quiosque_id: q.id, ocorrido_em: em(8), itens, motivo: 'entrega ' + f.nome }, gestor);
        }
        // 2) Lotes especiais que vão vencer em breve (para o painel mostrar alertas)
        const especial = (nome, val, qtd, sufixo) => aplicar({ tipo: 'entrada', quiosque_id: q.id, ocorrido_em: em(8, 30), motivo: 'compra avulsa',
          itens: [{ item_id: I[nome].id, qtd, lote: `${I[nome].lote}-PROMO-${sufixo}`, validade: ymd(addDias(hoje, val)) }] }, gestor);
        if (d === 20 && q.nome === 'Quiosque Shopping') await especial('Leite condensado', 4, 46, 'S');
        if (d === 10 && q.nome === 'Quiosque Centro') await especial('Creme de cupuaçu', 6, 30, 'C');
        if (d === 3 && q.nome === 'Quiosque Praia') await especial('Morango', 2, 6, 'P');

        // 3) Vendas em 3 turnos
        for (const [h, frac] of [[11, 0.3], [15, 0.35], [19, 0.35]]) {
          if (d === 0 && h > horaAgora) continue;
          const mult = q.fator * (fds ? q.fimDeSemana : 1) * frac;
          const itens = P.map((p) => ({ produto_id: p.id, qtd: Math.round(p.demanda * mult * (0.7 + rnd() * 0.6)) })).filter((x) => x.qtd > 0);
          if (itens.length) await aplicar({ tipo: 'venda', quiosque_id: q.id, ocorrido_em: em(h, Math.floor(rnd() * 50)), itens }, q.operador);
        }
        // 4) Perdas
        if (q.nome === 'Quiosque Praia' && d % 4 === 1) await aplicar({ tipo: 'saida', quiosque_id: q.id, ocorrido_em: em(21), motivo: 'perda: maturação', itens: [{ item_id: I['Banana'].id, qtd: Math.round((0.4 + rnd() * 0.4) * 10) / 10 }] }, q.operador);
        if (q.nome === 'Quiosque Centro' && d % 5 === 2) await aplicar({ tipo: 'saida', quiosque_id: q.id, ocorrido_em: em(21, 10), motivo: 'avaria', itens: [{ item_id: I['Morango'].id, qtd: 0.3 }] }, q.operador);
      }
      // 5) Transferências e contagem
      const [centro, praia, shopping] = Q;
      if (d === 12) await aplicar({ tipo: 'transferencia', quiosque_id: centro.id, destino_id: praia.id, ocorrido_em: em(9), itens: [{ item_id: I['Polpa de açaí'].id, qtd: 10 }] }, gestor);
      if (d === 6) await aplicar({ tipo: 'transferencia', quiosque_id: shopping.id, destino_id: centro.id, ocorrido_em: em(9, 15), itens: [{ item_id: I['Copo 500 ml'].id, qtd: 50 }] }, gestor);
      if (d === 1) {
        const s = await saldo(centro.id, I['Granola'].id);
        await aplicar({ tipo: 'ajuste', quiosque_id: centro.id, ocorrido_em: em(22), itens: [{ item_id: I['Granola'].id, contado: Math.max(0, Math.round((s - 0.15) * 100) / 100) }] }, centro.operador);
      }
    }
    await c.query('COMMIT');
    const n = (await pool.query('SELECT count(*)::int n, count(DISTINCT op_id)::int ops FROM movimentos')).rows[0];
    console.log(`Demonstração criada: ${n.ops} operações / ${n.n} linhas de movimento em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    await c.query('ROLLBACK'); throw e;
  } finally { c.release(); }
}
