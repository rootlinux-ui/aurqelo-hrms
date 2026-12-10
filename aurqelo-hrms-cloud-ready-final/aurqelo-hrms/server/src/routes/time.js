import { Router } from 'express';
import { z } from 'zod';
import { q, one, insert, update, tx } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, scope, isHR, nameSql, today, localMinutes, toMinutes, zoned, eachDay, notify, notifyRole } from '../lib.js';

const r = Router();

async function shiftFor(user, employee, date) {
  const row = await one('SELECT shift_id FROM roster WHERE employee_id=$1 AND work_date=$2', [employee.id, date]);
  const id = row?.shift_id || employee.shift_id;
  return id ? one('SELECT * FROM shifts WHERE id=$1 AND org_id=$2', [id, user.org_id]) : null;
}
function lateBy(user, shift, instant) {
  if (!shift) return 0;
  let diff = localMinutes(user.timezone, instant) - toMinutes(shift.start_time);
  if (diff > 720) diff -= 1440;
  if (diff < -720) diff += 1440;
  return diff > (user.settings.graceMinutes ?? 0) ? diff : 0;
}

/* ---------- Attendance ---------- */
const openPunch = u => one(`SELECT * FROM attendance WHERE employee_id=$1 AND check_in IS NOT NULL AND check_out IS NULL
  AND check_in > now() - interval '20 hours' ORDER BY check_in DESC LIMIT 1`, [u.id]);

r.get('/attendance/today', async (req, res) => {
  const open = await openPunch(req.user);
  const row = open || await one('SELECT * FROM attendance WHERE employee_id=$1 AND work_date=$2', [req.user.id, today(req.user.timezone)]);
  res.json({ record: row || null, shift: await shiftFor(req.user, req.user, today(req.user.timezone)) });
});
r.post('/attendance/punch', async (req, res) => {
  const u = req.user, open = await openPunch(u);
  if (open) return res.json(await one('UPDATE attendance SET check_out=now() WHERE id=$1 RETURNING *', [open.id]));
  const date = today(u.timezone);
  if (await one('SELECT 1 FROM attendance WHERE employee_id=$1 AND work_date=$2 AND check_in IS NOT NULL', [u.id, date]))
    fail(409, 'You have already completed attendance for today. Use "Fix attendance" if something is wrong.');
  const late = lateBy(u, await shiftFor(u, u, date), new Date());
  res.json(await one(`INSERT INTO attendance(org_id,employee_id,work_date,check_in,late_minutes) VALUES($1,$2,$3,now(),$4)
    ON CONFLICT(employee_id,work_date) DO UPDATE SET check_in=now(), status='PRESENT', late_minutes=$4 RETURNING *`, [u.org_id, u.id, date, late]));
});

r.get('/attendance', async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : today(req.user.timezone).slice(0, 7);
  const params = [req.user.org_id, month];
  const visible = req.query.mine ? (params.push(req.user.id), 'a.employee_id=$3') : scope(req.user, 'a.employee_id', params);
  res.json(await q(`SELECT a.*, ${nameSql()} AS employee, e.emp_code,
    round(extract(epoch FROM (a.check_out-a.check_in))/3600, 2) AS hours
    FROM attendance a JOIN employees e ON e.id=a.employee_id
    WHERE a.org_id=$1 AND to_char(a.work_date,'YYYY-MM')=$2 AND ${visible} ORDER BY a.work_date DESC, employee`, params));
});

async function saveAttendance(db, user, employee, { work_date, check_in, check_out, status = 'PRESENT', remarks, source }) {
  const inAt = check_in ? zoned(work_date, check_in, user.timezone) : null;
  let outAt = check_out ? zoned(work_date, check_out, user.timezone) : null;
  if (inAt && outAt && outAt <= inAt) outAt = new Date(outAt.getTime() + 86400000); // night shift
  const late = inAt ? lateBy(user, await shiftFor(user, employee, work_date), inAt) : 0;
  return db(`INSERT INTO attendance(org_id,employee_id,work_date,check_in,check_out,status,late_minutes,remarks,source)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(employee_id,work_date)
    DO UPDATE SET check_in=$4, check_out=$5, status=$6, late_minutes=$7, remarks=$8, source=$9 RETURNING *`,
    [user.org_id, employee.id, work_date, inAt, outAt, status, late, remarks || null, source]);
}

r.post('/attendance', roles('ADMIN', 'HR'), async (req, res) => {
  const p = parse({ employee_id: f.id(), work_date: f.date(), check_in: opt(f.time()), check_out: opt(f.time()),
    status: f.oneOf(['PRESENT', 'ABSENT', 'HALF_DAY', 'WEEK_OFF', 'HOLIDAY']), remarks: f.optText() }, req.body);
  const emp = await own('employees', p.employee_id, req.user.org_id, 'Employee');
  if (emp.id === req.user.id && req.user.role !== 'ADMIN') fail(403, 'You cannot mark your own attendance. Use "Fix attendance".');
  const row = await saveAttendance(one, req.user, emp, { ...p, source: 'HR' });
  await audit(req, 'MARK', 'attendance', row.id);
  res.status(201).json(row);
});

