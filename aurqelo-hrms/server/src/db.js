import fs from 'node:fs';
import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(1082, v => v);            // DATE stays "YYYY-MM-DD"
pg.types.setTypeParser(1700, v => Number(v));    // NUMERIC
pg.types.setTypeParser(20, v => Number(v));      // COUNT

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

// Table and column names passed to these helpers always come from code, never from user input.
export function helpers(client) {
  const q = async (sql, params = []) => (await client.query(sql, params)).rows;
  const one = async (sql, params) => (await q(sql, params))[0];
  const insert = (table, data) => {
    const keys = Object.keys(data).filter(k => data[k] !== undefined);
    return one(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1))}) RETURNING *`, keys.map(k => data[k]));
  };
  const update = (table, id, orgId, data) => {
    const keys = Object.keys(data).filter(k => data[k] !== undefined);
    if (!keys.length) return one(`SELECT * FROM ${table} WHERE id=$1 AND org_id=$2`, [id, orgId]);
    return one(`UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 3}`)} WHERE id=$1 AND org_id=$2 RETURNING *`, [id, orgId, ...keys.map(k => data[k])]);
  };
  return { q, one, insert, update };
}
export const { q, one, insert, update } = helpers(pool);

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(helpers(client));
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function migrate() {
  await pool.query(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
}
