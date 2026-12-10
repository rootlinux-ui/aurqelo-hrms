// Demo company with sample people. For trying the product only — never run on a live system.
import bcrypt from 'bcryptjs';
import { migrate, pool, one, insert, q } from './db.js';
import { createCompany } from './setup.js';
import { today, eachDay } from './lib.js';

const PASSWORD = 'Demo@12345';
await migrate();
if (await one(`SELECT 1 FROM orgs WHERE code='DEMO'`)) { console.log('Demo company already exists.'); await pool.end(); process.exit(0); }

const { org, admin } = await createCompany({ company: 'Demo Hotels Pvt Ltd', code: 'DEMO', firstName: 'Asha', lastName: 'Menon', email: 'asha@example.com', password: PASSWORD });
const org_id = org.id, date = today(org.timezone), year = +date.slice(0, 4);
const dept = Object.fromEntries((await q('SELECT * FROM departments WHERE org_id=$1', [org_id])).map(d => [d.name, d.id]));
const desig = Object.fromEntries((await q('SELECT * FROM designations WHERE org_id=$1', [org_id])).map(d => [d.name, d.id]));
const shift = await one('SELECT id FROM shifts WHERE org_id=$1', [org_id]);
const loc = await one('SELECT id FROM locations WHERE org_id=$1', [org_id]);
const branch = await insert('locations', { org_id, name: 'Beach Resort', code: 'BR' });
const hash = await bcrypt.hash(PASSWORD, 12);
const person = async (emp_code, first_name, last_name, role, department, designation, manager_id, basic, location_id = loc.id) => {
  const e = await insert('employees', { org_id, emp_code, first_name, last_name, role, manager_id, location_id, department_id: dept[department],
    designation_id: desig[designation], shift_id: shift.id, joining_date: `${year - 2}-04-01`, email: `${first_name.toLowerCase()}@example.com`,
    phone: '90000 000' + emp_code.slice(-2), password_hash: hash, must_change: false });
  await insert('salary_structures', { org_id, employee_id: e.id, basic, hra: basic * 0.4, special: basic * 0.2 });
  return e;
};
const hr = await person('HR001', 'Neha', 'Kapoor', 'HR', 'Human Resources', 'Manager', admin.id, 30000);
await person('PAY001', 'Rohan', 'Shetty', 'PAYROLL', 'Finance', 'Manager', admin.id, 28000);
const mgr = await person('MGR001', 'Vikram', 'Naik', 'MANAGER', 'Operations', 'Manager', admin.id, 40000, branch.id);
const emp = await person('EMP001', 'Priya', 'Dsouza', 'EMPLOYEE', 'Operations', 'Executive', mgr.id, 18000, branch.id);
const emp2 = await person('EMP002', 'Arjun', 'Rao', 'EMPLOYEE', 'Operations', 'Executive', mgr.id, 12000, branch.id);
const emp3 = await person('EMP003', 'Meera', 'Iyer', 'EMPLOYEE', 'Sales', 'Team Lead', hr.id, 22000);
const others = [];
for (const [i, [first, last, department]] of [['Sahil', 'Gaonkar', 'Operations'], ['Fatima', 'Khan', 'Sales'], ['Joel', 'Fernandes', 'Operations'], ['Ananya', 'Sen', 'Information Technology'], ['Dev', 'Malhotra', 'Information Technology'], ['Lara', 'Pinto', 'Finance']].entries())
  others.push(await person(`EMP0${i + 20}`, first, last, 'EMPLOYEE', department, 'Executive', i < 3 ? mgr.id : hr.id, 16000 + i * 1000));

for (const [name, d] of [['Republic Day', `${year + 1}-01-26`], ['Christmas', `${year}-12-25`], ['Goa Liberation Day', `${year}-12-19`]])
  await insert('holidays', { org_id, name, holiday_date: d });
const types = await q('SELECT * FROM leave_types WHERE org_id=$1 ORDER BY id', [org_id]);
await insert('leave_requests', { org_id, employee_id: emp.id, leave_type_id: types[0].id, from_date: `${year}-12-28`, to_date: `${year}-12-29`, days: 2, reason: 'Family function' });
await insert('expenses', { org_id, employee_id: emp2.id, category: 'TRAVEL', amount: 850, expense_date: date, description: 'Cab to the resort for a late shift' });
await insert('tickets', { org_id, employee_id: emp3.id, category: 'IT', subject: 'Laptop keyboard not working', description: 'Several keys stopped working this morning.', priority: 'HIGH' });
await insert('announcements', { org_id, title: 'Welcome to your new HR portal', body: 'Mark attendance, apply for leave and download payslips from one place.', pinned: true });
await insert('assets', { org_id, tag: 'LT-001', name: 'Dell Latitude laptop', category: 'Laptop', status: 'ASSIGNED', employee_id: emp.id, assigned_on: date });
const job = await insert('jobs', { org_id, title: 'Front Office Associate', department_id: dept.Operations, location_id: branch.id, positions: 2 });
for (const [name, stage] of [['Karan Verma', 'APPLIED'], ['Sana Shaikh', 'INTERVIEW'], ['John Pereira', 'OFFER']]) await insert('candidates', { org_id, job_id: job.id, name, stage });
const course = await insert('courses', { org_id, title: 'Fire safety and evacuation', description: 'Yearly mandatory training.', mandatory: true });
await insert('enrollments', { org_id, course_id: course.id, employee_id: emp.id });
await insert('reviews', { org_id, employee_id: emp.id, period: `FY ${year}-${(year + 1) % 100}` });
await insert('goals', { org_id, employee_id: emp.id, period: `FY ${year}-${(year + 1) % 100}`, title: 'Guest satisfaction score above 4.5', progress: 60 });
const past = eachDay(new Date(Date.parse(date) - 24 * 86400000).toISOString().slice(0, 10), date).slice(0, -1).filter(d => new Date(d).getUTCDay() !== 0);
for (const [n, d] of past.entries()) for (const [i, e] of [admin, hr, mgr, emp, emp2, emp3, ...others].entries()) {
  if ((n * 3 + i * 5) % 17 === 0) continue; // a few days off, so the charts look real
  const late = (n + i * 2) % 7 === 0 ? 15 + ((n * i) % 20) : 0;
  const at = minutes => new Date(Date.parse(`${d}T04:00:00Z`) + minutes * 60000).toISOString();
  await insert('attendance', { org_id, employee_id: e.id, work_date: d, check_in: at(late), check_out: at(545), late_minutes: late, source: 'DEMO' });
}
for (const e of others.slice(0, 5)) await insert('attendance', { org_id, employee_id: e.id, work_date: date, check_in: `${date}T04:00:00Z`, source: 'DEMO' });

console.log(`Demo ready. Company code DEMO, password ${PASSWORD}. IDs: ADMIN, HR001, PAY001, MGR001, EMP001.`);
await pool.end();
