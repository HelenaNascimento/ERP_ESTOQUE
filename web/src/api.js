const BASE = '/api';
const K_TOKEN = 'em_token', K_USER = 'em_usuario';

export const getToken = () => localStorage.getItem(K_TOKEN);
export function getUsuario() { try { return JSON.parse(localStorage.getItem(K_USER)); } catch { return null; } }
export function salvarSessao(token, usuario) { localStorage.setItem(K_TOKEN, token); localStorage.setItem(K_USER, JSON.stringify(usuario)); }
export function salvarUsuario(usuario) { localStorage.setItem(K_USER, JSON.stringify(usuario)); }
export function limparSessao() { localStorage.removeItem(K_TOKEN); localStorage.removeItem(K_USER); }

export class ErroRede extends Error {}

export async function api(caminho, { method = 'GET', body, raw = false } = {}) {
  const headers = {};
  const t = getToken();
  if (t) headers.Authorization = 'Bearer ' + t;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try { r = await fetch(BASE + caminho, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ErroRede('Sem conexão com o servidor'); }
  if (r.status === 401 && caminho !== '/login') { limparSessao(); window.dispatchEvent(new Event('em-sair')); throw new Error('Sessão expirada. Entre novamente.'); }
  if (r.status === 403) window.dispatchEvent(new Event('em-permissao')); // permissões podem ter mudado: o app reconsulta
  if (raw) return r;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status >= 502) throw new ErroRede('Servidor indisponível'); throw new Error(data.erro || 'Erro ' + r.status); }
  return data;
}

// Catálogo (quiosques, itens, produtos e fichas) guardado no aparelho para uso offline
const K_CAT = 'em_catalogo';
export function catalogoLocal() { try { return JSON.parse(localStorage.getItem(K_CAT)); } catch { return null; } }
export async function carregarCatalogo() {
  try { const c = await api('/catalogo'); localStorage.setItem(K_CAT, JSON.stringify(c)); return c; }
  catch (e) { const c = catalogoLocal(); if (c) return c; throw e; }
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
