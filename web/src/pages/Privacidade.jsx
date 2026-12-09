import React from 'react';

export default function Privacidade() {
  return (
    <div className="cartao texto">
      <h2>Privacidade e LGPD</h2>
      <p><strong>Este ambiente é uma demonstração.</strong> Todos os nomes, quiosques, fornecedores, usuários e movimentos são fictícios.</p>
      <h3>Quais dados pessoais o sistema trata</h3>
      <ul>
        <li><strong>Usuários do sistema</strong> (gestores e operadores): nome, e-mail de acesso e senha guardada apenas como hash (bcrypt). Nenhuma senha fica legível no banco.</li>
        <li><strong>Registro de autoria</strong>: cada movimento guarda quem lançou e quando, para controle de estoque e auditoria.</li>
        <li><strong>Clientes finais</strong>: o sistema não coleta dados de clientes de quiosque (nome, CPF, telefone). As vendas registram só produto e quantidade.</li>
      </ul>
      <h3>Base legal e finalidade</h3>
      <p>Execução de contrato e legítimo interesse da empresa no controle do próprio estoque (LGPD, art. 7º, V e IX). Os dados não são usados para outra finalidade nem compartilhados com terceiros.</p>
      <h3>Segurança</h3>
      <ul>
        <li>Acesso por login com perfis: o operador vê só o próprio quiosque, e o gestor vê a rede inteira. A regra é aplicada no servidor.</li>
        <li>Em produção, o acesso é só por HTTPS, com backup diário criptografado e retenção de 30 dias.</li>
        <li>Os dados pendentes de sincronização ficam no aparelho até subir para o servidor. Ao sair do sistema, a sessão é encerrada.</li>
      </ul>
      <h3>Direitos do titular</h3>
      <p>Usuários podem pedir acesso, correção ou exclusão dos seus dados ao controlador (a rede de quiosques). Os movimentos de estoque são preservados por obrigação contábil, e a autoria pode ser anonimizada quando um usuário é desligado.</p>
      <p className="sutil">Encarregado (DPO) e canal de contato: a definir pelo cliente na implantação.</p>
    </div>
  );
}
