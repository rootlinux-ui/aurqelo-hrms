import { Router } from 'express';
import { q, one, insert, tx } from '../db.js';
import { parse, f, opt, own, fail, audit, roles, nameSql, notify, decrypt } from '../lib.js';

const r = Router();
const pay = roles('ADMIN', 'PAYROLL');
const money = n => Math.round(n * 100) / 100;

// Pure calculation, covered by tests. All amounts are monthly.
export function calculate(s, settings, daysInMonth, unpaidDays) {
  const factor = Math.max(0, daysInMonth - unpaidDays) / daysInMonth;
  const earnings = [['Basic', s.basic], ['House Rent Allowance', s.hra], ['Special Allowance', s.special], ['Other Allowance', s.other_allowance]]
    .map(([name, amount]) => ({ name, amount: money(Number(amount) * factor) })).filter(x => x.amount);
  const gross = money(earnings.reduce((a, x) => a + x.amount, 0));
  const fullGross = Number(s.basic) + Number(s.hra) + Number(s.special) + Number(s.other_allowance);
  const basic = money(Number(s.basic) * factor);
  const deductions = [], employer = [];
  if (s.pf_applicable && basic) {
    const pf = Math.round(Math.min(basic, settings.pfCeiling) * settings.pfRate / 100);
    deductions.push({ name: 'Provident Fund', amount: pf });
    employer.push({ name: 'Provident Fund (employer)', amount: pf });
  }
  if (fullGross <= settings.esiLimit && gross) {
    deductions.push({ name: 'ESI', amount: Math.ceil(gross * settings.esiEmployee / 100) });
    employer.push({ name: 'ESI (employer)', amount: Math.ceil(gross * settings.esiEmployer / 100) });
  }
  if (settings.ptAmount && gross >= settings.ptThreshold && gross) deductions.push({ name: 'Professional Tax', amount: settings.ptAmount });
  if (Number(s.tds) && gross) deductions.push({ name: 'Income Tax (TDS)', amount: Number(s.tds) });
  if (Number(s.other_deduction) && gross) deductions.push({ name: 'Other Deduction', amount: Number(s.other_deduction) });
  const total = money(deductions.reduce((a, x) => a + x.amount, 0));
  return { gross, deductions: total, net: money(Math.max(0, gross - total)), lines: { earnings, deductions, employer } };
}

r.get('/salaries', pay, async (req, res) => res.json(await q(`SELECT e.id AS employee_id, ${nameSql()} AS employee, e.emp_code,
  s.id, s.basic, s.hra, s.special, s.other_allowance, s.other_deduction, s.tds, s.pf_applicable,
  s.basic+s.hra+s.special+s.other_allowance AS monthly_gross
  FROM employees e LEFT JOIN salary_structures s ON s.employee_id=e.id WHERE e.org_id=$1 AND e.status<>'EXITED' ORDER BY employee`, [req.user.org_id])));

r.put('/salaries/:employeeId', pay, async (req, res) => {
  const emp = await own('employees', Number(req.params.employeeId) || 0, req.user.org_id, 'Employee');
  if (emp.id === req.user.id && req.user.role !== 'ADMIN') fail(403, 'You cannot set your own salary.');
  const p = parse({ basic: f.num(), hra: f.num(), special: f.num(), other_allowance: f.num(), other_deduction: f.num(), tds: f.num(), pf_applicable: f.bool() }, req.body);
  const cols = Object.keys(p);
  await q(`INSERT INTO salary_structures(org_id,employee_id,${cols}) VALUES($1,$2,${cols.map((_, i) => '$' + (i + 3))})
    ON CONFLICT(employee_id) DO UPDATE SET ${cols.map(c => `${c}=EXCLUDED.${c}`)}`, [req.user.org_id, emp.id, ...cols.map(c => p[c])]);
  await audit(req, 'SET_SALARY', 'employee', emp.id, p);
  res.json({ ok: true });
});

