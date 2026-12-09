// Aplica uma "operação" vinda do aparelho no livro-razão de movimentos.
// Regras: idempotente por op_id (UUID do cliente); baixa de lotes por FEFO
// (primeiro que vence, primeiro que sai); venda baixa insumos pela ficha técnica.
export class ErroOp extends Error {}

const TIPOS = ['entrada', 'saida', 'venda', 'transferencia', 'ajuste'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const r4 = (x) => Math.round(x * 10000) / 10000;
const EPS = 0.00005;

function num(v, nome) {
  const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n)) throw new ErroOp(`Valor inválido em ${nome}`);
  return n;
}

async function fefo(c, quiosqueId, itemId, qtd) {
  const { rows } = await c.query(
    `SELECT s.lote_id, s.saldo FROM v_saldo_lote s JOIN lotes l ON l.id = s.lote_id
      WHERE s.quiosque_id = $1 AND s.item_id = $2 AND s.saldo > $3
      ORDER BY l.validade NULLS LAST, l.id`, [quiosqueId, itemId, EPS]);
  const partes = [];
  let resto = qtd;
  for (const r of rows) {
    if (resto <= EPS) break;
    const tira = Math.min(resto, r.saldo);
    partes.push({ lote_id: r.lote_id, qtd: r4(tira) });
    resto = r4(resto - tira);
  }
  if (resto > EPS) partes.push({ lote_id: null, qtd: r4(resto) }); // sem lote (pode negativar)
  return partes;
}

async function saldo(c, quiosqueId, itemId) {
  const { rows } = await c.query('SELECT COALESCE(SUM(quantidade),0) AS s FROM movimentos WHERE quiosque_id=$1 AND item_id=$2', [quiosqueId, itemId]);
  return rows[0].s;
}

async function itemValido(c, itemId, tipo = 'insumo') {
  const { rows } = await c.query('SELECT id FROM itens WHERE id=$1 AND tipo=$2', [itemId, tipo]);
  if (!rows.length) throw new ErroOp(`Item ${itemId} não encontrado`);
}

