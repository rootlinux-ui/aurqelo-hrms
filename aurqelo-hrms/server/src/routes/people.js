import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { q, one, insert, update } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, isHR, isPay, encrypt, decrypt, tempPassword, nameSql, today, notify } from '../lib.js';

const r = Router();
const ROLES = ['ADMIN', 'HR', 'PAYROLL', 'MANAGER', 'EMPLOYEE'];
const refs = { location_id: 'locations', department_id: 'departments', designation_id: 'designations', shift_id: 'shifts', manager_id: 'employees' };
const profile = {
  first_name: f.text(60), last_name: f.optText(60), email: opt(z.string().email('enter a valid email')), phone: f.optText(20),
  dob: opt(f.date()), gender: f.optText(20), joining_date: f.date(), emp_type: opt(f.oneOf(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN'])),
  status: opt(f.oneOf(['ACTIVE', 'PROBATION', 'NOTICE'])), role: opt(f.oneOf(ROLES)),
  location_id: opt(f.id()), department_id: opt(f.id()), designation_id: opt(f.id()), shift_id: opt(f.id()), manager_id: opt(f.id()),
  address: f.optText(300), emergency_name: f.optText(80), emergency_phone: f.optText(20), uan: f.optText(20),
  bank_name: f.optText(80), bank_account: f.optText(30), ifsc: f.optText(15), pan: f.optText(15),
};
const selfFields = ['phone', 'email', 'address', 'emergency_name', 'emergency_phone', 'bank_name', 'bank_account', 'ifsc', 'pan'];

const listSql = `SELECT e.id, e.emp_code, ${nameSql()} AS name, e.email, e.phone, e.status, e.role, e.emp_type, e.joining_date,
  e.department_id, e.location_id, d.name AS department, g.name AS designation, l.name AS location, ${nameSql('m')} AS manager
  FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN designations g ON g.id=e.designation_id
  LEFT JOIN locations l ON l.id=e.location_id LEFT JOIN employees m ON m.id=e.manager_id`;

// Company directory: contact and role details only, visible to every employee.
r.get('/directory', async (req, res) => res.json(await q(
  `SELECT x.id, x.name, x.emp_code, x.email, x.phone, x.department, x.designation, x.location, x.manager
   FROM (${listSql} WHERE e.org_id=$1 AND e.status<>'EXITED') x ORDER BY x.name`, [req.user.org_id])));

r.get('/employees', roles('ADMIN', 'HR', 'PAYROLL', 'MANAGER'), async (req, res) => {
  const params = [req.user.org_id];
  let where = 'e.org_id=$1';
  if (req.user.role === 'MANAGER') { params.push(req.user.id); where += ' AND e.manager_id=$2'; }
  res.json(await q(`${listSql} WHERE ${where} ORDER BY e.status='EXITED', e.first_name`, params));
});

async function fullProfile(req, id) {
  const e = await one(`SELECT e.*, ${nameSql()} AS name, d.name AS department, g.name AS designation, l.name AS location,
    s.name AS shift, ${nameSql('m')} AS manager FROM employees e
    LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN designations g ON g.id=e.designation_id
    LEFT JOIN locations l ON l.id=e.location_id LEFT JOIN shifts s ON s.id=e.shift_id LEFT JOIN employees m ON m.id=e.manager_id
    WHERE e.id=$1 AND e.org_id=$2`, [id, req.user.org_id]);
  if (!e) fail(404, 'Employee not found');
  const self = e.id === req.user.id;
  const full = self || isHR(req.user) || isPay(req.user);
  if (!full && !(req.user.role === 'MANAGER' && e.manager_id === req.user.id)) fail(403, 'You do not have access to this profile.');
  const { password_hash, failed_logins, locked_until, token_version, must_change, org_id, bank_account, pan, ...safe } = e;
  if (full) Object.assign(safe, { bank_account: decrypt(bank_account), pan: decrypt(pan) });
  else for (const k of ['bank_name', 'ifsc', 'uan', 'dob', 'address']) delete safe[k];
  return safe;
}

r.get('/profile', async (req, res) => res.json(await fullProfile(req, req.user.id)));
r.put('/profile', async (req, res) => {
  const data = parse(Object.fromEntries(selfFields.map(k => [k, profile[k]])), req.body);
  for (const k of ['bank_account', 'pan']) if (data[k] !== undefined) data[k] = encrypt(data[k]);
  if (data.email === undefined && 'email' in req.body) data.email = null;
  await update('employees', req.user.id, req.user.org_id, data);
  await audit(req, 'UPDATE_OWN_PROFILE', 'employee', req.user.id, { fields: Object.keys(req.body).filter(k => selfFields.includes(k)) });
  res.json(await fullProfile(req, req.user.id));
});
r.get('/employees/:id', async (req, res) => res.json(await fullProfile(req, Number(req.params.id) || 0)));

async function checkRefs(req, data, selfId) {
  for (const [key, table] of Object.entries(refs)) if (data[key]) await own(table, data[key], req.user.org_id, key.replace('_id', ''));
  // Walk up the reporting line so two people can never report to each other.
  let boss = data.manager_id, hops = 0;
  while (selfId && boss && hops++ < 50) {
    if (boss === selfId) fail(400, 'That reporting manager would create a loop.');
    boss = (await one('SELECT manager_id FROM employees WHERE id=$1', [boss]))?.manager_id;
  }
}
function guardRole(actor, role) {
  if (role && actor.role !== 'ADMIN' && !['EMPLOYEE', 'MANAGER'].includes(role)) fail(403, 'Only an Administrator can give Admin, HR or Payroll access.');
}

// Anyone chosen as a reporting manager needs the approvals screen.
const promoteManager = (orgId, id) => id && q(`UPDATE employees SET role='MANAGER' WHERE id=$1 AND org_id=$2 AND role='EMPLOYEE'`, [id, orgId]);

const onboardingTasks = [['Collect ID proof, address proof and photo', 'HR'], ['Sign appointment letter and policies', 'EMPLOYEE'],
  ['Add bank, PAN and emergency contact details', 'EMPLOYEE'], ['Create email and system access', 'IT'],
  ['Issue laptop, ID card and uniform', 'ADMIN'], ['Set up salary structure', 'FINANCE'], ['Induction session', 'HR']];

export async function createEmployee(req, body) {
  const data = parse({ ...profile, emp_code: f.text(20), password: opt(z.string().min(10)), onboarding: opt(f.bool()) }, body);
  const { password, onboarding, ...fields } = data;
  guardRole(req.user, fields.role);
  await checkRefs(req, fields);
  const emp_code = fields.emp_code.toUpperCase();
  if (await one('SELECT 1 FROM employees WHERE org_id=$1 AND emp_code=$2', [req.user.org_id, emp_code])) fail(409, `Employee ID ${emp_code} already exists`);
  const temp = password || tempPassword();
  const row = await insert('employees', {
    ...fields, emp_code, org_id: req.user.org_id, last_name: fields.last_name || '',
    bank_account: encrypt(fields.bank_account), pan: encrypt(fields.pan), password_hash: await bcrypt.hash(temp, 12),
  });
  await promoteManager(req.user.org_id, fields.manager_id);
  if (onboarding !== false) for (const [title, owner] of onboardingTasks)
    await insert('tasks', { org_id: req.user.org_id, employee_id: row.id, kind: 'ONBOARDING', title, owner });
  await notify(req.user.org_id, row.id, `Welcome to ${req.user.org_name}! Please complete your profile.`, 'profile');
  await audit(req, 'CREATE', 'employee', row.id, { emp_code });
  return { id: row.id, employeeId: emp_code, temporaryPassword: temp };
}

r.post('/employees', roles('ADMIN', 'HR'), async (req, res) => res.status(201).json(await createEmployee(req, req.body)));

// Bulk add from a spreadsheet. Department, location etc. are matched by name.
r.post('/employees/import', roles('ADMIN', 'HR'), async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : fail(400, 'No rows to import');
  const lookup = async table => new Map((await q(`SELECT id,name FROM ${table} WHERE org_id=$1`, [req.user.org_id])).map(x => [x.name.toLowerCase(), x.id]));
  const maps = { department: await lookup('departments'), designation: await lookup('designations'), location: await lookup('locations'), shift: await lookup('shifts') };
  const created = [], errors = [];
  for (const [i, raw] of rows.entries()) {
    try {
      const row = { ...raw };
      for (const [key, map] of Object.entries(maps)) {
        if (!row[key]) continue;
        row[`${key}_id`] = map.get(String(row[key]).trim().toLowerCase()) ?? fail(400, `Unknown ${key}: ${row[key]}`);
      }
      created.push(await createEmployee(req, row));
    } catch (e) { errors.push({ line: i + 2, error: e.status ? e.message : 'Could not save this row' }); }
  }
  res.json({ created, errors });
});

async function editable(req, id) {
  const target = await own('employees', id, req.user.org_id, 'Employee');
  if (req.user.role !== 'ADMIN' && ['ADMIN', 'HR', 'PAYROLL'].includes(target.role) && target.id !== req.user.id)
    fail(403, 'Only an Administrator can change an Admin, HR or Payroll account.');
  return target;
}

r.put('/employees/:id', roles('ADMIN', 'HR'), async (req, res) => {
  const target = await editable(req, Number(req.params.id) || 0);
  // Someone who has left stays "exited"; their other details can still be corrected.
  const status = target.status === 'EXITED' ? undefined : req.body?.status;
  const data = parse(profile, { ...target, bank_account: undefined, pan: undefined, ...req.body, role: req.body?.role, status });
  if (data.role && data.role !== target.role) {
    if (target.id === req.user.id) fail(403, 'You cannot change your own access level.');
    guardRole(req.user, data.role);
  }
  await checkRefs(req, data, target.id);
  for (const k of ['bank_account', 'pan']) data[k] = k in req.body ? encrypt(data[k]) : undefined;
  for (const k of Object.keys(refs)) if (k in req.body && !data[k]) data[k] = null;
  for (const k of ['dob', 'email']) if (k in req.body && !data[k]) data[k] = null;
  await update('employees', target.id, req.user.org_id, data);
  await promoteManager(req.user.org_id, data.manager_id);
  await audit(req, 'UPDATE', 'employee', target.id, { role: data.role, status: data.status });
  res.json({ ok: true });
});

r.post('/employees/:id/reset-password', roles('ADMIN', 'HR'), async (req, res) => {
  const target = await editable(req, Number(req.params.id) || 0);
  if (target.id === req.user.id) fail(400, 'Use "Change password" for your own account.');
  const temp = tempPassword();
  await q(`UPDATE employees SET password_hash=$2, must_change=true, failed_logins=0, locked_until=NULL, token_version=token_version+1 WHERE id=$1`,
    [target.id, await bcrypt.hash(temp, 12)]);
  await audit(req, 'RESET_PASSWORD', 'employee', target.id);
  res.json({ employeeId: target.emp_code, temporaryPassword: temp });
});

export default r;
export { today, isHR };