async function build(db, user, run) {
  const first = `${run.year}-${String(run.month).padStart(2, '0')}-01`;
  const dim = new Date(Date.UTC(run.year, run.month, 0)).getUTCDate();
  const last = `${first.slice(0, 8)}${dim}`;
  const people = await db.q(`SELECT e.joining_date, e.exit_date, e.status, s.* FROM employees e JOIN salary_structures s ON s.employee_id=e.id
    WHERE e.org_id=$1 AND e.joining_date <= $3 AND (e.exit_date IS NULL OR e.exit_date >= $2) AND (e.status<>'EXITED' OR e.exit_date IS NOT NULL)`, [user.org_id, first, last]);
  await db.q('DELETE FROM payslips WHERE run_id=$1', [run.id]);
  for (const s of people) {
    // Unpaid days: approved unpaid leave, days marked absent / half day, and days before joining or after leaving.
    const marked = new Map();
    const leaves = await db.q(`SELECT x.from_date, x.to_date, x.half_day, t.paid FROM leave_requests x JOIN leave_types t ON t.id=x.leave_type_id
      WHERE x.employee_id=$1 AND x.status='APPROVED' AND x.from_date<=$3 AND x.to_date>=$2`, [s.employee_id, first, last]);
    const att = await db.q(`SELECT work_date, status FROM attendance WHERE employee_id=$1 AND work_date BETWEEN $2 AND $3 AND status IN ('ABSENT','HALF_DAY')`, [s.employee_id, first, last]);
    for (const a of att) marked.set(a.work_date, a.status === 'ABSENT' ? 1 : 0.5);
    const holidays = new Set((await db.q('SELECT holiday_date FROM holidays WHERE org_id=$1 AND holiday_date BETWEEN $2 AND $3 AND location_id IS NULL', [user.org_id, first, last])).map(h => h.holiday_date));
    for (const l of leaves) for (let d = 1; d <= dim; d++) {
      const date = `${first.slice(0, 8)}${String(d).padStart(2, '0')}`;
      if (date < l.from_date || date > l.to_date) continue;
      if (l.paid) { if (marked.has(date)) marked.set(date, l.half_day ? Math.max(0, marked.get(date) - 0.5) : 0); }
      else if (!holidays.has(date) && !(user.settings.weekOff || []).includes(new Date(date).getUTCDay())) marked.set(date, l.half_day ? 0.5 : 1);
    }
    for (let d = 1; d <= dim; d++) {
      const date = `${first.slice(0, 8)}${String(d).padStart(2, '0')}`;
      if (date < s.joining_date || (s.exit_date && date > s.exit_date)) marked.set(date, 1);
    }
    const unpaid = [...marked.values()].reduce((a, b) => a + b, 0);
    const slip = calculate(s, user.settings, dim, unpaid);
    await db.insert('payslips', { org_id: user.org_id, run_id: run.id, employee_id: s.employee_id, days_in_month: dim, unpaid_days: unpaid, ...slip });
  }
  return people.length;
}

r.get('/payroll', pay, async (req, res) => res.json(await q(`SELECT p.*, count(s.id) AS employees, coalesce(sum(s.gross),0) AS gross, coalesce(sum(s.net),0) AS net
  FROM payroll_runs p LEFT JOIN payslips s ON s.run_id=p.id WHERE p.org_id=$1 GROUP BY p.id ORDER BY p.year DESC, p.month DESC`, [req.user.org_id])));

r.post('/payroll', pay, async (req, res) => {
  const p = parse({ month: f.int(1, 12), year: f.int(2020, 2100) }, req.body);
  const out = await tx(async db => {
    let run = await db.one('SELECT * FROM payroll_runs WHERE org_id=$1 AND month=$2 AND year=$3 FOR UPDATE', [req.user.org_id, p.month, p.year]);
    if (run && run.status !== 'DRAFT') fail(409, 'Payroll for this month is already approved.');
    run ||= await db.insert('payroll_runs', { ...p, org_id: req.user.org_id });
    return { id: run.id, employees: await build(db, req.user, run) };
  });
  await audit(req, 'CALCULATE', 'payroll', out.id, p);
  res.status(201).json(out);
});

r.get('/payroll/:id', pay, async (req, res) => {
  const run = await own('payroll_runs', Number(req.params.id) || 0, req.user.org_id, 'Payroll');
  const slips = await q(`SELECT s.*, ${nameSql()} AS employee, e.emp_code, e.bank_name, e.ifsc, e.bank_account FROM payslips s
    JOIN employees e ON e.id=s.employee_id WHERE s.run_id=$1 ORDER BY employee`, [run.id]);
  res.json({ run, slips: slips.map(s => ({ ...s, bank_account: decrypt(s.bank_account) })) });
});

r.post('/payroll/:id/:step', pay, async (req, res) => {
  const run = await own('payroll_runs', Number(req.params.id) || 0, req.user.org_id, 'Payroll');
  const flow = { approve: ['DRAFT', 'APPROVED', 'approved_at'], paid: ['APPROVED', 'PAID', 'paid_at'] }[req.params.step] || fail(404, 'Not found');
  const done = await one(`UPDATE payroll_runs SET status=$2, ${flow[2]}=now() WHERE id=$1 AND status=$3 RETURNING *`, [run.id, flow[1], flow[0]]);
  if (!done) fail(409, `Only ${flow[0].toLowerCase()} payroll can be moved to ${flow[1].toLowerCase()}.`);
  if (flow[1] === 'APPROVED') for (const s of await q('SELECT employee_id FROM payslips WHERE run_id=$1', [run.id]))
    await notify(req.user.org_id, s.employee_id, `Your payslip for ${run.month}/${run.year} is ready`, 'payslips');
  await audit(req, req.params.step.toUpperCase(), 'payroll', run.id);
  res.json(done);
});

// Employees only ever see their own approved or paid payslips.
r.get('/payslips', async (req, res) => res.json(await q(`SELECT s.*, p.month, p.year, p.status FROM payslips s JOIN payroll_runs p ON p.id=s.run_id
  WHERE s.employee_id=$1 AND p.status IN ('APPROVED','PAID') ORDER BY p.year DESC, p.month DESC`, [req.user.id])));

export default r;
