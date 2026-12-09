import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { nivel } from '../permissoes.js';
import { horaBR } from '../format.js';

const NIVEL = ['Nenhum', 'Ver', 'Editar'];
const MODELO_ROTULO = { gestor: 'Gestor', supervisor: 'Supervisor', operador: 'Operador', personalizado: 'Personalizado' };
const ACAO = {
  criar_usuario: 'Criou o usuário', editar_usuario: 'Alterou dados', alterar_permissoes: 'Alterou permissões',
  ativar: 'Ativou o usuário', desativar: 'Desativou o usuário', redefinir_senha: 'Redefiniu a senha',
};
const novaSenha = () => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; const b = crypto.getRandomValues(new Uint8Array(10)); return [...b].map((x) => c[x % c.length]).join(''); };

export default function Usuarios({ usuario, catalogo, onMudouProprio }) {
  const editar = nivel(usuario, 'usuarios') >= 2;
  const [aba, setAba] = useState('usuarios');
  const [lista, setLista] = useState(null);
  const [modelo, setModelo] = useState(null);
  const [historico, setHistorico] = useState([]);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null); // { texto, erro }

  const carregar = async () => {
    try {
      const [l, m] = await Promise.all([api('/usuarios'), api('/usuarios/modelo')]);
      setLista(l); setModelo(m);
    } catch (e) { setMsg({ texto: e.message, erro: true }); }
  };
  const carregarHistorico = () => api('/auditoria/permissoes').then(setHistorico).catch(() => {});
  useEffect(() => { carregar(); }, []);
  useEffect(() => { if (aba === 'historico') carregarHistorico(); }, [aba]);

  const quiosques = (catalogo?.quiosques || []).filter((q) => q.ativo);
  const nomeQ = (id) => (id == null ? 'Todos os quiosques' : catalogo?.quiosques?.find((q) => q.id === id)?.nome || 'Quiosque ' + id);

  function novo() {
    const p = modelo.presets.find((x) => x.chave === 'operador');
    setMsg(null);
    setForm({ id: null, nome: '', email: '', senha: novaSenha(), ativo: true, quiosque_id: quiosques[0]?.id ?? '', permissoes: { ...p.permissoes } });
  }
  function editarUsuario(u) {
    setMsg(null);
    setForm({ id: u.id, nome: u.nome, email: u.email, senha: '', ativo: u.ativo, quiosque_id: u.quiosque_id ?? 'todos', permissoes: { ...u.permissoes }, novaSenha: '' });
    setTimeout(() => document.getElementById('form-usuario')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }
  function aplicarModelo(p) {
    setForm((f) => ({ ...f, permissoes: { ...p.permissoes },
      quiosque_id: p.todos_quiosques ? 'todos' : (f.quiosque_id === 'todos' ? (quiosques[0]?.id ?? '') : f.quiosque_id) }));
  }
  const corpo = (f, ativo = f.ativo) => ({ nome: f.nome, email: f.email, ativo, quiosque_id: f.quiosque_id === 'todos' || f.quiosque_id == null ? null : Number(f.quiosque_id), permissoes: f.permissoes });

  async function salvar(e) {
    e.preventDefault(); setMsg(null);
    try {
      if (form.id) await api('/usuarios/' + form.id, { method: 'PUT', body: corpo(form) });
      else await api('/usuarios', { method: 'POST', body: { ...corpo(form), senha: form.senha } });
      setMsg({ texto: form.id ? 'Usuário atualizado.' : `Usuário criado. Senha inicial: ${form.senha} (anote e entregue ao usuário).` });
      const eraEu = form.id === usuario.id;
      setForm(null); await carregar(); if (eraEu) onMudouProprio?.();
    } catch (er) { setMsg({ texto: er.message, erro: true }); }
  }
  async function alternarAtivo(u) {
    if (!confirm(u.ativo ? `Desativar ${u.nome}? Ele perde o acesso imediatamente.` : `Reativar ${u.nome}?`)) return;
    try { await api('/usuarios/' + u.id, { method: 'PUT', body: corpo(u, !u.ativo) }); setMsg({ texto: u.ativo ? 'Usuário desativado.' : 'Usuário reativado.' }); await carregar(); }
    catch (er) { setMsg({ texto: er.message, erro: true }); }
  }
  async function redefinirSenha() {
    try {
      await api(`/usuarios/${form.id}/senha`, { method: 'POST', body: { senha: form.novaSenha } });
      setMsg({ texto: `Senha redefinida. Nova senha: ${form.novaSenha} (anote e entregue ao usuário).` }); setForm({ ...form, novaSenha: '' });
    } catch (er) { setMsg({ texto: er.message, erro: true }); }
  }
  const mudar = (area, max, novoNivel) => setForm((f) => ({ ...f, permissoes: { ...f.permissoes, [area]: Math.min(novoNivel, max) } }));
  const p0 = (x, k) => x.permissoes[k] || 0;
  const rotuloModelo = useMemo(() => {
    if (!form || !modelo) return '';
    const p = modelo.presets.find((x) => modelo.areas.every((a) => (form.permissoes[a.chave] || 0) === p0(x, a.chave)));
    return p ? p.rotulo : 'Personalizado';
  }, [form, modelo]);

  if (!lista || !modelo) return msg ? <p className="aviso erro">{msg.texto}</p> : <p className="carregando">Carregando…</p>;

  return (
    <div className="usuarios">
      <div className="titulo-linha">
        <h2>Usuários e permissões</h2>
        {editar && !form && <button className="btn primario" onClick={novo}>+ Novo usuário</button>}
      </div>
      {!editar && <p className="aviso" data-testid="aviso-leitura">Somente leitura: você pode consultar usuários e permissões, mas não alterá-los.</p>}
      {msg && <p className={'aviso ' + (msg.erro ? 'erro' : '')} role="status">{msg.texto}</p>}
      <div className="abas">
        <button className={aba === 'usuarios' ? 'aba ativa' : 'aba'} onClick={() => setAba('usuarios')}>Usuários</button>
        <button className={aba === 'historico' ? 'aba ativa' : 'aba'} onClick={() => setAba('historico')}>Histórico de alterações</button>
      </div>

      {aba === 'usuarios' && <>
        {form && (
          <form id="form-usuario" className="cartao form" onSubmit={salvar}>
            <h3>{form.id ? 'Editar usuário' : 'Novo usuário'}</h3>
            {form.id === usuario.id && <p className="aviso">Você está editando o seu próprio acesso.</p>}
            <div className="duas">
              <label>Nome<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required minLength={2} /></label>
              <label>E-mail (login)<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            </div>
            <div className="duas">
              <label>Quiosque
                <select value={form.quiosque_id} onChange={(e) => setForm({ ...form, quiosque_id: e.target.value })} aria-label="Quiosque do usuário">
                  <option value="todos">Todos os quiosques</option>
                  {quiosques.map((q) => <option key={q.id} value={q.id}>{q.nome} (só este)</option>)}
                </select>
              </label>
              {!form.id ? (
                <label>Senha inicial <small>(mín. 8)</small>
                  <span className="campo-un cheio"><input value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} required minLength={8} />
                    <button type="button" className="btn" onClick={() => setForm({ ...form, senha: novaSenha() })}>Gerar</button></span>
                </label>
              ) : (
                <label className="check"><input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /> Usuário ativo</label>
              )}
            </div>

            <div>
              <h4>Modelos rápidos <small>· preenchem a tabela abaixo, que continua editável</small></h4>
              <div className="chips">
                {modelo.presets.map((p) => <button type="button" key={p.chave} className="chip" title={p.descricao} onClick={() => aplicarModelo(p)}>{p.rotulo}</button>)}
              </div>
              <p className="sutil">Modelo atual: <strong>{rotuloModelo}</strong></p>
            </div>

            <div className="tabela-wrap">
              <table className="tabela matriz" aria-label="Permissões por área">
                <thead><tr><th>Tela / área</th><th className="c">Nenhum</th><th className="c">Ver</th><th className="c">Editar</th></tr></thead>
                <tbody>
                  {modelo.areas.map((a) => {
                    const n = form.permissoes[a.chave] || 0;
                    return (
                      <tr key={a.chave}>
                        <td>{a.rotulo}</td>
                        <td className="c"><input type="checkbox" aria-label={a.rotulo + ' · Nenhum'} checked={n === 0} onChange={() => mudar(a.chave, a.max, 0)} /></td>
                        <td className="c"><input type="checkbox" aria-label={a.rotulo + ' · Ver'} checked={n >= 1} onChange={() => mudar(a.chave, a.max, n >= 1 ? 0 : 1)} /></td>
                        <td className="c">{a.max >= 2
                          ? <input type="checkbox" aria-label={a.rotulo + ' · Editar'} checked={n >= 2} onChange={() => mudar(a.chave, a.max, n >= 2 ? 1 : 2)} />
                          : <span className="sutil" title="Esta área só tem consulta">—</span>}</td>
                      </tr>);
                  })}
                </tbody>
              </table>
            </div>
            <p className="sutil">Editar inclui Ver. Em Operação, <em>Ver</em> mostra a tela sem permitir lançar. O quiosque escolhido acima limita tudo o que o usuário enxerga e lança.</p>

            {form.id && (
              <div className="cartao-interno">
                <h4>Redefinir senha</h4>
                <div className="campo-un cheio">
                  <input placeholder="nova senha (mín. 8)" value={form.novaSenha} onChange={(e) => setForm({ ...form, novaSenha: e.target.value })} />
                  <button type="button" className="btn" onClick={() => setForm({ ...form, novaSenha: novaSenha() })}>Gerar</button>
                  <button type="button" className="btn" disabled={form.novaSenha.length < 8} onClick={redefinirSenha}>Redefinir</button>
                </div>
              </div>
            )}
            <div className="acoes"><button className="btn primario grande">Salvar</button><button type="button" className="btn grande" onClick={() => setForm(null)}>Cancelar</button></div>
          </form>
        )}

        <ul className="lista-usuarios">
          {lista.map((u) => {
            const ver = modelo.areas.filter((a) => u.permissoes[a.chave] >= 1).length;
            return (
              <li key={u.id} className={'cartao usuario' + (u.ativo ? '' : ' inativo')}>
                <div className="usuario-info">
                  <strong>{u.nome}</strong>
                  <small>{u.email}</small>
                  <div className="etiquetas">
                    <span className="etiqueta atencao">{MODELO_ROTULO[u.perfil] || u.perfil}</span>
                    <span className="etiqueta neutra">{nomeQ(u.quiosque_id)}</span>
                    <span className="etiqueta neutra">{ver} de {modelo.areas.length} áreas</span>
                    {!u.ativo && <span className="etiqueta critico">Inativo</span>}
                  </div>
                </div>
                {editar && (
                  <div className="usuario-acoes">
                    <button className="btn" onClick={() => editarUsuario(u)}>Editar</button>
                    <button className="btn" onClick={() => alternarAtivo(u)}>{u.ativo ? 'Desativar' : 'Reativar'}</button>
                  </div>
                )}
              </li>);
          })}
        </ul>
      </>}

      {aba === 'historico' && (
        <div className="cartao tabela-wrap">
          {historico.length === 0 ? <p className="sutil">Nenhuma alteração registrada.</p> : (
            <table className="tabela">
              <thead><tr><th>Quando</th><th>Quem alterou</th><th>Usuário afetado</th><th>O quê</th></tr></thead>
              <tbody>{historico.map((h) => (
                <tr key={h.id}><td>{horaBR(h.em)}</td><td>{h.autor_nome}</td><td>{h.alvo_email}</td>
                  <td className="quebra"><strong>{ACAO[h.acao] || h.acao}</strong>{detalhe(h, modelo)}</td></tr>))}</tbody>
            </table>)}
        </div>
      )}
    </div>
  );
}

function detalhe(h, modelo) {
  const d = h.detalhes; if (!d) return null;
  const rot = (k) => modelo.areas.find((a) => a.chave === k)?.rotulo || k;
  if (h.acao === 'alterar_permissoes' && d.alteracoes)
    return <small className="det">{Object.entries(d.alteracoes).map(([k, [a, b]]) => `${rot(k)}: ${NIVEL[a]} → ${NIVEL[b]}`).join(' · ')}</small>;
  if (h.acao === 'alterar_permissoes' && d.origem) return <small className="det">{d.origem} ({d.modelo})</small>;
  if (h.acao === 'criar_usuario') return <small className="det">{MODELO_ROTULO[d.modelo] || d.modelo} · {d.nome}</small>;
  if (h.acao === 'editar_usuario') return <small className="det">{Object.entries(d).map(([k, [a, b]]) => `${k}: ${a ?? 'todos'} → ${b ?? 'todos'}`).join(' · ')}</small>;
  return null;
}
