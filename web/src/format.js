export const TZ = 'America/Fortaleza';
const UN = { kg: 'kg', litro: 'L', unidade: 'un' };
export function qtd(v, unidade) {
  const n = Number(v) || 0;
  const casas = unidade === 'unidade' ? 0 : n !== 0 && Math.abs(n) < 10 ? 2 : 1;
  return n.toLocaleString('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: 0 }) + ' ' + (UN[unidade] || '');
}
export const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dataBR = (iso) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('pt-BR', { timeZone: TZ }) : '');
export const horaBR = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
export const hojeISO = (deltaDias = 0) => new Date(Date.now() + deltaDias * 86400000).toLocaleDateString('sv-SE', { timeZone: TZ });
export const TIPOS = { entrada: 'Entrada', saida: 'Saída/perda', venda: 'Venda', transferencia: 'Transferência', ajuste: 'Ajuste/contagem' };
