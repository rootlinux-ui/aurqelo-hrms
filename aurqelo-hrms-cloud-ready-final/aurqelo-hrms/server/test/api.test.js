// End-to-end API tests. Needs an EMPTY PostgreSQL database in DATABASE_URL.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.AUTH_LIMIT = '1000';
const { migrate, pool, q } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { calculate } = await import('../src/routes/payroll.js');
const { defaultSettings } = await import('../src/setup.js');

let base, server;
const call = async (method, path, token, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
};
const ok = async (...args) => { const r = await call(...args); assert.ok(r.status < 300, `${args[0]} ${args[1]} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const denied = async (status, ...args) => { const r = await call(...args); assert.equal(r.status, status, `${args[0]} ${args[1]} → ${r.status} ${JSON.stringify(r.body)}`); };
const login = async (company, employeeId, password) => (await ok('POST', '/auth/login', null, { company, employeeId, password })).token;
// First sign-in: change the temporary password.
const activate = async (company, creds) => {
  const t = await login(company, creds.employeeId, creds.temporaryPassword);
  await denied(403, 'GET', '/dashboard', t);
  return (await ok('POST', '/auth/change-password', t, { currentPassword: creds.temporaryPassword, newPassword: 'NewPass@12345' })).token;
};

test.before(async () => {
  await migrate();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await pool.end(); });

test('payroll calculation', () => {
  const s = { basic: 30000, hra: 12000, special: 6000, other_allowance: 0, other_deduction: 0, tds: 0, pf_applicable: true };
  const full = calculate(s, defaultSettings, 30, 0);
  assert.equal(full.gross, 48000);
  assert.equal(full.deductions, 3000); // 12% of the 25,000 ceiling; above the ESI limit
  assert.equal(calculate(s, defaultSettings, 30, 15).gross, 24000);
  const low = calculate({ ...s, basic: 10000, hra: 4000, special: 2000 }, defaultSettings, 30, 0);
  assert.equal(low.net, 16000 - 1200 - 120);
});

test('full HR journey with permissions', async () => {
  const signup = await ok('POST', '/auth/signup', null, { company: 'Acme', code: 'ACME', firstName: 'Ann', email: 'a@acme.com', password: 'Secret@12345' });
  const admin = signup.token;
  await denied(409, 'POST', '/auth/signup', null, { company: 'Copy', code: 'acme', firstName: 'X', email: 'x@x.com', password: 'Secret@12345' });
  const other = (await ok('POST', '/auth/signup', null, { company: 'Other', code: 'OTHER', firstName: 'Oz', email: 'o@o.com', password: 'Secret@12345' })).token;
  const look = await ok('GET', '/lookups', admin);
  const casual = look.leaveTypes.find(x => x.name === 'Casual Leave').id;

  const add = (token, extra) => ok('POST', '/employees', token, { first_name: extra.emp_code, joining_date: '2024-01-01', ...extra });
  const hrC = await add(admin, { emp_code: 'HR1', role: 'HR' });
  const mgrC = await add(admin, { emp_code: 'MGR1', role: 'MANAGER' });
  const empC = await add(admin, { emp_code: 'E1', manager_id: mgrC.id, bank_account: '1234567890', pan: 'ABCDE1234F' });
  const emp2C = await add(admin, { emp_code: 'E2' });
  const stored = await q('SELECT bank_account FROM employees WHERE id=$1', [empC.id]);
  assert.ok(!stored[0].bank_account.includes('1234567890'), 'bank account is encrypted at rest');

  const lead = await add(admin, { emp_code: 'L1' });
  await add(admin, { emp_code: 'L2', manager_id: lead.id });
  assert.equal((await ok('GET', `/employees/${lead.id}`, admin)).role, 'MANAGER', 'a chosen manager gets approval access');

  const hr = await activate('ACME', hrC), mgr = await activate('ACME', mgrC), emp = await activate('ACME', empC), emp2 = await activate('ACME', emp2C);

  // Access control
  await denied(403, 'POST', '/employees', emp, { emp_code: 'Z', first_name: 'Z', joining_date: '2024-01-01' });
  await denied(403, 'POST', '/employees', hr, { emp_code: 'Z', first_name: 'Z', joining_date: '2024-01-01', role: 'ADMIN' });
  await denied(403, 'POST', `/employees/${signup.employeeId === 'ADMIN' ? look.employees[0].id : 0}/reset-password`, hr);
  await denied(403, 'GET', `/employees/${empC.id}`, emp2);
  await denied(403, 'GET', '/salaries', hr);
  await denied(403, 'GET', '/reports/payroll', mgr);
  await denied(404, 'GET', `/employees/${empC.id}`, other);
  await denied(404, 'PUT', `/employees/${empC.id}`, other, { first_name: 'hacked' });
  await denied(404, 'POST', '/employees', other, { emp_code: 'B1', first_name: 'B', joining_date: '2024-01-01', manager_id: empC.id });
  assert.equal((await ok('GET', `/employees/${empC.id}`, emp)).bank_account, '1234567890');
  assert.equal((await ok('GET', `/employees/${empC.id}`, mgr)).bank_account, undefined);
  assert.equal((await ok('GET', '/employees', mgr)).length, 1);
  await denied(400, 'PUT', `/employees/${mgrC.id}`, admin, { manager_id: empC.id });
  await ok('PUT', `/employees/${empC.id}`, hr, { phone: '999' });
  assert.equal((await ok('GET', `/employees/${empC.id}`, emp)).bank_account, '1234567890', 'editing keeps bank details');

  // Leave: weekly offs are not counted, balances enforced, only the right people approve
  const leave = await ok('POST', '/leave', emp, { leave_type_id: casual, from_date: '2027-03-05', to_date: '2027-03-08', reason: 'Trip', employee_id: emp2C.id });
  assert.equal(leave.days, 3);
  assert.equal(leave.employee_id, empC.id, 'cannot file leave as someone else');
  await denied(409, 'POST', '/leave', emp, { leave_type_id: casual, from_date: '2027-03-08', to_date: '2027-03-09', reason: 'Overlap' });
  await denied(400, 'POST', '/leave', emp, { leave_type_id: casual, from_date: '2027-04-01', to_date: '2027-04-30', reason: 'Too long' });
  await denied(403, 'PATCH', `/leave/${leave.id}`, emp, { action: 'APPROVE' });
  await denied(403, 'PATCH', `/leave/${leave.id}`, emp2, { action: 'APPROVE' });
  await denied(404, 'PATCH', `/leave/${leave.id}`, other, { action: 'APPROVE' });
  assert.equal((await ok('GET', '/approvals', mgr)).leave.length, 1);
  await ok('PATCH', `/leave/${leave.id}`, mgr, { action: 'APPROVE' });
  await denied(409, 'PATCH', `/leave/${leave.id}`, mgr, { action: 'REJECT' });
  assert.equal((await ok('GET', '/leave', emp2)).length, 0);

  // Attendance
  const punch = await ok('POST', '/attendance/punch', emp, {});
  assert.ok(punch.check_in && !punch.check_out);
  assert.ok((await ok('POST', '/attendance/punch', emp, {})).check_out);
  await denied(409, 'POST', '/attendance/punch', emp, {});
  const fix = await ok('POST', '/regularizations', emp, { work_date: '2026-01-05', check_in: '09:30', check_out: '18:30', reason: 'Forgot' });
  await ok('PATCH', `/regularizations/${fix.id}`, mgr, { action: 'APPROVE' });
  assert.equal((await ok('GET', '/attendance?month=2026-01', emp)).length, 1);
  await ok('POST', '/roster', mgr, { employee_id: empC.id, from_date: '2027-05-03', to_date: '2027-05-09', week_off: false });
  await denied(403, 'POST', '/roster', mgr, { employee_id: emp2C.id, from_date: '2027-05-03', to_date: '2027-05-03', week_off: true });

  // Payroll
  const pay = { basic: 20000, hra: 8000, special: 2000, other_allowance: 0, other_deduction: 0, tds: 0, pf_applicable: true };
  await ok('PUT', `/salaries/${empC.id}`, admin, pay);
  const run = await ok('POST', '/payroll', admin, { month: 1, year: 2026 });
  assert.equal(run.employees, 1);
  assert.equal((await ok('GET', '/payslips', emp)).length, 0, 'drafts are hidden from employees');
  await denied(409, 'POST', `/payroll/${run.id}/paid`, admin);
  await ok('POST', `/payroll/${run.id}/approve`, admin);
  assert.equal((await ok('GET', '/payslips', emp))[0].gross, 30000);
  await denied(409, 'POST', '/payroll', admin, { month: 1, year: 2026 });

  // Expense with receipt: only the right people can download it
  const claim = await ok('POST', '/expenses', emp, { category: 'FOOD', amount: 200, expense_date: '2026-01-02', description: 'Dinner', file: { name: 'r.txt', type: 'text/plain', data: Buffer.from('receipt').toString('base64') } });
  await ok('GET', `/files/${claim.file_id}`, mgr);
  await denied(403, 'GET', `/files/${claim.file_id}`, emp2);
  await denied(404, 'GET', `/files/${claim.file_id}`, other);
  await ok('PATCH', `/expenses/${claim.id}`, mgr, { action: 'APPROVE' });
  await ok('POST', `/expenses/${claim.id}/paid`, admin);
  await denied(400, 'POST', '/documents', emp, { title: 'x', category: 'OTHER', file: { name: 'a.html', type: 'text/html', data: 'PGI+' } });

  // Helpdesk, letters, assets
  const ticket = await ok('POST', '/tickets', emp, { category: 'IT', priority: 'NORMAL', subject: 'Wifi', description: 'No signal' });
  await denied(404, 'GET', `/tickets/${ticket.id}`, emp2);
  await ok('POST', `/tickets/${ticket.id}/comments`, hr, { body: 'Looking' });
  await ok('PATCH', `/tickets/${ticket.id}`, hr, { status: 'RESOLVED' });
  const letter = await ok('POST', '/letters', emp, { letter_type: 'SALARY', purpose: 'bank loan' });
  const draft = await ok('GET', `/letters/${letter.id}/draft`, hr);
  assert.match(draft.body, /30000/);
  await ok('POST', `/letters/${letter.id}/issue`, hr, draft);
  const asset = await ok('POST', '/assets', hr, { tag: 'L1', name: 'Laptop', employee_id: empC.id });

  // Recruitment, training, performance
  const job = await ok('POST', '/jobs', hr, { title: 'Chef', positions: 1 });
  const cand = await ok('POST', '/candidates', hr, { job_id: job.id, name: 'Sam' });
  await ok('PATCH', `/candidates/${cand.id}`, hr, { stage: 'INTERVIEW' });
  const course = await ok('POST', '/courses', hr, { title: 'Safety', mandatory: true });
  assert.equal((await ok('POST', '/enrollments', mgr, { course_id: course.id })).assigned, 2);
  await ok('POST', '/reviews/cycle', hr, { period: 'FY26' });
  const review = (await ok('GET', '/reviews?mine=1', emp))[0];
  await ok('PATCH', `/reviews/${review.id}`, emp, { rating: 4, comments: 'Good year' });
  await ok('PATCH', `/reviews/${review.id}`, mgr, { rating: 5, comments: 'Great' });

  // Exit: blocked until assets returned and checklist done, then login stops working
  const exit = await ok('POST', '/exits', emp, { last_working_date: '2099-01-01', reason: 'Moving' });
  await denied(403, 'POST', `/exits/${exit.id}/accept`, mgr);
  await ok('POST', `/exits/${exit.id}/accept`, hr);
  await denied(409, 'POST', `/exits/${exit.id}/complete`, hr);
  await ok('PUT', `/assets/${asset.id}`, hr, { tag: 'L1', name: 'Laptop' });
  for (const t of await ok('GET', '/tasks?kind=OFFBOARDING', hr)) await ok('PATCH', `/tasks/${t.id}`, hr, { done: true });
  await q(`UPDATE exits SET last_working_date=current_date - 1 WHERE id=$1`, [exit.id]);
  await ok('POST', `/exits/${exit.id}/complete`, hr);
  await denied(401, 'GET', '/dashboard', emp);

  // Import, dashboards, reports, settings
  const imported = await ok('POST', '/employees/import', hr, { rows: [{ emp_code: 'I1', first_name: 'Imp', joining_date: '2026-01-01', department: 'Sales' }, { emp_code: 'I2', first_name: 'Bad', joining_date: 'x' }] });
  assert.equal(imported.created.length, 1);
  assert.equal(imported.errors.length, 1);
  for (const t of [admin, hr, mgr, emp2]) await ok('GET', '/dashboard', t);
  const home = await ok('GET', '/dashboard', mgr);
  assert.ok(home.charts.departments.reduce((a, x) => a + x.count, 0) >= 0);
  assert.equal((await ok('GET', '/dashboard', emp2)).charts, undefined, 'employees get no company charts');
  for (const name of ['headcount', 'attendance', 'leave', 'payroll', 'expenses', 'joiners_and_leavers']) await ok('GET', `/reports/${name}?month=2026-01`, admin);
  const settings = await ok('GET', '/settings', admin);
  await ok('PUT', '/settings', admin, { ...settings, weekOff: '0,6' });
  await denied(403, 'GET', '/settings', hr);
  for (const path of ['/directory', '/profile', '/notifications', '/holidays', '/announcements', '/courses', '/documents?kind=policy', '/leave/balances', '/attendance/today', '/roster', '/goals', '/exits']) await ok('GET', path, emp2);
  assert.ok((await ok('GET', '/audit', admin)).length > 10);

  // Lockout after repeated wrong passwords
  for (let i = 0; i < 5; i++) await denied(401, 'POST', '/auth/login', null, { company: 'ACME', employeeId: 'E2', password: 'wrong-password' });
  await denied(423, 'POST', '/auth/login', null, { company: 'ACME', employeeId: 'E2', password: 'NewPass@12345' });
});
