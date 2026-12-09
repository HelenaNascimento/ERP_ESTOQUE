import React, { useState } from 'react';
import { api, salvarSessao } from '../api.js';

export default function Login({ onEntrar }) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  async function entrar(e) {
    e.preventDefault(); setErro(''); setCarregando(true);
    try { const r = await api('/login', { method: 'POST', body: { email, senha } }); salvarSessao(r.token, r.usuario); location.hash = ''; onEntrar(r.usuario); }
    catch (er) { setErro(er.message); } finally { setCarregando(false); }
  }
  const preencher = (e, s) => { setEmail(e); setSenha(s); };
  return (
    <div className="login">
      <div className="demo-tag">DEMONSTRAÇÃO – dados fictícios</div>
      <form className="cartao login-cartao" onSubmit={entrar}>
        <div className="login-marca"><span className="logo" aria-hidden>🍧</span><div><h1>Açaí Modelo</h1><p>Estoque centralizado dos quiosques</p></div></div>
        <label>E-mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Senha<input type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required /></label>
        {erro && <p className="aviso erro">{erro}</p>}
        <button className="btn primario grande" disabled={carregando}>{carregando ? 'Entrando…' : 'Entrar'}</button>
        <div className="acessos-demo">
          <p>Acessos de demonstração (fictícios):</p>
          <button type="button" className="btn" onClick={() => preencher('gestor@modelo.test', 'gestor123')}>Gestor</button>
          <button type="button" className="btn" onClick={() => preencher('operador.centro@modelo.test', 'operador123')}>Operador · Centro</button>
        </div>
      </form>
    </div>
  );
}
