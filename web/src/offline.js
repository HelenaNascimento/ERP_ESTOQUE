// Fila offline no IndexedDB. Cada operação tem UUID gerado no aparelho:
// reenviar a mesma operação nunca duplica (o servidor ignora op_id repetido).
import { api, ErroRede } from './api.js';

const DB = 'estoque-modelo', STORE = 'fila';
let dbp;
function abrir() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function store(modo, fn) {
  const db = await abrir();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, modo);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => res(out?.result ?? out);
    tx.onerror = () => rej(tx.error);
  });
}
export const listarFila = () => store('readonly', (s) => s.getAll());

const ouvintes = new Set();
let estado = { pendentes: 0, erros: 0, sincronizando: false, online: navigator.onLine, ultima: null };
export function assinar(fn) { ouvintes.add(fn); fn(estado); return () => ouvintes.delete(fn); }
async function avisar(extra = {}) {
  const fila = await listarFila();
  estado = { ...estado, ...extra, online: navigator.onLine, pendentes: fila.filter((o) => !o._erro).length, erros: fila.filter((o) => o._erro).length };
  ouvintes.forEach((fn) => fn(estado));
}

export async function enfileirar(op) {
  await store('readwrite', (s) => s.put({ ...op, _criado: Date.now() }));
  await avisar();
  sincronizar();
}
export async function descartar(id) { await store('readwrite', (s) => s.delete(id)); await avisar(); }

let rodando = false;
export async function sincronizar() {
  if (rodando || !navigator.onLine) { await avisar(); return; }
  const fila = (await listarFila()).filter((o) => !o._erro);
  if (!fila.length) { await avisar(); return; }
  rodando = true; await avisar({ sincronizando: true });
  try {
    const ops = fila.map(({ _criado, _erro, ...op }) => op);
    const r = await api('/sync', { method: 'POST', body: { ops } });
    const ok = new Set([...r.aceitas, ...r.duplicadas]);
    await store('readwrite', (s) => {
      for (const o of fila) if (ok.has(o.id)) s.delete(o.id);
      for (const e of r.rejeitadas) { const o = fila.find((x) => x.id === e.id); if (o) s.put({ ...o, _erro: e.erro }); }
    });
    await avisar({ ultima: new Date().toISOString() });
  } catch (e) {
    if (!(e instanceof ErroRede)) console.warn(e);
  } finally {
    rodando = false; await avisar({ sincronizando: false });
  }
}

window.addEventListener('online', () => sincronizar());
window.addEventListener('offline', () => avisar());
setInterval(() => sincronizar(), 15000);
