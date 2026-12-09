import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { hojeISO, qtd, TIPOS } from '../format.js';

export default function Relatorios({ usuario, catalogo }) {
  const gestor = usuario.quiosque_id == null; // vê todos os quiosques
  const [f, setF] = useState({ de: hojeISO(-6), ate: hojeISO(), quiosque_id: '', tipo: '' });
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState('');
  const qs = () => new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString();
  async function buscar() { setErro(''); try { setLinhas((await api('/relatorios/movimentos?' + qs())).linhas); } catch (e) { setErro(e.message); } }
  async function exportar() {
    try {
      const r = await api('/relatorios/movimentos?formato=csv&' + qs(), { raw: true });
      if (!r.ok) throw new Error('Falha ao exportar');
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `movimentos_${f.de}_a_${f.ate}.csv` });
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (e) { setErro(e.message); }
  }
  useEffect(() => { buscar(); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div>
      <h2>Relatórios · movimentos</h2>
      <div className="cartao filtros">
        <label>De<input type="date" value={f.de} onChange={set('de')} /></label>
        <label>Até<input type="date" value={f.ate} onChange={set('ate')} /></label>
        {gestor && <label>Quiosque<select value={f.quiosque_id} onChange={set('quiosque_id')}><option value="">Todos</option>
          {(catalogo?.quiosques || []).map((q) => <option key={q.id} value={q.id}>{q.nome}</option>)}</select></label>}
        <label>Tipo<select value={f.tipo} onChange={set('tipo')}><option value="">Todos</option>
          {Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <div className="acoes"><button className="btn primario" onClick={buscar}>Filtrar</button><button className="btn" onClick={exportar}>Exportar CSV</button></div>
      </div>
      {erro && <p className="aviso erro">{erro}</p>}
      {linhas && (
        <div className="cartao tabela-wrap">
          <p className="sutil">{linhas.length >= 2000 ? 'Mostrando as 2.000 linhas mais recentes (o CSV traz todas).' : linhas.length + ' linha(s)'}</p>
          <table className="tabela">
            <thead><tr><th>Data</th><th>Tipo</th><th>Quiosque</th><th>Item</th><th className="num">Qtd</th><th>Lote</th><th>Detalhe</th></tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id}>
                  <td>{l.data}</td><td>{TIPOS[l.tipo]}</td><td>{l.quiosque.replace('Quiosque ', '')}</td><td>{l.item}</td>
                  <td className={'num ' + (l.quantidade < 0 ? 'neg' : 'pos')}>{qtd(l.quantidade, l.unidade)}</td>
                  <td>{l.lote || '—'}</td>
                  <td className="sutil">{l.produto ? `${l.produto_qtd}× ${l.produto}` : l.contraparte ? (l.quantidade < 0 ? '→ ' : '← ') + l.contraparte : l.motivo || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
