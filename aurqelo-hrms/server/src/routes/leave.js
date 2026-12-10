import { Router } from 'express';
import { q, one, insert, tx } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, scope, nameSql, today, eachDay, notify, notifyRole } from '../lib.js';
import { canApprove, decision } from './time.js';

const r = Router();

export async function balances(orgId, employee, year) {
  const types = await q('SELECT * FROM leave_types WHERE org_id=$1 ORDER BY paid DESC, name', [orgId]);
  const used = await q(`SELECT leave_type_id, status, sum(days) AS days FROM leave_requests WHERE employee_id=$1
    AND extract(year FROM from_date)=$2 AND status IN ('APPROVED','PENDING') GROUP BY leave_type_id, status`, [employee.id, year]);
  const adjust = await q('SELECT leave_type_id, sum(days) AS days FROM leave_adjustments WHERE employee_id=$1 AND year=$2 GROUP BY leave_type_id', [employee.id, year]);
  const joinYear = +employee.joining_date.slice(0, 4), joinMonth = +employee.joining_date.slice(5, 7);
  return types.map(t => {
    // People joining part-way through a year get a proportional quota, rounded to half days.
    const quota = joinYear > year ? 0 : joinYear === year ? Math.round(t.annual_quota * (13 - joinMonth) / 12 * 2) / 2 : t.annual_quota;
    const total = quota + (adjust.find(a => a.leave_type_id === t.id)?.days || 0);
    const taken = used.find(u => u.leave_type_id === t.id && u.status === 'APPROVED')?.days || 0;
    const pending = used.find(u => u.leave_type_id === t.id && u.status === 'PENDING')?.days || 0;
    return { id: t.id, name: t.name, paid: t.paid, total, taken, pending, available: t.paid ? total - taken - pending : null };
  });
}

// Working days in a range: weekly offs (company or roster) and holidays are not counted.
async function workingDays(user, employee, from, to) {
  const holidays = await q(`SELECT holiday_date FROM holidays WHERE org_id=$1 AND holiday_date BETWEEN $2 AND $3 AND (location_id IS NULL OR location_id=$4)`,
    [user.org_id, from, to, employee.location_id]);
  const roster = await q('SELECT work_date, week_off FROM roster WHERE employee_id=$1 AND work_date BETWEEN $2 AND $3', [employee.id, from, to]);
  const off = new Set(holidays.map(h => h.holiday_date));
  return eachDay(from, to).filter(d => {
    if (off.has(d)) return false;
    const planned = roster.find(x => x.work_date === d);
    return planned ? !planned.week_off : !(user.settings.weekOff || []).includes(new Date(d).getUTCDay());
  });
}

r.get('/leave/balances', async (req, res) => res.json(await balances(req.user.org_id, req.user, +today(req.user.timezone).slice(0, 4))));

r.get('/leave', async (req, res) => {
  const params = [req.user.org_id];
  const visible = req.query.mine ? (params.push(req.user.id), 'x.employee_id=$2') : scope(req.user, 'x.employee_id', params);
  res.json(await q(`SELECT x.*, ${nameSql()} AS employee, t.name AS leave_type FROM leave_requests x
    JOIN employees e ON e.id=x.employee_id JOIN leave_types t ON t.id=x.leave_type_id
    WHERE x.org_id=$1 AND ${visible} ORDER BY x.created_at DESC LIMIT 500`, params));
});

r.post('/leave', async (req, res) => {
  const u = req.user;
  const p = parse({ leave_type_id: f.id(), from_date: f.date(), to_date: f.date(), half_day: opt(f.bool()), reason: f.text(500) }, req.body);
  const type = await own('leave_types', p.leave_type_id, u.org_id, 'Leave type');
  if (p.to_date < p.from_date) fail(400, 'The end date is before the start date.');
  if (p.from_date.slice(0, 4) !== p.to_date.slice(0, 4)) fail(400, 'Please apply separately for each calendar year.');
  if (p.half_day && p.from_date !== p.to_date) fail(400, 'A half day must start and end on the same date.');
  const working = await workingDays(u, u, p.from_date, p.to_date);
  const days = p.half_day ? working.length * 0.5 : working.length;
  if (!days) fail(400, 'Those dates are all holidays or weekly offs.');
  if (await one(`SELECT 1 FROM leave_requests WHERE employee_id=$1 AND status IN ('PENDING','APPROVED') AND from_date<=$3 AND to_date>=$2`, [u.id, p.from_date, p.to_date]))
    fail(409, 'You already have leave in that period.');
  if (type.paid) {
    const balance = (await balances(u.org_id, u, +p.from_date.slice(0, 4))).find(b => b.id === type.id);
    if (balance.available < days) fail(400, `Not enough ${type.name}: you have ${balance.available} day(s) and asked for ${days}.`);
  }
  const row = await insert('leave_requests', { ...p, half_day: !!p.half_day, days, org_id: u.org_id, employee_id: u.id });
  const title = `${u.name} applied for ${days} day(s) of ${type.name}`;
  if (u.manager_id) await notify(u.org_id, u.manager_id, title, 'approvals');
  else await notifyRole(u.org_id, ['HR', 'ADMIN'], title, 'approvals', u.id);
  res.status(201).json(row);
});

r.patch('/leave/:id', async (req, res) => {
  const p = parse(decision, req.body);
  const row = await own('leave_requests', Number(req.params.id) || 0, req.user.org_id, 'Request');
  const emp = await canApprove(req.user, row.employee_id);
  const status = p.action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  const done = await one(`UPDATE leave_requests SET status=$2, approver_id=$3, note=$4, acted_at=now() WHERE id=$1 AND status='PENDING' RETURNING id`,
    [row.id, status, req.user.id, p.note || null]);
  if (!done) fail(409, 'This request was already handled.');
  await notify(req.user.org_id, emp.id, `Your leave from ${row.from_date} was ${status.toLowerCase()}`, 'leave');
  await audit(req, p.action, 'leave', row.id);
  res.json({ ok: true });
});

r.post('/leave/:id/cancel', async (req, res) => {
  const row = await own('leave_requests', Number(req.params.id) || 0, req.user.org_id, 'Request');
  if (row.employee_id !== req.user.id) fail(403, 'You can only cancel your own leave.');
  const allowed = row.status === 'PENDING' || (row.status === 'APPROVED' && row.from_date > today(req.user.timezone));
  if (!allowed) fail(409, 'This leave can no longer be cancelled.');
  await q(`UPDATE leave_requests SET status='CANCELLED' WHERE id=$1`, [row.id]);
  await notify(req.user.org_id, row.approver_id || req.user.manager_id, `${req.user.name} cancelled leave from ${row.from_date}`, 'approvals');
  res.json({ ok: true });
});

// HR can add carry-forward or correction days.
r.post('/leave/adjustments', roles('ADMIN', 'HR'), async (req, res) => {
  const p = parse({ employee_id: f.id(), leave_type_id: f.id(), year: f.int(2020, 2100), days: f.num(-365, 365), reason: f.text(200) }, req.body);
  await own('employees', p.employee_id, req.user.org_id, 'Employee');
  if (p.employee_id === req.user.id && req.user.role !== 'ADMIN') fail(403, 'You cannot change your own leave balance.');
  await own('leave_types', p.leave_type_id, req.user.org_id, 'Leave type');
  const row = await insert('leave_adjustments', { ...p, org_id: req.user.org_id });
  await audit(req, 'ADJUST', 'leave_balance', p.employee_id, p);
  res.status(201).json(row);
});

export default r;
