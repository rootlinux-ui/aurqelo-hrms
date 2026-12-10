// Company setup, dashboard, approvals, announcements, notifications, reports and audit.
import { Router } from 'express';
import { q, one, insert } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, scope, isHR, isPay, nameSql, today, notify } from '../lib.js';
import { crud } from '../crud.js';
import { balances } from './leave.js';

const r = Router();
r.use('/locations', crud({ table: 'locations', fields: { name: f.text(80), code: f.optText(20), address: f.optText(300) } }));
r.use('/departments', crud({ table: 'departments', fields: { name: f.text(80) } }));
r.use('/designations', crud({ table: 'designations', fields: { name: f.text(80) } }));
r.use('/shifts', crud({ table: 'shifts', order: 'start_time', fields: { name: f.text(60), start_time: f.time(), end_time: f.time(), break_minutes: f.int(0, 240) } }));
r.use('/holidays', crud({ table: 'holidays', order: 'holiday_date', refs: { location_id: 'locations' }, fields: { name: f.text(80), holiday_date: f.date(), location_id: opt(f.id()) } }));
r.use('/leave-types', crud({ table: 'leave_types', fields: { name: f.text(60), annual_quota: f.num(0, 365), paid: f.bool() } }));
r.use('/announcements', crud({
  table: 'announcements', order: 'pinned DESC, created_at DESC', fields: { title: f.text(150), body: f.text(3000), pinned: f.bool() },
  after: async (req, row) => {
    for (const e of await q(`SELECT id FROM employees WHERE org_id=$1 AND status<>'EXITED' AND id<>$2`, [req.user.org_id, req.user.id]))
      await notify(req.user.org_id, e.id, `Announcement: ${row.title}`, 'announcements');
  },
}));

// Everything needed to fill drop-down lists, so nobody ever types an internal ID.
r.get('/lookups', async (req, res) => {
  const org = [req.user.org_id];
  const list = table => q(`SELECT id, name FROM ${table} WHERE org_id=$1 ORDER BY name`, org);
  const [locations, departments, designations, shifts, leaveTypes, employees, jobs, courses] = await Promise.all([
    list('locations'), list('departments'), list('designations'), list('shifts'), list('leave_types'),
    q(`SELECT e.id, ${nameSql()}||' ('||e.emp_code||')' AS name, e.manager_id FROM employees e WHERE e.org_id=$1 AND e.status<>'EXITED' ORDER BY name`, org),
    isHR(req.user) ? q('SELECT id, title AS name FROM jobs WHERE org_id=$1 ORDER BY title', org) : [],
    q('SELECT id, title AS name FROM courses WHERE org_id=$1 ORDER BY title', org),
  ]);
  const team = isHR(req.user) || isPay(req.user) ? employees : employees.filter(e => e.id === req.user.id || (req.user.role === 'MANAGER' && e.manager_id === req.user.id));
  res.json({ locations, departments, designations, shifts, leaveTypes, employees, team, jobs, courses });
});

r.get('/approvals', async (req, res) => {
  const u = req.user;
  const fetch = async (table, extra, options) => {
    const params = [u.org_id];
    const visible = scope(u, 'x.employee_id', params, options);
    let notSelf = 'TRUE';
    if (u.role !== 'ADMIN') { params.push(u.id); notSelf = `x.employee_id<>$${params.length}`; }
    return q(`SELECT x.*, ${nameSql()} AS employee ${extra?.select || ''} FROM ${table} x JOIN employees e ON e.id=x.employee_id ${extra?.join || ''}
      WHERE x.org_id=$1 AND x.status='PENDING' AND ${visible} AND ${notSelf} ORDER BY x.created_at`, params);
  };
  const approver = ['ADMIN', 'HR', 'MANAGER'].includes(u.role);
  res.json({
    leave: approver ? await fetch('leave_requests', { select: ', t.name AS leave_type', join: 'JOIN leave_types t ON t.id=x.leave_type_id' }) : [],
    attendance: approver ? await fetch('regularizations') : [],
    expenses: approver || u.role === 'PAYROLL' ? await fetch('expenses', null, { payroll: true }) : [],
  });
});