/** @returns {'aceita'|'duplicada'} */
export async function aplicarOperacao(c, op, usuario) {
  if (!op || typeof op !== 'object') throw new ErroOp('Operação inválida');
  if (!UUID_RE.test(String(op.id || ''))) throw new ErroOp('Operação sem UUID válido');
  if (!TIPOS.includes(op.tipo)) throw new ErroOp('Tipo de operação inválido');
  const qid = Number(op.quiosque_id);
  if (!Number.isInteger(qid)) throw new ErroOp('Quiosque inválido');
  if (usuario.quiosque_id != null && qid !== usuario.quiosque_id)
    throw new ErroOp('Operador só pode lançar no próprio quiosque');
  if (!Array.isArray(op.itens) || op.itens.length === 0 || op.itens.length > 100) throw new ErroOp('Operação sem itens');

  // serializa operações do mesmo quiosque (evita corrida no FEFO e na checagem de duplicidade)
  await c.query('SELECT pg_advisory_xact_lock(4201, $1)', [qid]);
  const dup = await c.query('SELECT 1 FROM movimentos WHERE op_id = $1 LIMIT 1', [op.id]);
  if (dup.rowCount) return 'duplicada';

  const q = await c.query('SELECT id FROM quiosques WHERE id=$1 AND ativo', [qid]);
  if (!q.rowCount) throw new ErroOp('Quiosque não encontrado');

  let quando = op.ocorrido_em ? new Date(op.ocorrido_em) : new Date();
  if (isNaN(quando) || quando.getTime() > Date.now() + 10 * 60 * 1000) quando = new Date();

  let seq = 0;
  const add = (m) => c.query(
    `INSERT INTO movimentos (op_id, seq, tipo, quiosque_id, item_id, lote_id, quantidade, produto_id, produto_qtd,
       quiosque_contraparte_id, motivo, usuario_id, ocorrido_em)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [op.id, seq++, op.tipo, m.quiosque_id ?? qid, m.item_id, m.lote_id ?? null, r4(m.quantidade), m.produto_id ?? null,
     m.produto_qtd ?? null, m.contraparte ?? null, m.motivo ?? op.motivo ?? null, usuario.id ?? null, quando]);

  switch (op.tipo) {
    case 'entrada': {
      for (const it of op.itens) {
        const itemId = Number(it.item_id); await itemValido(c, itemId);
        const qtd = num(it.qtd, 'quantidade'); if (qtd <= 0) throw new ErroOp('Quantidade deve ser maior que zero');
        let loteId = null;
        const codigo = String(it.lote || '').trim().slice(0, 60);
        if (codigo) {
          const validade = it.validade ? String(it.validade).slice(0, 10) : null;
          const l = await c.query(
            `INSERT INTO lotes (item_id, codigo, validade) VALUES ($1,$2,$3)
             ON CONFLICT (item_id, codigo) DO UPDATE SET validade = COALESCE(EXCLUDED.validade, lotes.validade)
             RETURNING id`, [itemId, codigo, validade]);
          loteId = l.rows[0].id;
        }
        await add({ item_id: itemId, lote_id: loteId, quantidade: qtd });
      }
      break;
    }
    case 'saida': {
      for (const it of op.itens) {
        const itemId = Number(it.item_id); await itemValido(c, itemId);
        const qtd = num(it.qtd, 'quantidade'); if (qtd <= 0) throw new ErroOp('Quantidade deve ser maior que zero');
        for (const p of await fefo(c, qid, itemId, qtd)) await add({ item_id: itemId, lote_id: p.lote_id, quantidade: -p.qtd, motivo: op.motivo || 'perda' });
      }
      break;
    }
    case 'venda': {
      const porProduto = new Map();
      for (const it of op.itens) {
        const pid = Number(it.produto_id); const qtd = num(it.qtd, 'quantidade');
        if (!Number.isInteger(pid) || qtd <= 0) throw new ErroOp('Item de venda inválido');
        porProduto.set(pid, (porProduto.get(pid) || 0) + qtd);
      }
      for (const [pid, qtd] of porProduto) {
        const ficha = await c.query(
          `SELECT f.insumo_id, f.quantidade FROM ficha_tecnica f JOIN itens p ON p.id=f.produto_id
           WHERE f.produto_id=$1 AND p.tipo='produto' ORDER BY f.insumo_id`, [pid]);
        if (!ficha.rowCount) throw new ErroOp(`Produto ${pid} sem ficha técnica`);
        for (const f of ficha.rows) {
          for (const p of await fefo(c, qid, f.insumo_id, r4(qtd * f.quantidade)))
            await add({ item_id: f.insumo_id, lote_id: p.lote_id, quantidade: -p.qtd, produto_id: pid, produto_qtd: qtd });
        }
      }
      break;
    }
    case 'transferencia': {
      const destino = Number(op.destino_id);
      if (!Number.isInteger(destino) || destino === qid) throw new ErroOp('Destino da transferência inválido');
      const d = await c.query('SELECT id FROM quiosques WHERE id=$1 AND ativo', [destino]);
      if (!d.rowCount) throw new ErroOp('Quiosque de destino não encontrado');
      for (const it of op.itens) {
        const itemId = Number(it.item_id); await itemValido(c, itemId);
        const qtd = num(it.qtd, 'quantidade'); if (qtd <= 0) throw new ErroOp('Quantidade deve ser maior que zero');
        for (const p of await fefo(c, qid, itemId, qtd)) {
          await add({ item_id: itemId, lote_id: p.lote_id, quantidade: -p.qtd, contraparte: destino });
          await add({ quiosque_id: destino, item_id: itemId, lote_id: p.lote_id, quantidade: p.qtd, contraparte: qid });
        }
      }
      break;
    }
    case 'ajuste': { // contagem física: informa o contado, o sistema lança a diferença
      for (const it of op.itens) {
        const itemId = Number(it.item_id); await itemValido(c, itemId);
        const contado = num(it.contado, 'contagem'); if (contado < 0) throw new ErroOp('Contagem não pode ser negativa');
        const delta = r4(contado - (await saldo(c, qid, itemId)));
        const motivo = `contagem: ${contado}`;
        if (delta < -EPS) {
          for (const p of await fefo(c, qid, itemId, -delta)) await add({ item_id: itemId, lote_id: p.lote_id, quantidade: -p.qtd, motivo });
        } else {
          await add({ item_id: itemId, quantidade: Math.max(delta, 0), motivo });
        }
      }
      break;
    }
  }
  return 'aceita';
}
