import React, { useEffect, useState } from 'react';
import { uuid } from '../api.js';
import { enfileirar, listarFila, assinar, descartar, sincronizar } from '../offline.js';
import { qtd, brl, horaBR, hojeISO, TIPOS } from '../format.js';
import { OPS, nivel } from '../permissoes.js';

const ABAS = [['venda', 'Venda rápida'], ['entrada', 'Entrada'], ['saida', 'Saída/perda'], ['transferencia', 'Transferência'], ['ajuste', 'Contagem']];
const UN = { kg: 'kg', litro: 'L', unidade: 'un' };

export default function Operacao({ usuario, catalogo }) {
  const todos = usuario.quiosque_id == null; // pode escolher o quiosque
  const abas = ABAS.filter(([k]) => nivel(usuario, OPS.find(([t]) => t === k)[2]) >= 1);
  const [abaSel, setAba] = useState('venda');
  const aba = abas.some(([k]) => k === abaSel) ? abaSel : abas[0]?.[0];
  const somenteLeitura = nivel(usuario, OPS.find(([t]) => t === aba)?.[2]) < 2;
  const [quiosque, setQuiosque] = useState(usuario.quiosque_id || catalogo?.quiosques?.[0]?.id);
  const [toast, setToast] = useState('');
  const [fila, setFila] = useState([]);
  useEffect(() => assinar(() => listarFila().then(setFila)), []);
  useEffect(() => { if (!quiosque && catalogo?.quiosques?.length) setQuiosque(catalogo.quiosques[0].id); }, [catalogo]);

  if (!catalogo) return <p className="aviso">Conecte-se à internet uma vez para baixar o catálogo de produtos e insumos.</p>;
  const insumos = catalogo.itens.filter((i) => i.tipo === 'insumo' && i.ativo);
  const quiosques = catalogo.quiosques.filter((q) => q.ativo);

  async function registrar(op, msg) {
    await enfileirar({ id: uuid(), quiosque_id: Number(quiosque), ocorrido_em: new Date().toISOString(), ...op });
    setToast(msg + (navigator.onLine ? '' : ' · pendente de sincronizar'));
    setTimeout(() => setToast(''), 3500);
  }
  const props = { insumos, quiosques, quiosque: Number(quiosque), registrar };

  return (
    <div className="operacao">
      <div className="titulo-linha">
        <h2>Operação</h2>
        {todos ? (
          <select className="sel-quiosque" value={quiosque} onChange={(e) => setQuiosque(e.target.value)} aria-label="Quiosque">
            {quiosques.map((q) => <option key={q.id} value={q.id}>{q.nome}</option>)}
          </select>
        ) : <span className="sutil">{usuario.quiosque_nome}</span>}
      </div>
      <div className="abas">
        {abas.map(([k, t]) => <button key={k} className={aba === k ? 'aba ativa' : 'aba'} onClick={() => setAba(k)}>{t}</button>)}
      </div>
      {somenteLeitura && <p className="aviso" data-testid="aviso-leitura">Somente leitura: você pode ver esta tela, mas não tem permissão para registrar.</p>}
      <fieldset className="sem-borda" disabled={somenteLeitura}>
      {aba === 'venda' && <Venda produtos={catalogo.produtos.filter((p) => p.ativo)} {...props} />}
      {aba === 'entrada' && <Entrada {...props} />}
      {aba === 'saida' && <Saida {...props} />}
      {aba === 'transferencia' && <Transferencia {...props} />}
      {aba === 'ajuste' && <Contagem {...props} />}
      </fieldset>
      {toast && <div className="toast" role="status" data-testid="toast">{toast}</div>}

      {fila.length > 0 && (
        <section className="cartao fila">
          <h3>Pendentes de sincronizar ({fila.length})</h3>
          <p className="sutil">Ficam guardados neste aparelho e sobem sozinhos quando a internet voltar.</p>
          <ul className="lista">
            {fila.map((o) => (
              <li key={o.id}>
                <div><strong>{TIPOS[o.tipo]}</strong><small>{horaBR(o.ocorrido_em)} · {o.itens.length} item(ns)</small>
                  {o._erro && <small className="txt-erro">Recusado: {o._erro}</small>}</div>
                <div className="dir">{o._erro ? <button className="btn" onClick={() => descartar(o.id)}>Descartar</button> : <span className="etiqueta atencao">pendente</span>}</div>
              </li>
            ))}
          </ul>
          <button className="btn" onClick={() => sincronizar()}>Sincronizar agora</button>
        </section>
      )}
    </div>
  );
}

function Venda({ produtos, registrar }) {
  const [carrinho, setCarrinho] = useState({});
  const mudar = (id, d) => setCarrinho((c) => { const n = Math.max(0, (c[id] || 0) + d); const x = { ...c, [id]: n }; if (!n) delete x[id]; return x; });
  const total = produtos.reduce((s, p) => s + (carrinho[p.id] || 0) * (p.preco_venda || 0), 0);
  const qtdTotal = Object.values(carrinho).reduce((a, b) => a + b, 0);
  return (
    <section>
      <div className="grade-produtos">
        {produtos.map((p) => (
          <div key={p.id} className={'produto ' + (carrinho[p.id] ? 'sel' : '')}>
            <button className="produto-add" onClick={() => mudar(p.id, 1)} aria-label={'Adicionar ' + p.nome}>
              <strong>{p.nome}</strong><span>{brl(p.preco_venda)}</span>
              {carrinho[p.id] > 0 && <b className="contador">{carrinho[p.id]}</b>}
            </button>
            {carrinho[p.id] > 0 && <button className="produto-menos" onClick={() => mudar(p.id, -1)} aria-label={'Remover ' + p.nome}>−</button>}
          </div>
        ))}
      </div>
      <div className="barra-venda">
        <div><small>{qtdTotal} item(ns)</small><strong>{brl(total)}</strong></div>
        <button className="btn primario grande" disabled={!qtdTotal} onClick={async () => {
          await registrar({ tipo: 'venda', itens: Object.entries(carrinho).map(([id, q]) => ({ produto_id: Number(id), qtd: q })) }, 'Venda registrada');
          setCarrinho({});
        }}>Registrar venda</button>
      </div>
    </section>
  );
}

