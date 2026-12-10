import { Router } from 'express';
import { z } from 'zod';
import { q, insert, update } from './db.js';
import { parse, own, audit, fail, roles } from './lib.js';

// Simple master data: everyone in the company may read, listed roles may change.
export function crud({ table, fields, order = 'name', write = ['ADMIN', 'HR'], refs = {}, after }) {
  const r = Router();
  const check = async (req, data) => {
    for (const [key, target] of Object.entries(refs)) if (data[key]) await own(target, data[key], req.user.org_id, key.replace('_id', ''));
    return data;
  };
  r.get('/', async (req, res) => res.json(await q(`SELECT * FROM ${table} WHERE org_id=$1 ORDER BY ${order}`, [req.user.org_id])));
  r.post('/', roles(...write), async (req, res) => {
    const data = await check(req, parse(fields, req.body));
    const row = await insert(table, { ...data, org_id: req.user.org_id });
    await audit(req, 'CREATE', table, row.id);
    if (after) await after(req, row);
    res.status(201).json(row);
  });
  r.put('/:id', roles(...write), async (req, res) => {
    const id = Number(req.params.id) || fail(404, 'Not found');
    await own(table, id, req.user.org_id);
    const data = await check(req, parse(fields, req.body));
    // A cleared optional field is saved as empty, not silently kept.
    for (const key of Object.keys(fields)) if (data[key] === undefined && key in req.body && fields[key].isOptional?.()) data[key] = null;
    const row = await update(table, id, req.user.org_id, data);
    await audit(req, 'UPDATE', table, id);
    res.json(row);
  });
  r.delete('/:id', roles(...write), async (req, res) => {
    const id = Number(req.params.id) || fail(404, 'Not found');
    await own(table, id, req.user.org_id);
    await q(`DELETE FROM ${table} WHERE id=$1 AND org_id=$2`, [id, req.user.org_id]);
    await audit(req, 'DELETE', table, id);
    res.json({ ok: true });
  });
  return r;
}
export { z };