r.get('/dashboard', async (req, res) => {
  const u = req.user, date = today(u.timezone);
  const out = {
    date,
    balances: await balances(u.org_id, u, +date.slice(0, 4)),
    holidays: await q(`SELECT name, holiday_date FROM holidays WHERE org_id=$1 AND holiday_date>=$2 AND (location_id IS NULL OR location_id=$3) ORDER BY holiday_date LIMIT 4`, [u.org_id, date, u.location_id]),
    announcements: await q('SELECT * FROM announcements WHERE org_id=$1 ORDER BY pinned DESC, created_at DESC LIMIT 3', [u.org_id]),
    birthdays: await q(`SELECT ${nameSql()} AS name, to_char(dob,'DD Mon') AS day FROM employees e WHERE org_id=$1 AND status<>'EXITED' AND dob IS NOT NULL
      AND to_char(dob,'MM-DD') IN (SELECT to_char($2::date + i,'MM-DD') FROM generate_series(0,7) i) ORDER BY to_char(dob,'MM-DD')`, [u.org_id, date]),
    todo: await one(`SELECT
      (SELECT count(*) FROM tasks WHERE employee_id=$1 AND owner='EMPLOYEE' AND NOT done) AS tasks,
      (SELECT count(*) FROM enrollments WHERE employee_id=$1 AND status='ASSIGNED') AS training,
      (SELECT count(*) FROM reviews WHERE employee_id=$1 AND status='SELF_PENDING') AS reviews`, [u.id]),
  };
  if (u.role !== 'EMPLOYEE') {
    const params = [u.org_id, date];
    const visible = u.role === 'MANAGER' ? (params.push(u.id), 'e.manager_id=$3') : 'TRUE';
    out.team = await one(`SELECT count(*) AS headcount,
      count(*) FILTER (WHERE EXISTS(SELECT 1 FROM attendance a WHERE a.employee_id=e.id AND a.work_date=$2 AND a.check_in IS NOT NULL)) AS present,
      count(*) FILTER (WHERE EXISTS(SELECT 1 FROM leave_requests l WHERE l.employee_id=e.id AND l.status='APPROVED' AND $2 BETWEEN l.from_date AND l.to_date)) AS on_leave,
      count(*) FILTER (WHERE e.joining_date >= date_trunc('month',$2::date)) AS joiners
      FROM employees e WHERE e.org_id=$1 AND e.status<>'EXITED' AND ${visible}`, params);
  }
  if (['ADMIN', 'HR', 'MANAGER'].includes(u.role)) {
    const params = [u.org_id, date];
    const mine = u.role === 'MANAGER' ? (params.push(u.id), 'e.manager_id=$3') : 'TRUE';
    out.charts = {
      trend: await q(`SELECT * FROM (SELECT a.work_date AS day, count(*) AS present, count(*) FILTER (WHERE a.late_minutes>0) AS late
        FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.org_id=$1 AND a.work_date<=$2 AND a.check_in IS NOT NULL AND ${mine}
        GROUP BY a.work_date ORDER BY a.work_date DESC LIMIT 14) t ORDER BY day`, params),
      departments: await q(`SELECT coalesce(d.name,'Unassigned') AS name, count(*) AS count FROM employees e LEFT JOIN departments d ON d.id=e.department_id
        WHERE e.org_id=$1 AND $2::date IS NOT NULL AND e.status<>'EXITED' AND ${mine} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`, params),
    };
  }
  if (isHR(u)) {
    out.hr = await one(`SELECT (SELECT count(*) FROM tickets WHERE org_id=$1 AND status IN ('OPEN','IN_PROGRESS')) AS tickets,
      (SELECT count(*) FROM jobs WHERE org_id=$1 AND status='OPEN') AS jobs, (SELECT count(*) FROM letters WHERE org_id=$1 AND status='REQUESTED') AS letters,
      (SELECT count(*) FROM exits WHERE org_id=$1 AND status IN ('SUBMITTED','ACCEPTED')) AS exits`, [u.org_id]);
    out.setup = await one(`SELECT (SELECT count(*) FROM employees WHERE org_id=$1) > 1 AS employees,
      EXISTS(SELECT 1 FROM holidays WHERE org_id=$1) AS holidays, EXISTS(SELECT 1 FROM salary_structures WHERE org_id=$1) AS salaries,
      EXISTS(SELECT 1 FROM employees WHERE org_id=$1 AND manager_id IS NOT NULL) AS managers`, [u.org_id]);
  }
  res.json(out);
});

r.get('/notifications', async (req, res) => res.json(await q('SELECT * FROM notifications WHERE employee_id=$1 ORDER BY id DESC LIMIT 30', [req.user.id])));
r.post('/notifications/read', async (req, res) => { await q('UPDATE notifications SET is_read=true WHERE employee_id=$1', [req.user.id]); res.json({ ok: true }); });

