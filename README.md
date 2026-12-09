# Estoque Centralizado para Redes de Quiosques — Modelo de demonstração

> **DEMONSTRAÇÃO – dados fictícios.** Rede fictícia **"Açaí Modelo"** com 3 quiosques (Centro, Praia e Shopping).
> Nenhum dado real de cliente ou de pessoa. Modelo da HNPROTEC para mostrar a potenciais clientes um sistema funcionando.

O dono vê o estoque de todos os quiosques em um só lugar, recebe alertas de mínimo e de validade e tem uma sugestão de compra calculada pelo giro.
O operador lança vendas, entradas, perdas, transferências e contagens pelo celular, inclusive **sem internet**.

![Painel do gestor no celular](docs/painel-gestor-mobile.png)

## O que tem no modelo

| Área | O que faz |
|---|---|
| **Cadastros** | Quiosques, fornecedores (com **prazo de entrega em dias**), itens (insumo ou produto) com unidade base **kg / litro / unidade**, preço de venda |
| **Ficha técnica** | Cada produto vendido baixa os insumos. Exemplo: 1 *Açaí 500 ml* baixa 1 copo, 1 colher, 0,33 kg de polpa, 0,03 kg de granola e assim por diante |
| **Movimentos** | Um **único livro-razão** (`movimentos`): entrada (com **lote e validade**), saída/perda, venda (baixa pela ficha técnica), transferência entre quiosques e ajuste/contagem. **Saldo = soma dos movimentos** (views `v_saldo` e `v_saldo_lote`). Baixa de lotes por **FEFO**: o que vence primeiro sai primeiro |
| **Usuários e permissões** | Tela **só para quem tem permissão** (o gestor): cria usuários, edita, ativa/desativa, redefine senha e define, para cada um, o nível em cada tela (**Nenhum / Ver / Editar**) e o escopo de quiosque (um quiosque ou todos). Modelos rápidos **Gestor / Supervisor / Operador** preenchem a tabela. Menu, telas e **API** seguem essas permissões (403 quando não permitido). Veja a seção abaixo |
| **Painel** | Vendas do dia e da semana, saldo por quiosque e total, itens **abaixo do mínimo**, **lotes vencendo em até 7 dias** e **sugestão de compra** |
| **Offline** | Venda rápida, entrada, saída, transferência e contagem funcionam sem internet (service worker + fila no IndexedDB). Selo **"pendente de sincronizar"**. Sincroniza sozinho quando a conexão volta, **sem duplicar** |
| **Relatórios** | Movimentos por período, quiosque e tipo, com **exportação CSV** (separador `;`, abre direto no Excel) |
| **LGPD** | Página de privacidade no app, senhas com bcrypt e nenhum dado de cliente final |
| **Backup** | `scripts/backup.sh` (Linux/Mac) e `scripts/backup.ps1` (Windows) com `pg_dump` e retenção de 30 dias |

**Sugestão de compra** = consumo médio diário (vendas + perdas dos últimos 30 dias) × prazo do fornecedor + estoque mínimo − saldo atual.

## Acessos de demonstração (fictícios)

| Perfil | E-mail | Senha |
|---|---|---|
| Gestor (todos os quiosques) | `gestor@modelo.test` | `gestor123` |
| Operador · Quiosque Centro | `operador.centro@modelo.test` | `operador123` |
| Operador · Quiosque Praia | `operador.praia@modelo.test` | `operador123` |
| Operador · Quiosque Shopping | `operador.shopping@modelo.test` | `operador123` |

Na tela de login há botões que preenchem os acessos de gestor e operador. Em **Usuários** o gestor cria os demais (usuários criados na demonstração são fictícios).

## Usuários e permissões

Menu **Usuários** (aparece só para quem tem esse acesso). O gestor decide, por usuário:

