// Recruitment, joining/leaving checklists, resignations, performance and training.
import { Router } from 'express';
import { z } from 'zod';
import { q, one, insert, update, tx } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, scope, isHR, nameSql, today, notify, notifyRole, saveFile } from '../lib.js';
import { crud } from '../crud.js';

const r = Router();
const hr = roles('ADMIN', 'HR');
const lead = roles('ADMIN', 'HR', 'MANAGER');
const STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'];

/* ---------- Recruitment ---------- */
r.use('/jobs', hr, crud({
  table: 'jobs', order: 'created_at DESC', refs: { department_id: 'departments', location_id: 'locations' },
  fields: { title: f.text(120), department_id: opt(f.id()), location_id: opt(f.id()), positions: f.int(1, 500), description: f.optText(3000), status: opt(f.oneOf(['OPEN', 'ON_HOLD', 'CLOSED'])) },
}));
r.get('/candidates', hr, async (req, res) => res.json(await q(`SELECT c.*, j.title AS job FROM candidates c JOIN jobs j ON j.id=c.job_id WHERE c.org_id=$1 ORDER BY c.created_at DESC`, [req.user.org_id])));
r.post('/candidates', hr, async (req, res) => {
  const p = parse({ job_id: f.id(), name: f.text(100), email: opt(z.string().email('enter a valid email')), phone: f.optText(20), notes: f.optText(2000) }, req.body);
  await own('jobs', p.job_id, req.user.org_id, 'Job');
  res.status(201).json(await insert('candidates', { ...p, org_id: req.user.org_id, file_id: await saveFile(req.user, req.body.file) }));
});
r.patch('/candidates/:id', hr, async (req, res) => {
  const row = await own('candidates', Number(req.params.id) || 0, req.user.org_id, 'Candidate');
  const p = parse({ stage: opt(f.oneOf(STAGES)), rating: opt(f.int(1, 5)), notes: f.optText(2000) }, req.body);
  res.json(await update('candidates', row.id, req.user.org_id, p));
});

/* ---------- Checklists ---------- */
r.get('/tasks', async (req, res) => {
  const kind = req.query.kind === 'OFFBOARDING' ? 'OFFBOARDING' : 'ONBOARDING';
  const params = [req.user.org_id, kind];
  let where = 'TRUE';
  if (req.query.mine || !isHR(req.user)) { params.push(req.user.id); where = 't.employee_id=$3'; }
  res.json(await q(`SELECT t.*, ${nameSql()} AS employee FROM tasks t JOIN employees e ON e.id=t.employee_id WHERE t.org_id=$1 AND t.kind=$2 AND ${where} ORDER BY employee, t.id`, params));
});
r.post('/tasks', hr, async (req, res) => {
  const p = parse({ employee_id: f.id(), kind: f.oneOf(['ONBOARDING', 'OFFBOARDING']), title: f.text(200), owner: f.oneOf(['HR', 'IT', 'ADMIN', 'FINANCE', 'EMPLOYEE']), due_date: opt(f.date()) }, req.body);
  await own('employees', p.employee_id, req.user.org_id, 'Employee');
  res.status(201).json(await insert('tasks', { ...p, org_id: req.user.org_id }));
});
r.patch('/tasks/:id', async (req, res) => {
  const t = await own('tasks', Number(req.params.id) || 0, req.user.org_id, 'Task');
  if (!isHR(req.user) && !(t.employee_id === req.user.id && t.owner === 'EMPLOYEE')) fail(403, 'This task belongs to another team.');
  const done = !!req.body?.done;
  res.json(await update('tasks', t.id, req.user.org_id, { done, done_at: done ? new Date() : null }));
});

/* ---------- Resignation & exit ---------- */
const exitTasks = [['Knowledge transfer and handover', 'EMPLOYEE'], ['Return laptop, ID card and other assets', 'ADMIN'],
  ['Disable email and system access', 'IT'], ['Full and final settlement', 'FINANCE'], ['Exit interview', 'HR'], ['Issue relieving and experience letter', 'HR']];
