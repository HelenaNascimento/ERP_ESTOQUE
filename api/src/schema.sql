-- Esquema do Sistema de Estoque Centralizado (modelo de demonstração)
-- Executado a cada inicialização da API (idempotente).
CREATE TABLE IF NOT EXISTS quiosques (
  id        serial PRIMARY KEY,
  nome      text NOT NULL UNIQUE,
  endereco  text,
  ativo     boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS fornecedores (
  id          serial PRIMARY KEY,
  nome        text NOT NULL UNIQUE,
  contato     text,
  prazo_dias  int  NOT NULL DEFAULT 3 CHECK (prazo_dias >= 0)   -- lead time
);

CREATE TABLE IF NOT EXISTS itens (
  id             serial PRIMARY KEY,
  nome           text NOT NULL UNIQUE,
  tipo           text NOT NULL CHECK (tipo IN ('insumo','produto')),
  unidade        text NOT NULL CHECK (unidade IN ('kg','litro','unidade')),  -- unidade base
  fornecedor_id  int REFERENCES fornecedores(id),
  preco_venda    numeric(10,2),
  ativo          boolean NOT NULL DEFAULT true
);

-- Ficha técnica: 1 unidade do produto vendido baixa N (unidade base) de cada insumo
CREATE TABLE IF NOT EXISTS ficha_tecnica (
  produto_id  int NOT NULL REFERENCES itens(id) ON DELETE CASCADE,
  insumo_id   int NOT NULL REFERENCES itens(id),
  quantidade  numeric(12,4) NOT NULL CHECK (quantidade > 0),
  PRIMARY KEY (produto_id, insumo_id)
);

CREATE TABLE IF NOT EXISTS estoque_minimo (
  quiosque_id int NOT NULL REFERENCES quiosques(id) ON DELETE CASCADE,
  item_id     int NOT NULL REFERENCES itens(id) ON DELETE CASCADE,
  minimo      numeric(12,3) NOT NULL CHECK (minimo >= 0),
  PRIMARY KEY (quiosque_id, item_id)
);

CREATE TABLE IF NOT EXISTS lotes (
  id        serial PRIMARY KEY,
  item_id   int NOT NULL REFERENCES itens(id),
  codigo    text NOT NULL,
  validade  date,
  UNIQUE (item_id, codigo)
);

CREATE TABLE IF NOT EXISTS usuarios (
  id           serial PRIMARY KEY,
  nome         text NOT NULL,
  email        text NOT NULL UNIQUE,
  senha_hash   text NOT NULL,
  perfil       text NOT NULL DEFAULT 'personalizado',   -- rótulo do modelo aplicado (informativo)
  quiosque_id  int REFERENCES quiosques(id),            -- NULL = acesso a todos os quiosques
  ativo        boolean NOT NULL DEFAULT true
);
-- Migração (bancos criados pela versão anterior): "perfil" passa a ser só um rótulo e
-- quiosque_id nulo significa "todos os quiosques". As permissões ficam em permissoes_usuario.
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_perfil_check;
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_perfil_check CHECK (perfil IN ('gestor','supervisor','operador','personalizado'));
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS criado_em timestamptz NOT NULL DEFAULT now();
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS atualizado_em timestamptz NOT NULL DEFAULT now();

-- Permissões por usuário e área. nivel: 0 = Nenhum, 1 = Ver, 2 = Editar (implica Ver).
CREATE TABLE IF NOT EXISTS permissoes_usuario (
  usuario_id  int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  area        text NOT NULL,
  nivel       smallint NOT NULL CHECK (nivel BETWEEN 0 AND 2),
  PRIMARY KEY (usuario_id, area)
);

-- Histórico de alterações de usuários e permissões (quem, quando, o quê).
CREATE TABLE IF NOT EXISTS auditoria_permissoes (
  id           bigserial PRIMARY KEY,
  em           timestamptz NOT NULL DEFAULT now(),
  autor_id     int,
  autor_nome   text NOT NULL,
  alvo_id      int,
  alvo_email   text,
  acao         text NOT NULL,   -- criar_usuario | editar_usuario | alterar_permissoes | ativar | desativar | redefinir_senha
  detalhes     jsonb
);
CREATE INDEX IF NOT EXISTS auditoria_permissoes_em_idx ON auditoria_permissoes (em DESC);

-- LIVRO-RAZÃO ÚNICO de movimentos. Saldo = soma dos movimentos.
-- op_id é o UUID gerado no aparelho (cliente) => sincronização idempotente.
-- Uma operação (ex.: venda de 3 copos) pode gerar várias linhas (seq), uma por insumo/lote.
CREATE TABLE IF NOT EXISTS movimentos (
  id                      bigserial PRIMARY KEY,
  op_id                   uuid NOT NULL,
  seq                     smallint NOT NULL DEFAULT 0,
  tipo                    text NOT NULL CHECK (tipo IN ('entrada','saida','venda','transferencia','ajuste')),
  quiosque_id             int NOT NULL REFERENCES quiosques(id),
  item_id                 int NOT NULL REFERENCES itens(id),
  lote_id                 int REFERENCES lotes(id),
  quantidade              numeric(14,4) NOT NULL,          -- (+) entra / (-) sai, na unidade base
  produto_id              int REFERENCES itens(id),        -- venda: produto que originou a baixa
  produto_qtd             numeric(10,2),
  quiosque_contraparte_id int REFERENCES quiosques(id),    -- transferência: origem/destino
  motivo                  text,
  usuario_id              int REFERENCES usuarios(id),
  ocorrido_em             timestamptz NOT NULL,            -- quando aconteceu (relógio do aparelho)
  registrado_em           timestamptz NOT NULL DEFAULT now(), -- quando chegou ao servidor
  UNIQUE (op_id, seq)
);
CREATE INDEX IF NOT EXISTS movimentos_qi_idx   ON movimentos (quiosque_id, item_id, ocorrido_em);
CREATE INDEX IF NOT EXISTS movimentos_data_idx ON movimentos (ocorrido_em);
CREATE INDEX IF NOT EXISTS movimentos_lote_idx ON movimentos (lote_id) WHERE lote_id IS NOT NULL;

CREATE OR REPLACE VIEW v_saldo AS
  SELECT quiosque_id, item_id, SUM(quantidade) AS saldo
  FROM movimentos GROUP BY quiosque_id, item_id;

CREATE OR REPLACE VIEW v_saldo_lote AS
  SELECT quiosque_id, item_id, lote_id, SUM(quantidade) AS saldo
  FROM movimentos WHERE lote_id IS NOT NULL
  GROUP BY quiosque_id, item_id, lote_id;