/* ---------- Attendance corrections (regularization) ---------- */
r.get('/regularizations', async (req, res) => {
  const params = [req.user.org_id];
  const visible = req.query.mine ? (params.push(req.user.id), 'x.employee_id=$2') : scope(req.user, 'x.employee_id', params);
  res.json(await q(`SELECT x.*, ${nameSql()} AS employee FROM regularizations x JOIN employees e ON e.id=x.employee_id
    WHERE x.org_id=$1 AND ${visible} ORDER BY x.created_at DESC LIMIT 300`, params));
});
r.post('/regularizations', async (req, res) => {
  const p = parse({ work_date: f.date(), check_in: f.time(), check_out: f.time(), reason: f.text(300) }, req.body);
  if (p.work_date > today(req.user.timezone)) fail(400, 'You cannot correct a future date.');
  if (await one(`SELECT 1 FROM regularizations WHERE employee_id=$1 AND work_date=$2 AND status='PENDING'`, [req.user.id, p.work_date]))
    fail(409, 'A correction for that date is already waiting for approval.');
  const row = await insert('regularizations', { ...p, org_id: req.user.org_id, employee_id: req.user.id });
  const title = `${req.user.name} asked to correct attendance for ${p.work_date}`;
  if (req.user.manager_id) await notify(req.user.org_id, req.user.manager_id, title, 'approvals');
  else await notifyRole(req.user.org_id, ['HR', 'ADMIN'], title, 'approvals', req.user.id);
  res.status(201).json(row);
});

// Shared rule for approvals: HR/Admin, or the person's direct manager. Nobody approves their own (except Admin).
export async function canApprove(user, employeeId, extraRoles = []) {
  const emp = await own('employees', employeeId, user.org_id, 'Employee');
  if (emp.id === user.id && user.role !== 'ADMIN') fail(403, 'You cannot approve your own request.');
  if (!(isHR(user) || extraRoles.includes(user.role) || (user.role === 'MANAGER' && emp.manager_id === user.id)))
    fail(403, 'This request is not yours to approve.');
  return emp;
}
export const decision = { action: f.oneOf(['APPROVE', 'REJECT']), note: f.optText(300) };

r.patch('/regularizations/:id', async (req, res) => {
  const p = parse(decision, req.body);
  const row = await own('regularizations', Number(req.params.id) || 0, req.user.org_id, 'Request');
  const emp = await canApprove(req.user, row.employee_id);
  const status = p.action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  await tx(async db => {
    const done = await db.one(`UPDATE regularizations SET status=$2, approver_id=$3, note=$4, acted_at=now() WHERE id=$1 AND status='PENDING' RETURNING id`,
      [row.id, status, req.user.id, p.note || null]);
    if (!done) fail(409, 'This request was already handled.');
    if (status === 'APPROVED') await saveAttendance(db.one, req.user, emp, { ...row, remarks: 'Corrected: ' + row.reason, source: 'CORRECTION' });
  });
  await notify(req.user.org_id, emp.id, `Attendance correction for ${row.work_date} ${status.toLowerCase()}`, 'attendance');
  await audit(req, p.action, 'regularization', row.id);
  res.json({ ok: true });
});

/* ---------- Shift roster ---------- */
r.get('/roster', async (req, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : today(req.user.timezone);
  const params = [req.user.org_id, from];
  const visible = scope(req.user, 'e.id', params);
  const people = await q(`SELECT e.id, ${nameSql()} AS name, e.shift_id FROM employees e WHERE e.org_id=$1 AND $2::date IS NOT NULL AND e.status<>'EXITED' AND ${visible} ORDER BY name`, params);
  const entries = await q(`SELECT employee_id, work_date, shift_id, week_off FROM roster WHERE org_id=$1 AND work_date >= $2::date AND work_date < $2::date + 7`, [req.user.org_id, from]);
  const ids = new Set(people.map(p => p.id));
  res.json({ people, entries: entries.filter(e => ids.has(e.employee_id)), weekOff: req.user.settings.weekOff || [] });
});
r.post('/roster', roles('ADMIN', 'HR', 'MANAGER'), async (req, res) => {
  const p = parse({ employee_id: f.id(), from_date: f.date(), to_date: f.date(), shift_id: opt(f.id()), week_off: f.bool() }, req.body);
  const emp = await own('employees', p.employee_id, req.user.org_id, 'Employee');
  if (req.user.role === 'MANAGER' && emp.manager_id !== req.user.id) fail(403, 'You can only plan shifts for your own team.');
  if (p.shift_id) await own('shifts', p.shift_id, req.user.org_id, 'Shift');
  const days = eachDay(p.from_date, p.to_date);
  if (!days.length || days.length > 62) fail(400, 'Choose a range of 1 to 62 days.');
  for (const date of days) await q(`INSERT INTO roster(org_id,employee_id,work_date,shift_id,week_off) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(employee_id,work_date) DO UPDATE SET shift_id=$4, week_off=$5`, [req.user.org_id, emp.id, date, p.week_off ? null : p.shift_id || null, p.week_off]);
  res.json({ days: days.length });
});

export default r;