r.get('/exits', async (req, res) => {
  const params = [req.user.org_id];
  const visible = req.query.mine ? (params.push(req.user.id), 'x.employee_id=$2') : scope(req.user, 'x.employee_id', params);
  const rows = await q(`SELECT x.*, ${nameSql()} AS employee,
    (SELECT count(*) FROM tasks t WHERE t.employee_id=x.employee_id AND t.kind='OFFBOARDING' AND NOT t.done) AS open_tasks,
    (SELECT count(*) FROM assets a WHERE a.employee_id=x.employee_id) AS assets_held
    FROM exits x JOIN employees e ON e.id=x.employee_id WHERE x.org_id=$1 AND ${visible} ORDER BY x.created_at DESC`, params);
  // Exit interview notes are confidential to HR.
  res.json(isHR(req.user) ? rows : rows.map(({ interview_notes, ...x }) => x));
});
r.post('/exits', async (req, res) => {
  const p = parse({ employee_id: opt(f.id()), last_working_date: f.date(), reason: f.text(1000) }, req.body);
  let emp = req.user;
  if (p.employee_id && p.employee_id !== req.user.id) {
    if (!isHR(req.user)) fail(403, 'Only HR can start an exit for someone else.');
    emp = await own('employees', p.employee_id, req.user.org_id, 'Employee');
  }
  if (p.last_working_date < today(req.user.timezone) && !isHR(req.user)) fail(400, 'Last working date cannot be in the past.');
  if (await one(`SELECT 1 FROM exits WHERE employee_id=$1 AND status IN ('SUBMITTED','ACCEPTED')`, [emp.id])) fail(409, 'A resignation is already open.');
  const row = await insert('exits', { org_id: req.user.org_id, employee_id: emp.id, resignation_date: today(req.user.timezone), last_working_date: p.last_working_date, reason: p.reason });
  await notifyRole(req.user.org_id, ['HR', 'ADMIN'], `Resignation submitted: ${emp.first_name} ${emp.last_name}`, 'exits', req.user.id);
  await audit(req, 'RESIGN', 'exit', row.id);
  res.status(201).json(row);
});
r.post('/exits/:id/:step', async (req, res) => {
  const x = await own('exits', Number(req.params.id) || 0, req.user.org_id, 'Resignation');
  const step = req.params.step;
  if (step === 'withdraw') {
    if (x.employee_id !== req.user.id && !isHR(req.user)) fail(403, 'Not allowed.');
    if (x.status !== 'SUBMITTED') fail(409, 'It can only be withdrawn before HR accepts it.');
    await update('exits', x.id, req.user.org_id, { status: 'WITHDRAWN' });
    return res.json({ ok: true });
  }
  if (!isHR(req.user)) fail(403, 'Only HR can do this.');
  const emp = await own('employees', x.employee_id, req.user.org_id, 'Employee');
  if (emp.id === req.user.id) fail(403, 'Someone else must process your own exit.');
  if (req.user.role !== 'ADMIN' && ['ADMIN', 'HR', 'PAYROLL'].includes(emp.role)) fail(403, 'Only an Administrator can process this exit.');
  if (step === 'accept') {
    if (x.status !== 'SUBMITTED') fail(409, 'Already processed.');
    await tx(async db => {
      await db.update('exits', x.id, req.user.org_id, { status: 'ACCEPTED' });
      await db.update('employees', emp.id, req.user.org_id, { status: 'NOTICE', exit_date: x.last_working_date });
      for (const [title, owner] of exitTasks) await db.insert('tasks', { org_id: req.user.org_id, employee_id: emp.id, kind: 'OFFBOARDING', title, owner, due_date: x.last_working_date });
    });
    await notify(req.user.org_id, emp.id, `Your resignation was accepted. Last working day: ${x.last_working_date}`, 'resignation');
  } else if (step === 'complete') {
    if (x.status !== 'ACCEPTED') fail(409, 'Accept the resignation first.');
    const pending = await one(`SELECT (SELECT count(*) FROM tasks WHERE employee_id=$1 AND kind='OFFBOARDING' AND NOT done) AS tasks,
      (SELECT count(*) FROM assets WHERE employee_id=$1) AS assets`, [emp.id]);
    if (pending.tasks || pending.assets) fail(409, `Finish first: ${pending.tasks} checklist task(s) open, ${pending.assets} asset(s) not returned.`);
    if (x.last_working_date > today(req.user.timezone)) fail(409, `You can complete this on or after ${x.last_working_date}.`);
    await tx(async db => {
      await db.update('exits', x.id, req.user.org_id, { status: 'COMPLETED' });
      await db.q(`UPDATE employees SET status='EXITED', exit_date=$2, token_version=token_version+1 WHERE id=$1`, [emp.id, x.last_working_date]);
      await db.q('UPDATE employees SET manager_id=NULL WHERE manager_id=$1', [emp.id]);
    });
  } else fail(404, 'Not found');
  await audit(req, step.toUpperCase(), 'exit', x.id);
  res.json({ ok: true });
});
r.put('/exits/:id/notes', hr, async (req, res) => {
  const x = await own('exits', Number(req.params.id) || 0, req.user.org_id, 'Resignation');
  await update('exits', x.id, req.user.org_id, parse({ interview_notes: f.optText(3000) }, req.body));
  res.json({ ok: true });
});

