// Áreas do sistema, níveis de permissão e modelos (presets).
// Níveis: 0 = Nenhum, 1 = Ver, 2 = Editar (Editar implica Ver).
// "max" é o maior nível que faz sentido na área (ex.: Painel e Relatórios só têm "Ver").
export const AREAS = [
  { chave: 'painel', rotulo: 'Painel', max: 1 },
  { chave: 'op_venda', rotulo: 'Operação · Venda rápida', max: 2 },
  { chave: 'op_entrada', rotulo: 'Operação · Entrada', max: 2 },
  { chave: 'op_saida', rotulo: 'Operação · Saída/perda', max: 2 },
  { chave: 'op_transferencia', rotulo: 'Operação · Transferência', max: 2 },
  { chave: 'op_contagem', rotulo: 'Operação · Contagem/ajuste', max: 2 },
  { chave: 'relatorios', rotulo: 'Relatórios (inclui exportar CSV)', max: 1 },
  { chave: 'cadastros', rotulo: 'Cadastros', max: 2 },
  { chave: 'usuarios', rotulo: 'Usuários e permissões', max: 2 },
  { chave: 'privacidade', rotulo: 'Privacidade (LGPD)', max: 1 },
];
export const CHAVES = AREAS.map((a) => a.chave);
export const OP_AREA = { venda: 'op_venda', entrada: 'op_entrada', saida: 'op_saida', transferencia: 'op_transferencia', ajuste: 'op_contagem' };

const tudo = (f) => Object.fromEntries(AREAS.map((a) => [a.chave, f(a)]));

export const PRESETS = {
  gestor: {
    rotulo: 'Gestor', descricao: 'Acesso total, todos os quiosques.', todos_quiosques: true,
    permissoes: tudo((a) => a.max),
  },
  supervisor: {
    rotulo: 'Supervisor', descricao: 'Opera e acompanha todos os quiosques; só consulta cadastros; não gerencia usuários.', todos_quiosques: true,
    permissoes: { ...tudo((a) => a.max), cadastros: 1, usuarios: 0 },
  },
  operador: {
    rotulo: 'Operador', descricao: 'Lança no próprio quiosque e consulta painel e relatórios dele.', todos_quiosques: false,
    permissoes: { ...tudo(() => 0), painel: 1, op_venda: 2, op_entrada: 2, op_saida: 2, op_transferencia: 2, op_contagem: 2, relatorios: 1, privacidade: 1 },
  },
};

/** Valida e normaliza um mapa { area: nivel }. Lança Error com mensagem em pt-BR. */
export function normalizar(entrada) {
  const out = {};
  for (const a of AREAS) {
    let n = Number(entrada?.[a.chave] ?? 0);
    if (!Number.isInteger(n) || n < 0 || n > 2) throw new Error('Nível de permissão inválido em ' + a.rotulo);
    if (n > a.max) n = a.max; // ex.: "Editar" em Painel vira "Ver"
    out[a.chave] = n;
  }
  return out;
}

/** Nome do modelo cujo conjunto de permissões é idêntico, ou 'personalizado'. */
export function perfilDe(perms) {
  for (const [nome, p] of Object.entries(PRESETS)) if (CHAVES.every((k) => (perms[k] || 0) === p.permissoes[k])) return nome;
  return 'personalizado';
}

export async function gravarPermissoes(c, usuarioId, perms) {
  for (const a of AREAS)
    await c.query(
      `INSERT INTO permissoes_usuario (usuario_id, area, nivel) VALUES ($1,$2,$3)
       ON CONFLICT (usuario_id, area) DO UPDATE SET nivel = EXCLUDED.nivel`, [usuarioId, a.chave, perms[a.chave]]);
}

export async function lerPermissoes(c, usuarioId) {
  const { rows } = await c.query('SELECT area, nivel FROM permissoes_usuario WHERE usuario_id=$1', [usuarioId]);
  const out = tudo(() => 0);
  for (const r of rows) if (r.area in out) out[r.area] = r.nivel;
  return out;
}
