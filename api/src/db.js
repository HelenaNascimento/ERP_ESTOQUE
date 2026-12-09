import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { AREAS, PRESETS, gravarPermissoes } from './permissoes.js';

pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v))); // numeric
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));   // bigint

export const TZ = process.env.APP_TZ || 'America/Fortaleza';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://estoque:estoque_demo@localhost:5432/estoque',
  max: 10,
});

export async function esperarBanco(tentativas = 30) {
  for (let i = 1; i <= tentativas; i++) {
    try { await pool.query('select 1'); return; }
    catch (e) {
      console.log(`Aguardando o banco (${i}/${tentativas})...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Banco de dados indisponível');
}

export async function migrar() {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);

  // Visão amigável para DBeaver: uma linha por usuário, uma coluna por área (Nenhum / Ver / Editar).
  const cols = AREAS.map((a) => `COALESCE(MAX(CASE WHEN p.area='${a.chave}' THEN CASE p.nivel WHEN 2 THEN 'Editar' WHEN 1 THEN 'Ver' ELSE 'Nenhum' END END), 'Nenhum') AS ${a.chave}`).join(',\n  ');
  await pool.query('DROP VIEW IF EXISTS v_permissoes_usuarios');
  await pool.query(`CREATE VIEW v_permissoes_usuarios AS
SELECT u.id, u.nome, u.email, u.ativo, u.perfil, COALESCE(q.nome, 'Todos os quiosques') AS quiosque,
  ${cols}
FROM usuarios u LEFT JOIN quiosques q ON q.id = u.quiosque_id
LEFT JOIN permissoes_usuario p ON p.usuario_id = u.id
GROUP BY u.id, u.nome, u.email, u.ativo, u.perfil, q.nome ORDER BY u.id`);

  // Migração de dados: usuários que ainda não têm permissões recebem o modelo do perfil antigo.
  const { rows } = await pool.query(`SELECT u.id, u.perfil, u.quiosque_id FROM usuarios u
    WHERE NOT EXISTS (SELECT 1 FROM permissoes_usuario p WHERE p.usuario_id = u.id)`);
  for (const u of rows) {
    const modelo = PRESETS[u.perfil] || PRESETS.operador;
    await gravarPermissoes(pool, u.id, modelo.permissoes);
    if (u.perfil === 'gestor') await pool.query('UPDATE usuarios SET quiosque_id = NULL WHERE id=$1', [u.id]);
    await pool.query(
      `INSERT INTO auditoria_permissoes (autor_nome, alvo_id, alvo_email, acao, detalhes)
       SELECT 'Sistema (migração)', id, email, 'alterar_permissoes', $2::jsonb FROM usuarios WHERE id=$1`,
      [u.id, JSON.stringify({ origem: 'migração do perfil antigo', modelo: u.perfil })]);
  }
  if (rows.length) console.log(`Migração: permissões criadas para ${rows.length} usuário(s) existente(s).`);
}