function CampoItem({ insumos, item, setItem }) {
  return (
    <label>Item<select value={item} onChange={(e) => setItem(e.target.value)} required>
      <option value="">Selecione…</option>
      {insumos.map((i) => <option key={i.id} value={i.id}>{i.nome} ({UN[i.unidade]})</option>)}
    </select></label>
  );
}
const unidadeDe = (insumos, id) => UN[insumos.find((i) => String(i.id) === String(id))?.unidade] || '';
const n = (v) => parseFloat(String(v).replace(',', '.'));

function Entrada({ insumos, registrar }) {
  const [item, setItem] = useState(''); const [q, setQ] = useState(''); const [lote, setLote] = useState(''); const [val, setVal] = useState('');
  return (
    <form className="cartao form" onSubmit={async (e) => { e.preventDefault();
      await registrar({ tipo: 'entrada', motivo: 'recebimento', itens: [{ item_id: Number(item), qtd: n(q), lote: lote || null, validade: val || null }] }, 'Entrada registrada');
      setItem(''); setQ(''); setLote(''); setVal(''); }}>
      <CampoItem insumos={insumos} item={item} setItem={setItem} />
      <label>Quantidade {unidadeDe(insumos, item) && <small>({unidadeDe(insumos, item)})</small>}<input inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} required pattern="[0-9]+([.,][0-9]+)?" /></label>
      <div className="duas">
        <label>Lote<input value={lote} onChange={(e) => setLote(e.target.value)} placeholder="ex.: ACA-1208" /></label>
        <label>Validade<input type="date" value={val} min={hojeISO()} onChange={(e) => setVal(e.target.value)} /></label>
      </div>
      <button className="btn primario grande">Registrar entrada</button>
    </form>
  );
}

function Saida({ insumos, registrar }) {
  const [item, setItem] = useState(''); const [q, setQ] = useState(''); const [motivo, setMotivo] = useState('perda');
  return (
    <form className="cartao form" onSubmit={async (e) => { e.preventDefault();
      await registrar({ tipo: 'saida', motivo, itens: [{ item_id: Number(item), qtd: n(q) }] }, 'Saída registrada'); setItem(''); setQ(''); }}>
      <CampoItem insumos={insumos} item={item} setItem={setItem} />
      <label>Quantidade {unidadeDe(insumos, item) && <small>({unidadeDe(insumos, item)})</small>}<input inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} required pattern="[0-9]+([.,][0-9]+)?" /></label>
      <label>Motivo<select value={motivo} onChange={(e) => setMotivo(e.target.value)}>
        <option value="perda">Perda</option><option value="vencido">Produto vencido</option><option value="avaria">Avaria</option><option value="consumo interno">Consumo interno</option>
      </select></label>
      <button className="btn primario grande">Registrar saída</button>
    </form>
  );
}

function Transferencia({ insumos, quiosques, quiosque, registrar }) {
  const [item, setItem] = useState(''); const [q, setQ] = useState(''); const [destino, setDestino] = useState('');
  const outros = quiosques.filter((x) => x.id !== quiosque);
  return (
    <form className="cartao form" onSubmit={async (e) => { e.preventDefault();
      await registrar({ tipo: 'transferencia', destino_id: Number(destino), itens: [{ item_id: Number(item), qtd: n(q) }] }, 'Transferência registrada'); setItem(''); setQ(''); }}>
      <label>Enviar para<select value={destino} onChange={(e) => setDestino(e.target.value)} required>
        <option value="">Selecione…</option>{outros.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
      </select></label>
      <CampoItem insumos={insumos} item={item} setItem={setItem} />
      <label>Quantidade {unidadeDe(insumos, item) && <small>({unidadeDe(insumos, item)})</small>}<input inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} required pattern="[0-9]+([.,][0-9]+)?" /></label>
      <button className="btn primario grande">Registrar transferência</button>
    </form>
  );
}

function Contagem({ insumos, registrar }) {
  const [valores, setValores] = useState({});
  const preenchidos = Object.entries(valores).filter(([, v]) => v !== '' && !isNaN(n(v)));
  return (
    <form className="cartao form" onSubmit={async (e) => { e.preventDefault();
      await registrar({ tipo: 'ajuste', motivo: 'contagem', itens: preenchidos.map(([id, v]) => ({ item_id: Number(id), contado: n(v) })) }, 'Contagem registrada');
      setValores({}); }}>
      <p className="sutil">Informe só o que contou. O sistema lança a diferença como ajuste.</p>
      <div className="contagem">
        {insumos.map((i) => (
          <label key={i.id} className="linha-contagem"><span>{i.nome}</span>
            <span className="campo-un"><input inputMode="decimal" value={valores[i.id] ?? ''} onChange={(e) => setValores({ ...valores, [i.id]: e.target.value })} /><small>{UN[i.unidade]}</small></span>
          </label>
        ))}
      </div>
      <button className="btn primario grande" disabled={!preenchidos.length}>Registrar contagem ({preenchidos.length})</button>
    </form>
  );
}