/* ---------- Reports ---------- */
const REPORTS = {
  headcount: [['ADMIN', 'HR'], `SELECT coalesce(d.name,'Unassigned') AS department, coalesce(l.name,'Unassigned') AS location, count(*) AS employees
    FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN locations l ON l.id=e.location_id
    WHERE e.org_id=$1 AND e.status<>'EXITED' AND $2::text IS NOT NULL GROUP BY 1,2 ORDER BY 1,2`],
  attendance: [['ADMIN', 'HR'], `SELECT e.emp_code, ${nameSql()} AS employee, count(a.id) FILTER (WHERE a.status='PRESENT') AS present,
    count(a.id) FILTER (WHERE a.status='ABSENT') AS absent, count(a.id) FILTER (WHERE a.status='HALF_DAY') AS half_days,
    count(a.id) FILTER (WHERE a.late_minutes>0) AS late_days,
    coalesce(round(sum(extract(epoch FROM (a.check_out-a.check_in)))/3600, 1),0) AS hours
    FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND to_char(a.work_date,'YYYY-MM')=$2 WHERE e.org_id=$1 AND e.status<>'EXITED' GROUP BY e.id ORDER BY 2`],
  leave: [['ADMIN', 'HR'], `SELECT e.emp_code, ${nameSql()} AS employee, t.name AS leave_type, sum(x.days) AS days
    FROM leave_requests x JOIN employees e ON e.id=x.employee_id JOIN leave_types t ON t.id=x.leave_type_id
    WHERE x.org_id=$1 AND x.status='APPROVED' AND to_char(x.from_date,'YYYY-MM')=$2 GROUP BY e.id, t.name ORDER BY 2`],
  payroll: [['ADMIN', 'PAYROLL'], `SELECT e.emp_code, ${nameSql()} AS employee, s.unpaid_days, s.gross, s.deductions, s.net, p.status
    FROM payslips s JOIN payroll_runs p ON p.id=s.run_id JOIN employees e ON e.id=s.employee_id
    WHERE s.org_id=$1 AND p.year||'-'||lpad(p.month::text,2,'0')=$2 ORDER BY 2`],
  expenses: [['ADMIN', 'HR', 'PAYROLL'], `SELECT e.emp_code, ${nameSql()} AS employee, x.category, x.expense_date, x.amount, x.status
    FROM expenses x JOIN employees e ON e.id=x.employee_id WHERE x.org_id=$1 AND to_char(x.expense_date,'YYYY-MM')=$2 ORDER BY x.expense_date`],
  joiners_and_leavers: [['ADMIN', 'HR'], `SELECT e.emp_code, ${nameSql()} AS employee, e.joining_date, e.exit_date, e.status FROM employees e
    WHERE e.org_id=$1 AND (to_char(e.joining_date,'YYYY-MM')=$2 OR to_char(e.exit_date,'YYYY-MM')=$2) ORDER BY 2`],
};
r.get('/reports/:name', async (req, res) => {
  const report = Object.hasOwn(REPORTS, req.params.name) ? REPORTS[req.params.name] : fail(404, 'No such report');
  if (!report[0].includes(req.user.role)) fail(403, 'You do not have access to this report.');
  const month = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : today(req.user.timezone).slice(0, 7);
  res.json(await q(report[1], [req.user.org_id, month]));
});

r.get('/audit', roles('ADMIN'), async (req, res) => res.json(await q(`SELECT a.id, a.created_at, ${nameSql()} AS who, a.action, a.entity, a.entity_id, a.ip
  FROM audit_log a LEFT JOIN employees e ON e.id=a.actor_id WHERE a.org_id=$1 ORDER BY a.id DESC LIMIT 300`, [req.user.org_id])));

r.get('/settings', roles('ADMIN'), async (req, res) => {
  const o = await one('SELECT name, code, address, currency, timezone, settings FROM orgs WHERE id=$1', [req.user.org_id]);
  res.json({ ...o, ...o.settings, weekOff: (o.settings.weekOff || []).join(',') });
});
r.put('/settings', roles('ADMIN'), async (req, res) => {
  const p = parse({
    name: f.text(100), address: f.optText(300), currency: f.text(3), timezone: f.text(50), weekOff: f.optText(20),
    graceMinutes: f.int(0, 180), pfRate: f.num(0, 30), pfCeiling: f.num(), esiLimit: f.num(), esiEmployee: f.num(0, 20), esiEmployer: f.num(0, 20), ptAmount: f.num(), ptThreshold: f.num(),
  }, req.body);
  const { name, address, currency, timezone, weekOff, ...settings } = p;
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { fail(400, 'Unknown timezone. Example: Asia/Kolkata'); }
  settings.weekOff = [...new Set(String(weekOff || '').split(',').filter(x => /^[0-6]$/.test(x.trim())).map(Number))];
  await q('UPDATE orgs SET name=$2, address=$3, currency=$4, timezone=$5, settings=$6 WHERE id=$1', [req.user.org_id, name, address || null, currency.toUpperCase(), timezone, settings]);
  await audit(req, 'UPDATE', 'settings', req.user.org_id, settings);
  res.json({ ok: true });
});

export default r;
