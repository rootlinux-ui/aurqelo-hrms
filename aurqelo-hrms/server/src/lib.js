import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from './config.js';
import { one, insert, q } from './db.js';

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const fail = (status, message) => { throw new HttpError(status, message); };

export function parse(shape, body) {
  const result = z.object(shape).safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    fail(400, `${String(issue.path[0] ?? 'input').replaceAll('_', ' ')}: ${issue.message}`);
  }
  return result.data;
}

const blank = v => (v === '' || v === null ? undefined : v);
export const f = {
  text: (max = 200) => z.preprocess(blank, z.string({ required_error: 'is required' }).trim().min(1, 'is required').max(max)),
  optText: (max = 500) => z.preprocess(v => (v === null ? '' : v), z.string().trim().max(max).optional()),
  date: () => z.preprocess(blank, z.string({ required_error: 'is required' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date')
    .refine(s => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), 'is not a real date')),
  time: () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time (HH:MM)'),
  num: (min = 0, max = 1e9) => z.preprocess(blank, z.coerce.number({ invalid_type_error: 'must be a number' }).min(min).max(max)),
  int: (min = 0, max = 1e9) => z.preprocess(blank, z.coerce.number().int().min(min).max(max)),
  id: () => z.preprocess(blank, z.coerce.number({ invalid_type_error: 'is required' }).int().positive()),
  bool: () => z.preprocess(v => v === true || v === 'true' || v === 'on', z.boolean()),
  oneOf: values => z.enum(values),
};
export const opt = schema => z.preprocess(blank, schema.optional());

// Bank account and PAN are encrypted at rest (AES-256-GCM).
export function encrypt(text) {
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', config.dataKey, iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
export function decrypt(value) {
  if (!value) return '';
  const [iv, tag, enc] = value.split('.').map(s => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', config.dataKey, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

export const tempPassword = () => 'Hr@' + crypto.randomBytes(6).toString('base64url');

export const isHR = u => u.role === 'ADMIN' || u.role === 'HR';
export const isPay = u => u.role === 'ADMIN' || u.role === 'PAYROLL';
export const roles = (...allowed) => (req, res, next) =>
  allowed.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have access to this.' });

// Which employees' records may this user see? HR/Admin: everyone. Manager: own team. Others: only themselves.
export function scope(user, column, params, { payroll = false, teamOnly = true } = {}) {
  if (isHR(user) || (payroll && user.role === 'PAYROLL')) return 'TRUE';
  params.push(user.id);
  const me = `$${params.length}`;
  if (user.role === 'MANAGER' && teamOnly) return `(${column}=${me} OR ${column} IN (SELECT id FROM employees WHERE manager_id=${me}))`;
  return `${column}=${me}`;
}

// Throws unless the referenced row belongs to this company (prevents cross-company links).
export async function own(table, id, orgId, label = 'Record') {
  const row = await one(`SELECT * FROM ${table} WHERE id=$1 AND org_id=$2`, [id, orgId]);
  if (!row) fail(404, `${label} not found`);
  return row;
}

export const audit = (req, action, entity, entityId, detail = {}) =>
  insert('audit_log', { org_id: req.user.org_id, actor_id: req.user.id, action, entity, entity_id: String(entityId ?? ''), detail, ip: req.ip });

export const notify = (orgId, employeeId, title, link) =>
  employeeId ? insert('notifications', { org_id: orgId, employee_id: employeeId, title, link }) : null;
export async function notifyRole(orgId, roleList, title, link, except) {
  const people = await q(`SELECT id FROM employees WHERE org_id=$1 AND role = ANY($2) AND status<>'EXITED'`, [orgId, roleList]);
  await Promise.all(people.filter(p => p.id !== except).map(p => notify(orgId, p.id, title, link)));
}

export const today = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
export const localMinutes = (tz, date = new Date()) => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date).split(':').map(Number);
  return h * 60 + m;
};
export const toMinutes = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
// Converts a local date + time in the company timezone into a real instant.
export function zoned(date, time, tz) {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess).map(p => [p.type, p.value]));
  const seen = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() - (seen - guess.getTime()));
}
export const eachDay = (from, to) => {
  const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
};
export const nameSql = (a = 'e') => `trim(${a}.first_name||' '||${a}.last_name)`;

export async function saveFile(user, file) {
  if (!file?.data) return undefined;
  const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  if (!allowed.includes(file.type)) fail(400, 'Upload a PDF, image, Word, Excel or text file');
  const data = Buffer.from(String(file.data), 'base64');
  if (data.length > 2 * 1024 * 1024) fail(400, 'File must be 2 MB or smaller');
  const row = await insert('files', { id: crypto.randomUUID(), org_id: user.org_id, uploaded_by: user.id, name: String(file.name).slice(0, 150), mime: file.type, data });
  return row.id;
}
