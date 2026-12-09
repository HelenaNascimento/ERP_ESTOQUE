import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { qtd, brl, dataBR, horaBR } from '../format.js';

const K = 'em_painel_';

export default function Painel({ usuario, catalogo }) {
  const gestor = usuario.quiosque_id == null; // vê todos os quiosques
  const [filtro, setFiltro] = useState('');
  const [dados, setDados] = useState(null);
  const [offline, setOffline] = useState(false);
  const [erro, setErro] = useState('');

  async function carregar() {
    setErro('');
    try {
      const d = await api('/painel' + (filtro ? '?quiosque_id=' + filtro : ''));
      setDados(d); setOffline(false); localStorage.setItem(K + filtro, JSON.stringify(d));
    } catch (e) {
      const c = localStorage.getItem(K + filtro);
      if (c) { setDados(JSON.parse(c)); setOffline(true); } else setErro(e.message);
    }
  }
  useEffect(() => { carregar(); const t = setInterval(carregar, 60000); return () => clearInterval(t); }, [filtro]);

  const v = useMemo(() => {
    if (!dados) return null;
    const vendas = dados.vendas.reduce((a, x) => ({ hoje: a.hoje + x.hoje_valor, un: a.un + x.hoje_unidades, semana: a.semana + x.semana_valor }), { hoje: 0, un: 0, semana: 0 });
    const abaixo = dados.linhas.filter((l) => l.abaixo_minimo).sort((a, b) => a.saldo / a.minimo - b.saldo / b.minimo);
    const sugestao = dados.linhas.filter((l) => l.sugestao > 0);
    const porFornecedor = {};
    for (const s of sugestao) (porFornecedor[s.fornecedor || 'Sem fornecedor'] ||= { prazo: s.prazo, itens: [] }).itens.push(s);
    const itens = {};
    for (const l of dados.linhas) {
      const it = (itens[l.item] ||= { item: l.item, unidade: l.unidade, total: 0, minimo: 0, por: {} });
      it.total += l.saldo; it.minimo += l.minimo; it.por[l.quiosque_id] = l;
    }
    return { vendas, abaixo, sugestao, porFornecedor, itens: Object.values(itens) };
  }, [dados]);

  if (erro) return <p className="aviso erro">{erro}</p>;
  if (!dados || !v) return <p className="carregando">Carregando painel…</p>;
  const nomeQ = (id) => dados.quiosques.find((q) => q.id === id)?.nome?.replace('Quiosque ', '') ?? id;

  return (
    <div className="painel">
      <div className="titulo-linha">
        <h2>{gestor && !filtro ? 'Painel consolidado' : 'Painel · ' + (dados.quiosques[0]?.nome || '')}</h2>
        <span className="sutil">{offline ? 'Sem conexão · dados de ' : 'Atualizado '}{horaBR(dados.gerado_em)}</span>
      </div>
      {gestor && (
        <div className="chips" role="tablist">
          <button className={!filtro ? 'chip ativo' : 'chip'} onClick={() => setFiltro('')}>Todos</button>
          {(catalogo?.quiosques || []).filter((q) => q.ativo).map((q) => (
            <button key={q.id} className={String(q.id) === filtro ? 'chip ativo' : 'chip'} onClick={() => setFiltro(String(q.id))}>{q.nome.replace('Quiosque ', '')}</button>
          ))}
        </div>
      )}

      <section className="kpis">
        <div className="kpi"><span>Vendas hoje</span><strong>{brl(v.vendas.hoje)}</strong><small>{v.vendas.un} itens vendidos</small></div>
        <div className="kpi"><span>Últimos 7 dias</span><strong>{brl(v.vendas.semana)}</strong><small>{dados.quiosques.length} quiosque(s)</small></div>
        <div className={'kpi ' + (v.abaixo.length ? 'alerta' : '')}><span>Abaixo do mínimo</span><strong>{v.abaixo.length}</strong><small>itens em alerta</small></div>
        <div className={'kpi ' + (dados.vencendo.length ? 'atencao' : '')}><span>Lotes vencendo</span><strong>{dados.vencendo.length}</strong><small>em até 7 dias</small></div>
      </section>

      <section className="cartao">
        <h3>⚠️ Itens abaixo do estoque mínimo</h3>
        {v.abaixo.length === 0 ? <p className="sutil">Nenhum item abaixo do mínimo.</p> : (
          <ul className="lista">
            {v.abaixo.map((l) => (
              <li key={l.quiosque_id + '-' + l.item_id} className="linha-alerta">
                <div><strong>{l.item}</strong><small>{l.quiosque}</small></div>
                <div className="dir"><span className="valor critico">{qtd(l.saldo, l.unidade)}</span><small>mínimo {qtd(l.minimo, l.unidade)}</small></div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="cartao">
        <h3>⏳ Lotes vencendo em até 7 dias</h3>
        {dados.vencendo.length === 0 ? <p className="sutil">Nenhum lote perto do vencimento.</p> : (
          <ul className="lista">
            {dados.vencendo.map((l, i) => (
              <li key={i}>
                <div><strong>{l.item}</strong><small>{l.quiosque} · lote {l.lote}</small></div>
                <div className="dir">
                  <span className={'etiqueta ' + (l.dias < 0 ? 'critico' : l.dias <= 2 ? 'critico' : 'atencao')}>
                    {l.dias < 0 ? 'Vencido' : l.dias === 0 ? 'Vence hoje' : `${l.dias} dia${l.dias > 1 ? 's' : ''}`}
                  </span>
                  <small>{qtd(l.saldo, l.unidade)} · {dataBR(l.validade)}</small>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="cartao">
        <h3>🛒 Sugestão de compra</h3>
        <p className="sutil formula">Consumo médio diário (últimos {dados.dias} dias) × prazo do fornecedor + estoque mínimo − saldo atual</p>
        {v.sugestao.length === 0 ? <p className="sutil">Nada a comprar agora.</p> : Object.entries(v.porFornecedor).map(([f, g]) => (
          <div key={f} className="grupo">
            <h4>{f} <small>· prazo {g.prazo} dia{g.prazo === 1 ? '' : 's'}</small></h4>
            <ul className="lista">
              {g.itens.map((s) => (
                <li key={s.quiosque_id + '-' + s.item_id}>
                  <div><strong>{s.item}</strong><small>{s.quiosque} · consumo {qtd(s.consumo_diario, s.unidade)}/dia · saldo {qtd(s.saldo, s.unidade)}</small></div>
                  <div className="dir"><span className="valor">{qtd(s.sugestao, s.unidade)}</span><small>comprar</small></div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="cartao">
        <h3>📦 Saldo por quiosque</h3>
        <div className="grade-saldos">
          {v.itens.map((it) => (
            <div key={it.item} className={'saldo-item ' + (Object.values(it.por).some((l) => l.abaixo_minimo) ? 'tem-alerta' : '')}>
              <div className="saldo-cab"><strong>{it.item}</strong>{dados.quiosques.length > 1 && <span>Total {qtd(it.total, it.unidade)}</span>}</div>
              <div className="saldo-qs">
                {dados.quiosques.map((q) => { const l = it.por[q.id]; if (!l) return null; return (
                  <span key={q.id} className={'saldo-q ' + (l.abaixo_minimo ? 'critico' : '')} title={'mínimo ' + qtd(l.minimo, l.unidade)}>
                    <small>{nomeQ(q.id)}</small>{qtd(l.saldo, l.unidade)}
                  </span>); })}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
