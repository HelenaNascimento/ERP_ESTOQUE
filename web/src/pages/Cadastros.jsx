import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const DEF = {
  quiosques: { titulo: 'Quiosques', campos: [['nome', 'Nome'], ['endereco', 'Endereço'], ['ativo', 'Ativo', 'bool']] },
  fornecedores: { titulo: 'Fornecedores', campos: [['nome', 'Nome'], ['contato', 'Contato'], ['prazo_dias', 'Prazo de entrega (dias)', 'int']] },
  itens: { titulo: 'Itens', campos: [['nome', 'Nome'], ['tipo', 'Tipo', ['insumo', 'produto']], ['unidade', 'Unidade base', ['kg', 'litro', 'unidade']],
    ['fornecedor_id', 'Fornecedor', 'fornecedor'], ['preco_venda', 'Preço de venda (R$)', 'dec'], ['ativo', 'Ativo', 'bool']] },
};

export default function Cadastros({ catalogo, onAlterou, editar }) {
  const [aba, setAba] = useState('itens');
  return (
    <div>
      <h2>Cadastros</h2>
      {!editar && <p className="aviso" data-testid="aviso-leitura">Somente leitura: você pode consultar os cadastros, mas não alterá-los.</p>}
      <div className="abas">
        {[['quiosques', 'Quiosques'], ['fornecedores', 'Fornecedores'], ['itens', 'Itens'], ['ficha', 'Ficha técnica'], ['minimos', 'Estoque mínimo']].map(([k, t]) =>
          <button key={k} className={aba === k ? 'aba ativa' : 'aba'} onClick={() => setAba(k)}>{t}</button>)}
      </div>
      {DEF[aba] && <Crud key={aba} rota={aba} def={DEF[aba]} catalogo={catalogo} onAlterou={onAlterou} editar={editar} />}
      {aba === 'ficha' && <Ficha catalogo={catalogo} onAlterou={onAlterou} editar={editar} />}
      {aba === 'minimos' && <Minimos catalogo={catalogo} onAlterou={onAlterou} editar={editar} />}
    </div>
  );
}