| Campo | O que controla |
|---|---|
| **Quiosque** | *Todos os quiosques* ou *só um quiosque*. Quem tem um quiosque só vê e lança nele (relatórios, painel, vendas e transferências de saída), mesmo que peça outro |
| **Tabela de permissões** | Uma linha por tela/área: Painel · Operação (venda rápida, entrada, saída/perda, transferência, contagem) · Relatórios · Cadastros · Usuários e permissões · Privacidade. Colunas **Nenhum / Ver / Editar** (Editar inclui Ver). Painel, Relatórios e Privacidade só têm *Ver* |
| **Modelos rápidos** | **Gestor** (tudo, todos os quiosques) · **Supervisor** (opera e consulta tudo, só vê Cadastros, sem Usuários, todos os quiosques) · **Operador** (opera no próprio quiosque, vê Painel e Relatórios, sem Cadastros/Usuários). Preenchem a tabela, que continua editável. O modelo exibido é só um rótulo: vale o que está na tabela |
| **Ativo** | Usuário desativado perde o acesso **na hora** (a sessão aberta também) |
| **Redefinir senha** | O gestor define (ou gera) uma nova senha de no mínimo 8 caracteres e repassa ao usuário |

**Como as regras valem**
- **Tela:** o menu mostra só as áreas com Ver ou Editar. Com **Ver**, a tela abre em *somente leitura* (botões desativados). Em Operação, cada aba (venda, entrada…) segue seu próprio nível.
- **API:** toda rota confere a permissão no servidor (**403** sem Ver para ler, sem Editar para gravar). As permissões são lidas do banco **a cada requisição**, então a mudança vale na próxima chamada, sem precisar sair e entrar de novo (o app reconsulta ao abrir, ao voltar para a aba, a cada minuto e após um 403).
- **Offline:** a fila de operações também é conferida ao sincronizar. Uma operação sem permissão (por exemplo, o gestor tirou o acesso enquanto o aparelho estava sem internet) é recusada e fica na tela de Operação como "Recusado", com o botão *Descartar*.
- **Trava de segurança:** não é possível remover o **Editar** de *Usuários e permissões* (nem desativar) do **último** usuário ativo que o tem.
- **Histórico:** aba *Histórico de alterações* mostra quem fez, quando e o quê (criação, mudança de dados e de permissões, ativar/desativar, redefinição de senha). Senhas nunca são registradas.
- Novas senhas: no mínimo 8 caracteres. E-mail é único (sem diferenciar maiúsculas).

### Tabelas para consultar no DBeaver

Conexão: host `127.0.0.1`, porta **5433** (arquivo `docker-compose.override.yml`, só para este computador), banco `estoque`, usuário `estoque`, senha `estoque_demo` (ou o `DB_PASSWORD` do seu `.env`).

| Tabela / visão | Conteúdo |
|---|---|
| `usuarios` | Login, nome, `perfil` (rótulo do modelo), `quiosque_id` (**vazio = todos os quiosques**), `ativo` |
| `permissoes_usuario` | `usuario_id`, `area`, `nivel` (0 = Nenhum, 1 = Ver, 2 = Editar). Áreas: `painel`, `op_venda`, `op_entrada`, `op_saida`, `op_transferencia`, `op_contagem`, `relatorios`, `cadastros`, `usuarios`, `privacidade` |
| **`v_permissoes_usuarios`** | Visão pronta: **uma linha por usuário e uma coluna por área** com *Nenhum / Ver / Editar*. A mais fácil de ler |
| `auditoria_permissoes` | Histórico: `em`, `autor_nome`, `alvo_email`, `acao`, `detalhes` (JSON com antes → depois) |

Dica: prefira alterar permissões pela tela do sistema, para a trava e o histórico funcionarem. Se mexer direto no banco, a mudança também vale na próxima requisição.

## Como atualizar uma cópia que já está rodando (com dados)

Os dados ficam no volume do Docker (`dbdata`) e **são mantidos**. A API cria as tabelas novas e converte os usuários existentes sozinha, na primeira subida (log: *"Migração: permissões criadas para N usuário(s)"*). Cada usuário antigo recebe o modelo do seu perfil: gestor → **Gestor**, operador → **Operador**, ou seja, **ninguém perde nem ganha acesso**.

No Windows (PowerShell, dentro da pasta do projeto):
1. **Backup antes de tudo:** `.\scripts\backup.ps1` (gera `backups\estoque-....dump`).
2. **Pare** o sistema: `docker compose down` (**sem** `-v`: o `-v` apaga os dados).
3. **Substitua os arquivos** pelo conteúdo do novo `estoque-quiosques-modelo.zip` (extraia por cima da pasta). Se você tem um arquivo `.env`, ele não vem no zip e continua valendo. O `docker-compose.override.yml` (porta 5433 do DBeaver) vem no zip.
4. **Suba de novo:** `docker compose up -d --build`.
5. Confira: `docker compose logs api` deve mostrar a migração. Abra http://localhost:8080 (se a tela antiga aparecer, atualize com Ctrl+F5) e entre com o mesmo e-mail e senha de antes. O gestor passa a ver o menu **Usuários**.

