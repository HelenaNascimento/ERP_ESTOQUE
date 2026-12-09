import React, { useEffect, useState } from 'react';
import { api, getUsuario, salvarUsuario, limparSessao, carregarCatalogo, catalogoLocal } from './api.js';
import { assinar, sincronizar } from './offline.js';
import { nivel, rotasPermitidas, todosQuiosques } from './permissoes.js';
import Login from './pages/Login.jsx';
import Painel from './pages/Painel.jsx';
import Operacao from './pages/Operacao.jsx';
import Relatorios from './pages/Relatorios.jsx';
import Cadastros from './pages/Cadastros.jsx';
import Usuarios from './pages/Usuarios.jsx';
import Privacidade from './pages/Privacidade.jsx';

const rotaAtual = () => location.hash.replace(/^#\/?/, '') || '';

export function useFila() {
  const [e, setE] = useState({ pendentes: 0, erros: 0, online: navigator.onLine });
  useEffect(() => assinar(setE), []);
  return e;
}

export default function App() {
  const [usuario, setUsuario] = useState(getUsuario());
  const [rota, setRota] = useState(rotaAtual());
  const [catalogo, setCatalogo] = useState(catalogoLocal());
  const fila = useFila();

  // Permissões vêm do servidor: reconsulta ao abrir, ao voltar para a aba, a cada minuto e após um 403.
  const atualizarUsuario = () => api('/me').then((u) => { salvarUsuario(u); setUsuario(u); }).catch(() => {});

  useEffect(() => {
    const h = () => setRota(rotaAtual());
    const sair = () => setUsuario(null);
    const foco = () => { if (document.visibilityState === 'visible') atualizarUsuario(); };
    window.addEventListener('hashchange', h); window.addEventListener('em-sair', sair);
    window.addEventListener('em-permissao', atualizarUsuario); document.addEventListener('visibilitychange', foco);
    return () => {
      window.removeEventListener('hashchange', h); window.removeEventListener('em-sair', sair);
      window.removeEventListener('em-permissao', atualizarUsuario); document.removeEventListener('visibilitychange', foco);
    };
  }, []);
  useEffect(() => {
    if (!usuario) return;
    atualizarUsuario();
    carregarCatalogo().then(setCatalogo).catch(() => {});
    sincronizar();
    const t = setInterval(atualizarUsuario, 60000);
    return () => clearInterval(t);
  }, [!!usuario]);

  if (!usuario) return <Login onEntrar={setUsuario} />;
  if (!usuario.permissoes) return <p className="carregando" style={{ padding: '1rem' }}>Carregando permissões…</p>; // sessão da versão antiga

  const menu = rotasPermitidas(usuario);
  // tela inicial: Painel para quem vê todos os quiosques; Operação para quem trabalha em um quiosque
  const chaves = menu.map(([k]) => k);
  const inicial = (todosQuiosques(usuario) ? ['painel', 'operacao'] : ['operacao', 'painel']).find((k) => chaves.includes(k)) || chaves[0];
  const r = chaves.includes(rota) ? rota : inicial;
  const recarregarCatalogo = () => carregarCatalogo().then(setCatalogo);
  const escopoTxt = todosQuiosques(usuario) ? 'Todos os quiosques' : usuario.quiosque_nome;

  return (
    <div className="app">
      <div className="demo-tag" role="note">DEMONSTRAÇÃO – dados fictícios</div>
      <header className="topo">
        <div className="marca">
          <span className="logo" aria-hidden>🍧</span>
          <div>
            <strong>Açaí Modelo</strong>
            <small>{usuario.nome} · {escopoTxt}</small>
          </div>
        </div>
        <div className="status">
          <span className={'pill ' + (fila.online ? 'ok' : 'off')} data-testid="status-rede">{fila.online ? 'Online' : 'Sem internet'}</span>
          {fila.pendentes > 0 && <span className="pill pend" data-testid="badge-pendente">{fila.pendentes} pendente{fila.pendentes > 1 ? 's' : ''} de sincronizar</span>}
          {fila.erros > 0 && <a href="#operacao" className="pill erro">{fila.erros} com erro</a>}
          <button className="btn-link" onClick={() => { limparSessao(); setUsuario(null); }}>Sair</button>
        </div>
      </header>
      <nav className="menu" aria-label="Menu principal">
        {menu.map(([k, t]) => <a key={k} href={'#' + k} className={r === k ? 'ativo' : ''}>{t}</a>)}
      </nav>
      <main className="conteudo">
        {!r && <p className="aviso">Seu usuário ainda não tem acesso a nenhuma tela. Fale com o gestor.</p>}
        {r === 'painel' && <Painel usuario={usuario} catalogo={catalogo} />}
        {r === 'operacao' && <Operacao usuario={usuario} catalogo={catalogo} />}
        {r === 'relatorios' && <Relatorios usuario={usuario} catalogo={catalogo} />}
        {r === 'cadastros' && <Cadastros catalogo={catalogo} editar={nivel(usuario, 'cadastros') >= 2} onAlterou={recarregarCatalogo} />}
        {r === 'usuarios' && <Usuarios usuario={usuario} catalogo={catalogo} onMudouProprio={atualizarUsuario} />}
        {r === 'privacidade' && <Privacidade />}
      </main>
      <footer className="rodape">Modelo HNPROTEC · Sistema de estoque centralizado para redes de quiosques{nivel(usuario, 'privacidade') >= 1 && <> · <a href="#privacidade">LGPD</a></>}</footer>
    </div>
  );
}
