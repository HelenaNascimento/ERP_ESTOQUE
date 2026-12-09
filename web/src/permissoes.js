// Níveis: 0 = Nenhum, 1 = Ver, 2 = Editar (implica Ver). Espelha api/src/permissoes.js.
export const OPS = [
  ['venda', 'Venda rápida', 'op_venda'], ['entrada', 'Entrada', 'op_entrada'], ['saida', 'Saída/perda', 'op_saida'],
  ['transferencia', 'Transferência', 'op_transferencia'], ['ajuste', 'Contagem', 'op_contagem'],
];
export const nivel = (u, area) => Number(u?.permissoes?.[area] || 0);
export const pode = (u, area, min = 1) => nivel(u, area) >= min;
export const veOperacao = (u) => OPS.some(([, , a]) => nivel(u, a) >= 1);
export const todosQuiosques = (u) => u?.quiosque_id == null;
export const ROTAS = [
  ['painel', 'Painel', (u) => pode(u, 'painel')],
  ['operacao', 'Operação', veOperacao],
  ['relatorios', 'Relatórios', (u) => pode(u, 'relatorios')],
  ['cadastros', 'Cadastros', (u) => pode(u, 'cadastros')],
  ['usuarios', 'Usuários', (u) => pode(u, 'usuarios')],
  ['privacidade', 'Privacidade', (u) => pode(u, 'privacidade')],
];
export const rotasPermitidas = (u) => ROTAS.filter(([, , ok]) => ok(u));