function Crud({ rota, def, catalogo, onAlterou, editar }) {
  const [lista, setLista] = useState([]);
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState('');
  const carregar = () => api('/' + rota).then(setLista).catch((e) => setMsg(e.message));
  useEffect(() => { carregar(); }, []);
  const forn = catalogo?.fornecedores || [];
  async function salvar(e) {
    e.preventDefault(); setMsg('');
    const body = {};
    for (const [k, , t] of def.campos) {
      let v = edit[k];
      if (t === 'int' || t === 'fornecedor') v = v === '' || v == null ? null : parseInt(v, 10);
      if (t === 'dec') v = v === '' || v == null ? null : parseFloat(String(v).replace(',', '.'));
      if (t === 'bool') v = !!v;
      body[k] = v;
    }
    try {
      await api('/' + rota + (edit.id ? '/' + edit.id : ''), { method: edit.id ? 'PUT' : 'POST', body });
      setEdit(null); setMsg('Salvo.'); carregar(); onAlterou?.();
    } catch (er) { setMsg(er.message); }
  }
  const exibir = (r, k, t) => t === 'bool' ? (r[k] ? 'sim' : 'não') : t === 'fornecedor' ? (forn.find((f) => f.id === r[k])?.nome || '—') : r[k] ?? '—';
  return (
    <div className="cartao">
      <div className="titulo-linha"><h3>{def.titulo}</h3>{editar && <button className="btn primario" onClick={() => setEdit({ ativo: true })}>+ Novo</button>}</div>
      {msg && <p className="aviso">{msg}</p>}
      {edit && (
        <form className="form editor" onSubmit={salvar}>
          {def.campos.map(([k, rot, t]) => (
            <label key={k} className={t === 'bool' ? 'check' : ''}>{rot}
              {Array.isArray(t) ? <select value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} required><option value="">—</option>{t.map((o) => <option key={o}>{o}</option>)}</select>
                : t === 'fornecedor' ? <select value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}><option value="">—</option>{forn.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</select>
                : t === 'bool' ? <input type="checkbox" checked={!!edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.checked })} />
                : <input value={edit[k] ?? ''} inputMode={t ? 'decimal' : undefined} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} required={k === 'nome'} />}
            </label>
          ))}
          <div className="acoes"><button className="btn primario">Salvar</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancelar</button></div>
        </form>
      )}
      <div className="tabela-wrap">
        <table className="tabela">
          <thead><tr>{def.campos.map(([k, r]) => <th key={k}>{r}</th>)}<th></th></tr></thead>
          <tbody>{lista.map((r) => (
            <tr key={r.id}>{def.campos.map(([k, , t]) => <td key={k}>{String(exibir(r, k, t))}</td>)}
              <td>{editar && <button className="btn-link" onClick={() => setEdit({ ...r })}>Editar</button>}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function Ficha({ catalogo, onAlterou, editar }) {
  const produtos = catalogo?.produtos || [];
  const insumos = (catalogo?.itens || []).filter((i) => i.tipo === 'insumo');
  const [pid, setPid] = useState(produtos[0]?.id || '');
  const [linhas, setLinhas] = useState([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { const p = produtos.find((x) => String(x.id) === String(pid)); setLinhas(p ? p.ficha.map((f) => ({ ...f })) : []); }, [pid, catalogo]);
  async function salvar() {
    try { await api('/ficha/' + pid, { method: 'PUT', body: { linhas } }); setMsg('Ficha técnica salva.'); onAlterou?.(); } catch (e) { setMsg(e.message); }
  }
  return (
    <fieldset className="cartao form sem-borda" disabled={!editar}>
      <label>Produto vendido<select value={pid} onChange={(e) => setPid(e.target.value)}>{produtos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
      <p className="sutil">Cada unidade vendida baixa automaticamente estes insumos (na unidade base do insumo).</p>
      {linhas.map((l, i) => (
        <div key={i} className="duas">
          <select value={l.insumo_id} onChange={(e) => setLinhas(linhas.map((x, j) => j === i ? { ...x, insumo_id: Number(e.target.value) } : x))}>
            {insumos.map((s) => <option key={s.id} value={s.id}>{s.nome} ({s.unidade})</option>)}
          </select>
          <span className="campo-un">
            <input inputMode="decimal" value={l.quantidade} onChange={(e) => setLinhas(linhas.map((x, j) => j === i ? { ...x, quantidade: e.target.value.replace(',', '.') } : x))} />
            {editar && <button type="button" className="btn-link" onClick={() => setLinhas(linhas.filter((_, j) => j !== i))}>remover</button>}
          </span>
        </div>
      ))}
      {editar && <div className="acoes">
        <button className="btn" onClick={() => setLinhas([...linhas, { insumo_id: insumos[0]?.id, quantidade: '' }])}>+ Insumo</button>
        <button className="btn primario" onClick={salvar}>Salvar ficha</button>
      </div>}
      {msg && <p className="aviso">{msg}</p>}
    </fieldset>
  );
}

function Minimos({ catalogo, onAlterou, editar }) {
  const quiosques = catalogo?.quiosques || [];
  const insumos = (catalogo?.itens || []).filter((i) => i.tipo === 'insumo');
  const [qid, setQid] = useState(quiosques[0]?.id || '');
  const [val, setVal] = useState({});
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const m = {}; for (const x of catalogo?.minimos || []) if (String(x.quiosque_id) === String(qid)) m[x.item_id] = x.minimo; setVal(m);
  }, [qid, catalogo]);
  async function salvar() {
    const minimos = Object.entries(val).filter(([, v]) => v !== '' && v != null).map(([item_id, v]) => ({ quiosque_id: Number(qid), item_id: Number(item_id), minimo: parseFloat(String(v).replace(',', '.')) }));
    try { await api('/minimos', { method: 'PUT', body: { minimos } }); setMsg('Mínimos salvos.'); onAlterou?.(); } catch (e) { setMsg(e.message); }
  }
  return (
    <fieldset className="cartao form sem-borda" disabled={!editar}>
      <label>Quiosque<select value={qid} onChange={(e) => setQid(e.target.value)}>{quiosques.map((q) => <option key={q.id} value={q.id}>{q.nome}</option>)}</select></label>
      <div className="contagem">
        {insumos.map((i) => (
          <label key={i.id} className="linha-contagem"><span>{i.nome}</span>
            <span className="campo-un"><input inputMode="decimal" value={val[i.id] ?? ''} onChange={(e) => setVal({ ...val, [i.id]: e.target.value })} /><small>{i.unidade}</small></span>
          </label>
        ))}
      </div>
      {editar && <button className="btn primario grande" onClick={salvar}>Salvar mínimos</button>}
      {msg && <p className="aviso">{msg}</p>}
    </fieldset>
  );
}
