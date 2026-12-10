// Expenses, helpdesk, assets, documents and HR letters.
import { Router } from 'express';
import { q, one, insert, update } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, scope, isHR, isPay, nameSql, today, notify, notifyRole, saveFile } from '../lib.js';
import { canApprove, decision } from './time.js';

const r = Router();
const mineOr = (req, column, params, options) => req.query.mine
  ? (params.push(req.user.id), `${column}=$${params.length}`) : scope(req.user, column, params, options);

/* ---------- Expenses ---------- */
r.get('/expenses', async (req, res) => {
  const params = [req.user.org_id];
  const visible = mineOr(req, 'x.employee_id', params, { payroll: true });
  res.json(await q(`SELECT x.*, ${nameSql()} AS employee FROM expenses x JOIN employees e ON e.id=x.employee_id
    WHERE x.org_id=$1 AND ${visible} ORDER BY x.created_at DESC LIMIT 500`, params));
});
r.post('/expenses', async (req, res) => {
  const p = parse({ category: f.oneOf(['TRAVEL', 'FOOD', 'ACCOMMODATION', 'PURCHASE', 'PHONE', 'OTHER']), amount: f.num(1, 1e7), expense_date: f.date(), description: f.text(300) }, req.body);
  if (p.expense_date > today(req.user.timezone)) fail(400, 'Expense date cannot be in the future.');
  const row = await insert('expenses', { ...p, file_id: await saveFile(req.user, req.body.file), org_id: req.user.org_id, employee_id: req.user.id });
  const title = `${req.user.name} submitted an expense of ${req.user.currency} ${p.amount}`;
  if (req.user.manager_id) await notify(req.user.org_id, req.user.manager_id, title, 'approvals');
  else await notifyRole(req.user.org_id, ['PAYROLL', 'ADMIN'], title, 'approvals', req.user.id);
  res.status(201).json(row);
});
r.patch('/expenses/:id', async (req, res) => {
  const p = parse(decision, req.body);
  const row = await own('expenses', Number(req.params.id) || 0, req.user.org_id, 'Claim');
  await canApprove(req.user, row.employee_id, ['PAYROLL']);
  const status = p.action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  const done = await one(`UPDATE expenses SET status=$2, approver_id=$3, note=$4, acted_at=now() WHERE id=$1 AND status='PENDING' RETURNING id`, [row.id, status, req.user.id, p.note || null]);
  if (!done) fail(409, 'This claim was already handled.');
  await notify(req.user.org_id, row.employee_id, `Your expense claim of ${row.amount} was ${status.toLowerCase()}`, 'expenses');
  await audit(req, p.action, 'expense', row.id);
  res.json({ ok: true });
});
r.post('/expenses/:id/paid', roles('ADMIN', 'PAYROLL'), async (req, res) => {
  const done = await one(`UPDATE expenses SET status='PAID' WHERE id=$1 AND org_id=$2 AND status='APPROVED' RETURNING *`, [Number(req.params.id) || 0, req.user.org_id]);
  if (!done) fail(409, 'Only approved claims can be marked as paid.');
  await notify(req.user.org_id, done.employee_id, `Your expense of ${done.amount} has been paid`, 'expenses');
  await audit(req, 'PAID', 'expense', done.id);
  res.json({ ok: true });
});

/* ---------- Helpdesk ---------- */
const ticketSql = `SELECT t.*, ${nameSql()} AS employee, ${nameSql('a')} AS assignee FROM tickets t
  JOIN employees e ON e.id=t.employee_id LEFT JOIN employees a ON a.id=t.assigned_to`;