Se algo der errado: `.\scripts\restore.sh` (ou `pg_restore`) com o backup do passo 1, e volte para os arquivos da versão anterior.

## Como rodar

Precisa só do **Docker** (Docker Desktop no Windows/Mac). Não precisa instalar Node nem Postgres.

```bash
docker compose up -d --build
```

Abra **http://localhost:8080**. Na primeira subida, a API cria o banco e gera **45 dias de movimentos fictícios** (cerca de 15 s).
As datas são relativas ao dia em que você sobe, então o painel sempre parece "vivo".

- Parar: `docker compose down` (os dados continuam no volume)
- Recomeçar a demonstração do zero, com datas atualizadas: `docker compose down -v` e depois `docker compose up -d --build` (ou `./scripts/reset-demo.sh`)
- Ver logs: `docker compose logs -f api`

### Windows, passo a passo

1. Instale o **Docker Desktop** (gratuito para uso pessoal e pequenas empresas): https://www.docker.com/products/docker-desktop/ . Aceite ativar o **WSL 2** quando ele pedir e reinicie o computador.
2. Abra o Docker Desktop e espere aparecer *Engine running*.
3. Copie esta pasta para o computador (por exemplo `C:\HNPROTEC\estoque-quiosques-modelo`).
4. Abra o **PowerShell** nessa pasta (no Explorer, clique com o botão direito na pasta e escolha *Abrir no Terminal*) e rode:
   ```powershell
   docker compose up -d --build
   ```
5. Abra **http://localhost:8080** no navegador.
6. Backup: `.\scripts\backup.ps1`. Se o Windows bloquear scripts, rode uma vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

### Mostrar no celular do cliente (mesma rede Wi-Fi)

Por padrão, o sistema só abre no próprio computador. Para abrir no celular:
1. Crie um arquivo `.env` (copie de `.env.example`) com `WEB_BIND=0.0.0.0` e rode `docker compose up -d` de novo.
2. No celular, abra `http://IP-DO-COMPUTADOR:8080` (no Windows, o IP aparece com `ipconfig`).

Atenção: pelo IP e sem HTTPS, o navegador **não ativa o modo offline** (service worker exige HTTPS ou `localhost`). Para demonstrar o offline, use o computador (`localhost`), o "modo avião" do DevTools ou uma instalação com HTTPS.

### Se a rede interna do Docker não funcionar

Em alguns ambientes Linux (por exemplo, Docker rodando dentro de outro contêiner), os serviços não se enxergam. Nesses casos, use a rede do host:
```bash
docker compose -f docker-compose.yml -f docker-compose.host.yml up -d --build
```

## Como demonstrar (roteiro de 5 minutos)

1. **Gestor** (`gestor@modelo.test`): no painel consolidado, mostre as vendas do dia, os 4 itens abaixo do mínimo, os lotes vencendo (inclusive um já vencido) e a sugestão de compra agrupada por fornecedor. Use os filtros *Centro / Praia / Shopping*.
2. **Operador** (`operador.centro@modelo.test`), de preferência no celular ou com o DevTools em modo celular: em *Operação › Venda rápida*, toque nos copos e clique em *Registrar venda*.
3. **Sem internet**: no DevTools, abra *Network* e marque *Offline*. Registre outra venda e veja o selo *"1 pendente de sincronizar"*. Recarregue a página: o app abre mesmo assim. Volte para *Online* e a venda sobe sozinha.
4. **Relatórios**: filtre o dia e clique em *Exportar CSV*.
5. **Cadastros** (gestor): mostre a ficha técnica do *Açaí 500 ml* e os mínimos por quiosque.

## Arquitetura

```
Celular/PC (PWA React)  ──HTTP──▶  nginx (web)  ──/api──▶  API Node (Fastify, JWT+bcrypt)  ──▶  PostgreSQL 16
   └ service worker + IndexedDB (fila offline com UUID por operação)
```

