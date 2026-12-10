import bcrypt from 'bcryptjs';
import { tx } from './db.js';
import { today, fail } from './lib.js';

export const defaultSettings = {
  weekOff: [0], graceMinutes: 10,
  pfRate: 12, pfCeiling: 25000, esiLimit: 21000, esiEmployee: 0.75, esiEmployer: 3.25,
  ptAmount: 0, ptThreshold: 0,
};

// Creates a new company with sensible starting data and its first administrator.
export async function createCompany({ company, code, firstName, lastName, email, password, mustChange = false, timezone = 'Asia/Kolkata', currency = 'INR' }) {
  return tx(async db => {
    if (await db.one('SELECT 1 FROM orgs WHERE code=$1', [code])) fail(409, 'That company code is already taken');
    const org = await db.insert('orgs', { name: company, code, timezone, currency, settings: defaultSettings });
    const org_id = org.id;
    const location = await db.insert('locations', { org_id, name: 'Head Office', code: 'HO' });
    let hrDept;
    for (const name of ['Human Resources', 'Information Technology', 'Finance', 'Operations', 'Sales']) {
      const d = await db.insert('departments', { org_id, name });
      hrDept ??= d;
    }
    for (const name of ['Executive', 'Team Lead', 'Manager']) await db.insert('designations', { org_id, name });
    const shift = await db.insert('shifts', { org_id, name: 'General', start_time: '09:30', end_time: '18:30' });
    for (const [name, annual_quota, paid] of [['Casual Leave', 7, true], ['Sick Leave', 7, true], ['Earned Leave', 15, true], ['Loss of Pay', 0, false]])
      await db.insert('leave_types', { org_id, name, annual_quota, paid });
    const admin = await db.insert('employees', {
      org_id, emp_code: 'ADMIN', first_name: firstName, last_name: lastName, email, role: 'ADMIN',
      joining_date: `${today(timezone).slice(0, 4)}-01-01`, location_id: location.id, department_id: hrDept.id, shift_id: shift.id,
      password_hash: await bcrypt.hash(password, 12), must_change: mustChange,
    });
    return { org, admin };
  });
}