async function ticketFor(req) {
  const t = await one(`${ticketSql} WHERE t.id=$1 AND t.org_id=$2`, [Number(req.params.id) || 0, req.user.org_id]);
  if (!t || !(isHR(req.user) || t.employee_id === req.user.id || t.assigned_to === req.user.id)) fail(404, 'Ticket not found');
  return t;
}
r.get('/tickets', async (req, res) => {
  const params = [req.user.org_id];
  let where = 'TRUE';
  if (req.query.mine || !isHR(req.user)) { params.push(req.user.id); where = req.query.mine ? 't.employee_id=$2' : '(t.employee_id=$2 OR t.assigned_to=$2)'; }
  res.json(await q(`${ticketSql} WHERE t.org_id=$1 AND ${where} ORDER BY t.status IN ('RESOLVED','CLOSED'), t.created_at DESC LIMIT 500`, params));
});
r.post('/tickets', async (req, res) => {
  const p = parse({ category: f.oneOf(['HR', 'IT', 'PAYROLL', 'ADMIN', 'FACILITIES', 'OTHER']), priority: f.oneOf(['LOW', 'NORMAL', 'HIGH', 'URGENT']), subject: f.text(120), description: f.text(2000) }, req.body);
  const row = await insert('tickets', { ...p, org_id: req.user.org_id, employee_id: req.user.id });
  await notifyRole(req.user.org_id, ['HR', 'ADMIN'], `New ${p.category} ticket: ${p.subject}`, 'helpdesk', req.user.id);
  res.status(201).json(row);
});
r.get('/tickets/:id', async (req, res) => {
  const ticket = await ticketFor(req);
  const comments = await q(`SELECT c.*, ${nameSql()} AS author FROM ticket_comments c JOIN employees e ON e.id=c.author_id WHERE ticket_id=$1 ORDER BY c.id`, [ticket.id]);
  res.json({ ticket, comments });
});
r.post('/tickets/:id/comments', async (req, res) => {
  const ticket = await ticketFor(req);
  const p = parse({ body: f.text(2000) }, req.body);
  await insert('ticket_comments', { ...p, org_id: req.user.org_id, ticket_id: ticket.id, author_id: req.user.id });
  const other = ticket.employee_id === req.user.id ? ticket.assigned_to : ticket.employee_id;
  await notify(req.user.org_id, other, `Reply on ticket: ${ticket.subject}`, 'helpdesk');
  res.status(201).json({ ok: true });
});
r.patch('/tickets/:id', async (req, res) => {
  const ticket = await ticketFor(req);
  const p = parse({ status: opt(f.oneOf(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'])), assigned_to: opt(f.id()) }, req.body);
  const handler = isHR(req.user) || ticket.assigned_to === req.user.id;
  if (!handler && !(p.status === 'CLOSED' && !p.assigned_to)) fail(403, 'Only the support team can change this ticket.');
  if (p.assigned_to) {
    if (!isHR(req.user)) fail(403, 'Only HR can assign tickets.');
    await own('employees', p.assigned_to, req.user.org_id, 'Employee');
    await notify(req.user.org_id, p.assigned_to, `Ticket assigned to you: ${ticket.subject}`, 'helpdesk');
  }
  await update('tickets', ticket.id, req.user.org_id, p);
  if (p.status) await notify(req.user.org_id, ticket.employee_id, `Ticket "${ticket.subject}" is now ${p.status.replace('_', ' ').toLowerCase()}`, 'helpdesk');
  res.json({ ok: true });
});

/* ---------- Assets ---------- */
r.get('/assets', async (req, res) => {
  const params = [req.user.org_id];
  let where = 'TRUE';
  if (req.query.mine || !isHR(req.user)) { params.push(req.user.id); where = 'a.employee_id=$2'; }
  res.json(await q(`SELECT a.*, ${nameSql()} AS employee FROM assets a LEFT JOIN employees e ON e.id=a.employee_id WHERE a.org_id=$1 AND ${where} ORDER BY a.tag`, params));
});
const assetFields = { tag: f.text(40), name: f.text(100), category: f.optText(60), serial_no: f.optText(80), employee_id: opt(f.id()), status: opt(f.oneOf(['AVAILABLE', 'ASSIGNED', 'REPAIR', 'RETIRED'])) };
async function saveAsset(req, existing) {
  const p = parse(assetFields, req.body);
  if (p.employee_id) await own('employees', p.employee_id, req.user.org_id, 'Employee');
  const data = { ...p, employee_id: p.employee_id ?? null };
  if (data.employee_id) { data.status = 'ASSIGNED'; if (existing?.employee_id !== data.employee_id) data.assigned_on = today(req.user.timezone); }
  else { data.assigned_on = null; if (!data.status || data.status === 'ASSIGNED') data.status = 'AVAILABLE'; }
  const row = existing ? await update('assets', existing.id, req.user.org_id, data) : await insert('assets', { ...data, org_id: req.user.org_id });
  if (data.employee_id && existing?.employee_id !== data.employee_id) await notify(req.user.org_id, data.employee_id, `Asset issued to you: ${row.name} (${row.tag})`, 'assets');
  await audit(req, 'SAVE', 'asset', row.id, { employee_id: data.employee_id });
  return row;
}
r.post('/assets', roles('ADMIN', 'HR'), async (req, res) => res.status(201).json(await saveAsset(req)));
r.put('/assets/:id', roles('ADMIN', 'HR'), async (req, res) => res.json(await saveAsset(req, await own('assets', Number(req.params.id) || 0, req.user.org_id, 'Asset'))));

/* ---------- Documents & policies ---------- */
r.get('/documents', async (req, res) => {
  const params = [req.user.org_id];
  let where = 'd.employee_id IS NULL'; // company policies
  if (req.query.kind !== 'policy') {
    if (isHR(req.user) && !req.query.mine) where = 'd.employee_id IS NOT NULL';
    else { params.push(req.user.id); where = 'd.employee_id=$2'; }
  }
  res.json(await q(`SELECT d.*, ${nameSql()} AS employee, f.name AS file_name FROM documents d JOIN files f ON f.id=d.file_id
    LEFT JOIN employees e ON e.id=d.employee_id WHERE d.org_id=$1 AND ${where} ORDER BY d.created_at DESC`, params));
});
r.post('/documents', async (req, res) => {
  const p = parse({ title: f.text(120), category: f.oneOf(['ID_PROOF', 'ADDRESS_PROOF', 'EDUCATION', 'EXPERIENCE', 'CONTRACT', 'POLICY', 'OTHER']), employee_id: opt(f.id()), company_wide: opt(f.bool()) }, req.body);
  let employee_id = req.user.id;
  if (p.company_wide) { if (!isHR(req.user)) fail(403, 'Only HR can publish company documents.'); employee_id = null; }
  else if (p.employee_id && p.employee_id !== req.user.id) {
    if (!isHR(req.user)) fail(403, 'You can only upload your own documents.');
    employee_id = (await own('employees', p.employee_id, req.user.org_id, 'Employee')).id;
  }
  const file_id = await saveFile(req.user, req.body.file) || fail(400, 'Choose a file to upload.');
  res.status(201).json(await insert('documents', { org_id: req.user.org_id, employee_id, title: p.title, category: p.category, file_id }));
});
r.post('/documents/:id/verify', roles('ADMIN', 'HR'), async (req, res) => {
  const d = await own('documents', Number(req.params.id) || 0, req.user.org_id, 'Document');
  await update('documents', d.id, req.user.org_id, { verified: true });
  await audit(req, 'VERIFY', 'document', d.id);
  res.json({ ok: true });
});
r.delete('/documents/:id', async (req, res) => {
  const d = await own('documents', Number(req.params.id) || 0, req.user.org_id, 'Document');
  if (!(isHR(req.user) || (d.employee_id === req.user.id && !d.verified))) fail(403, 'This document can only be removed by HR.');
  await q('DELETE FROM documents WHERE id=$1', [d.id]);
  await q('DELETE FROM files WHERE id=$1', [d.file_id]);
  await audit(req, 'DELETE', 'document', d.id);
  res.json({ ok: true });
});

// A file is downloadable only by people allowed to see the record it is attached to.
r.get('/files/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) fail(404, 'File not found');
  const file = await one('SELECT * FROM files WHERE id=$1 AND org_id=$2', [req.params.id, req.user.org_id]);
  if (!file) fail(404, 'File not found');
  const u = req.user;
  let ok = file.uploaded_by === u.id;
  const doc = await one('SELECT employee_id FROM documents WHERE file_id=$1', [file.id]);
  if (doc) ok ||= doc.employee_id === null || doc.employee_id === u.id || isHR(u);
  const exp = await one('SELECT x.employee_id, e.manager_id FROM expenses x JOIN employees e ON e.id=x.employee_id WHERE file_id=$1', [file.id]);
  if (exp) ok ||= exp.employee_id === u.id || isHR(u) || isPay(u) || exp.manager_id === u.id;
  if (await one('SELECT 1 FROM candidates WHERE file_id=$1', [file.id])) ok ||= isHR(u);
  if (!ok) fail(403, 'You do not have access to this file.');
  res.set({ 'Content-Type': file.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'X-Content-Type-Options': 'nosniff' });
  res.send(file.data);
});

/* ---------- HR letters ---------- */
const LETTERS = { EMPLOYMENT: 'Employment Certificate', SALARY: 'Salary Certificate', EXPERIENCE: 'Experience Letter', ADDRESS: 'Address Proof Letter' };
async function draftLetter(user, letter) {
  const e = await one(`SELECT e.*, ${nameSql()} AS name, d.name AS department, g.name AS designation, o.name AS company,
    s.basic+s.hra+s.special+s.other_allowance AS gross FROM employees e JOIN orgs o ON o.id=e.org_id
    LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN designations g ON g.id=e.designation_id
    LEFT JOIN salary_structures s ON s.employee_id=e.id WHERE e.id=$1`, [letter.employee_id]);
  const role = `${e.designation || 'an employee'} in ${e.department || 'our organisation'}`;
  const base = `This is to certify that ${e.name} (Employee ID ${e.emp_code}) `;
  const text = {
    EMPLOYMENT: `${base}is employed with ${e.company} as ${role} since ${e.joining_date}.`,
    SALARY: `${base}is employed with ${e.company} as ${role} since ${e.joining_date}. The current gross monthly salary is ${user.currency} ${e.gross ?? '________'}.`,
    EXPERIENCE: `${base}worked with ${e.company} as ${role} from ${e.joining_date} to ${e.exit_date || '________'}. We wish them success in future.`,
    ADDRESS: `${base}is employed with ${e.company}. As per our records, the residential address is: ${e.address || '________'}.`,
  }[letter.letter_type];
  return `Date: ${today(user.timezone)}\n\n${LETTERS[letter.letter_type].toUpperCase()}\n\n${text}\n\nThis letter is issued on request${letter.purpose ? ` for ${letter.purpose}` : ''}.\n\nFor ${e.company}\n\n\nAuthorised Signatory`;
}
r.get('/letters', async (req, res) => {
  const params = [req.user.org_id];
  let where = 'TRUE';
  if (req.query.mine || !isHR(req.user)) { params.push(req.user.id); where = 'x.employee_id=$2'; }
  res.json(await q(`SELECT x.*, ${nameSql()} AS employee FROM letters x JOIN employees e ON e.id=x.employee_id WHERE x.org_id=$1 AND ${where} ORDER BY x.created_at DESC`, params));
});
r.post('/letters', async (req, res) => {
  const p = parse({ letter_type: f.oneOf(Object.keys(LETTERS)), purpose: f.optText(200) }, req.body);
  const row = await insert('letters', { ...p, org_id: req.user.org_id, employee_id: req.user.id });
  await notifyRole(req.user.org_id, ['HR', 'ADMIN'], `${req.user.name} requested a ${LETTERS[p.letter_type]}`, 'letters-admin', req.user.id);
  res.status(201).json(row);
});
r.get('/letters/:id/draft', roles('ADMIN', 'HR'), async (req, res) => {
  const letter = await own('letters', Number(req.params.id) || 0, req.user.org_id, 'Request');
  res.json({ body: letter.body || await draftLetter(req.user, letter) });
});
r.post('/letters/:id/issue', roles('ADMIN', 'HR'), async (req, res) => {
  const letter = await own('letters', Number(req.params.id) || 0, req.user.org_id, 'Request');
  const p = parse({ body: f.text(5000) }, req.body);
  await q(`UPDATE letters SET status='ISSUED', body=$2, issued_at=now() WHERE id=$1`, [letter.id, p.body]);
  await notify(req.user.org_id, letter.employee_id, `Your ${LETTERS[letter.letter_type]} is ready`, 'letters');
  await audit(req, 'ISSUE', 'letter', letter.id);
  res.json({ ok: true });
});

export default r;