- `api/`: Node 22 + Fastify. Login próprio (JWT de 12 h, senhas com bcrypt). Tabelas e views em `api/src/schema.sql` (criadas automaticamente). Regras de movimento em `api/src/ops.js`. Dados fictícios em `api/src/seed.js`.
- `web/`: React + Vite, PWA (`public/sw.js`, `manifest.webmanifest`), fila offline em `src/offline.js`.
- `docker-compose.yml`: db + api + web. Só a porta 8080 é publicada. Portátil para uma VM Linux (ex.: Oracle Cloud), bastando pôr um proxy com HTTPS na frente.
- **Idempotência**: cada operação recebe um UUID gerado no aparelho (`movimentos.op_id`, único com `seq`). Se o mesmo envio chegar duas vezes (rede caiu antes da resposta), o servidor responde "duplicada" e não grava de novo.
- **Hora**: `ocorrido_em` é a hora do aparelho (quando a venda aconteceu, mesmo offline). `registrado_em` é quando chegou ao servidor. Fuso: America/Fortaleza.

### API principal

| Método | Rota | Quem |
|---|---|---|
| POST | `/api/login` | todos |
| GET | `/api/catalogo` | logado (o app guarda para usar offline) |
| POST | `/api/sync` | logado: `{ ops: [...] }`, responde `aceitas / duplicadas / rejeitadas`. Cada operação exige **Editar** na área correspondente (venda, entrada, saída, transferência ou contagem) |
| GET | `/api/me` | logado (devolve as permissões atuais) |
| GET | `/api/painel?quiosque_id=&dias=` | Painel: Ver (usuário com quiosque fixo fica limitado a ele) |
| GET | `/api/relatorios/movimentos?de=&ate=&quiosque_id=&tipo=&formato=csv` | Relatórios: Ver |
| GET | `/api/quiosques`, `/api/fornecedores`, `/api/itens` | Cadastros: Ver |
| POST/PUT | mesmas rotas, `/api/ficha/:produto_id`, `/api/minimos` | Cadastros: Editar |
| GET | `/api/usuarios`, `/api/usuarios/modelo`, `/api/auditoria/permissoes` | Usuários e permissões: Ver |
| POST/PUT | `/api/usuarios`, `/api/usuarios/:id`, `/api/usuarios/:id/senha` | Usuários e permissões: Editar |

## Verificação automática

`e2e/verificar.mjs` usa o Chrome sem tela (playwright-core). Ele testa os logins, as permissões (usuário só com Ver em Relatórios, Ver x Editar, 403 na API, mudança valendo sem novo login, trava do último editor, auditoria), a fórmula da sugestão, a venda offline com sincronização sem duplicar e o reenvio idempotente, e gera os screenshots em `docs/`.
```bash
cd e2e && npm install && BASE_URL=http://localhost:8080 CHROME=/usr/bin/google-chrome node verificar.mjs
```
(O teste registra vendas de demonstração e cria o usuário fictício `teste.relatorios@modelo.test`, depois desativado. Para voltar ao estado limpo: `./scripts/reset-demo.sh`.)

## Backup e restauração

```bash
./scripts/backup.sh                                   # gera backups/estoque-AAAA-MM-DD_HHMM.dump (retém 30 dias)
./scripts/restore.sh backups/estoque-....dump         # restaura (pede confirmação)
```
Em produção: agendar o backup diário no cron e copiar o arquivo criptografado para fora da VM.

## Antes de usar com um cliente real (fora do escopo do modelo)

- Trocar `DB_PASSWORD` e `JWT_SECRET` no `.env` e subir com `SEED_DEMO=0` (banco limpo, só o gestor). Trocar a senha do gestor com `SENHA_GESTOR` na primeira subida.
- Publicar só com **HTTPS** (proxy reverso com Let's Encrypt) e backup fora da VM.
- Cadastrar os insumos, as fichas técnicas e os mínimos reais e fazer a contagem inicial.
- Ainda não tem: integração com PDV ou maquininha, troca de senha pelo próprio usuário, "esqueci a senha" por e-mail, multi-empresa. (`/api/catalogo` é dado de referência — quiosques, itens, fichas — servido a qualquer usuário logado para o modo offline.)
