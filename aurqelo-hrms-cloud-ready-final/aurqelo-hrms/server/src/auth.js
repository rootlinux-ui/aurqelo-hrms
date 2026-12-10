import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from './config.js';
import { one, q } from './db.js';
import { parse, f, fail, nameSql, audit } from './lib.js';
import { createCompany } from './setup.js';

const sign = u => jwt.sign({ sub: u.id, v: u.token_version }, config.jwtSecret, { expiresIn: '8h' });
const strong = z.string().min(10, 'must be at least 10 characters').max(72)
  .regex(/[A-Za-z]/, 'must include a letter').regex(/\d/, 'must include a number');

export async function authenticate(req, res, next) {
  let payload;
  try { payload = jwt.verify((req.headers.authorization || '').replace(/^Bearer\s+/i, ''), config.jwtSecret); }
  catch { return res.status(401).json({ error: 'Please sign in again.' }); }
  const user = await one(`SELECT e.*, ${nameSql()} AS name, o.name AS org_name, o.code AS org_code, o.timezone, o.currency, o.settings
    FROM employees e JOIN orgs o ON o.id=e.org_id WHERE e.id=$1`, [payload.sub]);
  if (!user || user.status === 'EXITED' || user.token_version !== payload.v) return res.status(401).json({ error: 'Please sign in again.' });
  req.user = user;
  next();
}

export const profileOf = u => ({
  id: u.id, name: u.name, empCode: u.emp_code, role: u.role, mustChange: u.must_change,
  company: u.org_name, companyCode: u.org_code, currency: u.currency, timezone: u.timezone,
});

const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: Number(process.env.AUTH_LIMIT || 50), message: { error: 'Too many attempts. Try again in a few minutes.' } });

r.get('/options', (req, res) => res.json({ allowSignup: config.allowSignup }));

r.post('/signup', limiter, async (req, res) => {
  if (!config.allowSignup) fail(403, 'New company registration is turned off.');
  const p = parse({
    company: f.text(100), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,12}$/, 'use 3 to 12 letters or numbers'),
    firstName: f.text(60), lastName: f.optText(60), email: z.string().trim().email('enter a valid email'), password: strong,
  }, req.body);
  const { org, admin } = await createCompany({ ...p, lastName: p.lastName || '' });
  res.status(201).json({ token: sign(admin), companyCode: org.code, employeeId: admin.emp_code });
});

r.post('/login', limiter, async (req, res) => {
  const p = parse({ company: f.text(20), employeeId: f.text(30), password: f.text(100) }, req.body);
  const user = await one(`SELECT e.* FROM employees e JOIN orgs o ON o.id=e.org_id WHERE o.code=$1 AND e.emp_code=$2`,
    [p.company.toUpperCase(), p.employeeId.toUpperCase()]);
  const wrong = 'Company code, Employee ID or password is incorrect.';
  if (!user || user.status === 'EXITED') fail(401, wrong);
  if (user.locked_until && user.locked_until > new Date()) fail(423, 'Account locked after too many wrong passwords. Try again in 15 minutes or ask HR to reset it.');
  if (!(await bcrypt.compare(p.password, user.password_hash))) {
    await q(`UPDATE employees SET failed_logins = CASE WHEN failed_logins>=4 THEN 0 ELSE failed_logins+1 END,
      locked_until = CASE WHEN failed_logins>=4 THEN now() + interval '15 minutes' ELSE NULL END WHERE id=$1`, [user.id]);
    fail(401, wrong);
  }
  await q('UPDATE employees SET failed_logins=0, locked_until=NULL WHERE id=$1', [user.id]);
  res.json({ token: sign(user) });
});

r.get('/me', authenticate, (req, res) => res.json(profileOf(req.user)));

r.post('/change-password', limiter, authenticate, async (req, res) => {
  const p = parse({ currentPassword: f.text(100), newPassword: strong }, req.body);
  if (!(await bcrypt.compare(p.currentPassword, req.user.password_hash))) fail(400, 'Current password is incorrect.');
  if (p.currentPassword === p.newPassword) fail(400, 'Choose a password different from the current one.');
  const user = await one(`UPDATE employees SET password_hash=$2, must_change=false, token_version=token_version+1 WHERE id=$1 RETURNING *`,
    [req.user.id, await bcrypt.hash(p.newPassword, 12)]);
  await audit(req, 'CHANGE_PASSWORD', 'employee', req.user.id);
  res.json({ token: sign(user) }); // other sessions are signed out
});

export default r;