/* ---------- Performance ---------- */
const withName = (table, req, params) => {
  const visible = req.query.mine ? (params.push(req.user.id), `x.employee_id=$2`) : scope(req.user, 'x.employee_id', params);
  return q(`SELECT x.*, ${nameSql()} AS employee FROM ${table} x JOIN employees e ON e.id=x.employee_id WHERE x.org_id=$1 AND ${visible} ORDER BY x.id DESC`, params);
};
async function inTeam(req, employeeId) {
  const emp = await own('employees', employeeId, req.user.org_id, 'Employee');
  if (!isHR(req.user) && !(req.user.role === 'MANAGER' && emp.manager_id === req.user.id) && emp.id !== req.user.id) fail(403, 'Not in your team.');
  return emp;
}
r.get('/goals', async (req, res) => res.json(await withName('goals', req, [req.user.org_id])));
r.post('/goals', async (req, res) => {
  const p = parse({ employee_id: opt(f.id()), period: f.text(30), title: f.text(150), description: f.optText(1000) }, req.body);
  const emp = await inTeam(req, p.employee_id || req.user.id);
  res.status(201).json(await insert('goals', { ...p, employee_id: emp.id, org_id: req.user.org_id }));
});
r.patch('/goals/:id', async (req, res) => {
  const g = await own('goals', Number(req.params.id) || 0, req.user.org_id, 'Goal');
  await inTeam(req, g.employee_id);
  res.json(await update('goals', g.id, req.user.org_id, parse({ progress: f.int(0, 100) }, req.body)));
});
r.get('/reviews', async (req, res) => {
  const rows = await withName('reviews', req, [req.user.org_id]);
  // The manager's rating stays hidden from the employee until the review is finished.
  res.json(rows.map(x => (x.employee_id === req.user.id && x.status !== 'COMPLETED' ? { ...x, manager_rating: null, manager_comments: null } : x)));
});
r.post('/reviews/cycle', hr, async (req, res) => {
  const p = parse({ period: f.text(30) }, req.body);
  const people = await q(`SELECT id FROM employees WHERE org_id=$1 AND status<>'EXITED'`, [req.user.org_id]);
  let created = 0;
  for (const e of people) {
    const row = await one(`INSERT INTO reviews(org_id,employee_id,period) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`, [req.user.org_id, e.id, p.period]);
    if (row) { created++; await notify(req.user.org_id, e.id, `Performance review ${p.period}: add your self review`, 'performance'); }
  }
  await audit(req, 'START_CYCLE', 'review', p.period, { created });
  res.status(201).json({ created });
});
r.patch('/reviews/:id', async (req, res) => {
  const x = await own('reviews', Number(req.params.id) || 0, req.user.org_id, 'Review');
  const emp = await inTeam(req, x.employee_id);
  const p = parse({ rating: f.int(1, 5), comments: f.text(3000) }, req.body);
  if (emp.id === req.user.id) {
    if (x.status !== 'SELF_PENDING') fail(409, 'Your self review is already submitted.');
    await update('reviews', x.id, req.user.org_id, { self_rating: p.rating, self_comments: p.comments, status: 'MANAGER_PENDING' });
    await notify(req.user.org_id, emp.manager_id, `${req.user.name} submitted a self review`, 'team-performance');
  } else {
    if (x.status === 'COMPLETED') fail(409, 'This review is already completed.');
    await update('reviews', x.id, req.user.org_id, { manager_rating: p.rating, manager_comments: p.comments, status: 'COMPLETED' });
    await notify(req.user.org_id, emp.id, `Your ${x.period} review is complete`, 'performance');
  }
  res.json({ ok: true });
});

/* ---------- Training ---------- */
r.use('/courses', crud({ table: 'courses', order: 'title', fields: { title: f.text(150), description: f.optText(2000), link: opt(z.string().url('enter a full link starting with https://').regex(/^https?:/, 'must start with http or https')), mandatory: f.bool() } }));
r.get('/enrollments', async (req, res) => {
  const params = [req.user.org_id];
  const visible = req.query.mine ? (params.push(req.user.id), 'x.employee_id=$2') : scope(req.user, 'x.employee_id', params);
  res.json(await q(`SELECT x.*, ${nameSql()} AS employee, c.title AS course, c.link, c.mandatory FROM enrollments x
    JOIN employees e ON e.id=x.employee_id JOIN courses c ON c.id=x.course_id WHERE x.org_id=$1 AND ${visible} ORDER BY x.status, x.due_date`, params));
});
r.post('/enrollments', lead, async (req, res) => {
  const p = parse({ course_id: f.id(), employee_id: opt(f.id()), due_date: opt(f.date()) }, req.body);
  const course = await own('courses', p.course_id, req.user.org_id, 'Course');
  let ids;
  if (p.employee_id) ids = [(await inTeam(req, p.employee_id)).id];
  else {
    const params = [req.user.org_id];
    ids = (await q(`SELECT id FROM employees e WHERE org_id=$1 AND status<>'EXITED' AND ${scope(req.user, 'e.id', params)}`, params)).map(x => x.id);
  }
  let assigned = 0;
  for (const id of ids) {
    const row = await one(`INSERT INTO enrollments(org_id,course_id,employee_id,due_date) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [req.user.org_id, course.id, id, p.due_date || null]);
    if (row) { assigned++; await notify(req.user.org_id, id, `Training assigned: ${course.title}`, 'training'); }
  }
  res.status(201).json({ assigned });
});
r.post('/enrollments/:id/complete', async (req, res) => {
  const x = await own('enrollments', Number(req.params.id) || 0, req.user.org_id, 'Training');
  await inTeam(req, x.employee_id);
  await update('enrollments', x.id, req.user.org_id, { status: 'COMPLETED', completed_at: new Date() });
  res.json({ ok: true });
});

export default r;
