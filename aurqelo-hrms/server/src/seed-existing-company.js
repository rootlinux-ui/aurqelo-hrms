// Adds fictional training/demo records to an ALREADY REGISTERED organisation.
// Run only on a test/pilot company. It does not create a second DEMO organisation.
import bcrypt from 'bcryptjs';
import { migrate, pool, one, insert, q } from './db.js';

const companyCode = (process.env.COMPANY_CODE || '').trim().toUpperCase();
if (!companyCode) throw new Error('Set COMPANY_CODE to the company code of the organisation you registered.');
const TEMP_PASSWORD = process.env.SAMPLE_TEMP_PASSWORD || 'ChangeMe@2026';
const hash = await bcrypt.hash(TEMP_PASSWORD, 12);
const today = new Date().toISOString().slice(0, 10);
const year = Number(today.slice(0, 4));

try {
  await migrate();
  const org = await one('SELECT * FROM orgs WHERE code=$1', [companyCode]);
  if (!org) throw new Error(`No organisation found for company code ${companyCode}. Check the code; no data was added.`);
  if (await one("SELECT id FROM employees WHERE org_id=$1 AND emp_code='SMP-HR01'", [org.id])) {
    console.log('Sample dataset already exists for this organisation. No changes made.');
    process.exit(0);
  }
  const getOrCreate = async (table, name, extra={}) => {
    let row = await one(`SELECT * FROM ${table} WHERE org_id=$1 AND name=$2`, [org.id, name]);
    if (!row) row = await insert(table, { org_id: org.id, name, ...extra });
    return row;
  };
  const locations = {};
  for (const [name, code] of [['Head Office','HO'],['Candolim','CAN'],['Ship','SHIP'],['Hyatt Centric','HC'],['Grand Hyatt','GH']]) locations[name] = await getOrCreate('locations', name, {code});
  const departments = {};
  for (const name of ['Human Resources','Information Technology','Finance','Operations','Front Office','Food & Beverage','Housekeeping','Sales','Purchase','Security']) departments[name] = await getOrCreate('departments', name);
  const designations = {};
  for (const name of ['HR Executive','IT Executive','Accountant','Department Manager','Team Leader','Front Office Associate','F&B Associate','Housekeeping Associate','Sales Executive','Purchase Executive','Security Officer']) designations[name] = await getOrCreate('designations', name);
  const shifts = {};
  for (const [name,start_time,end_time] of [['General','09:30','18:30'],['Morning','07:00','16:00'],['Evening','15:00','00:00'],['Night','00:00','09:00']]) {
    shifts[name] = await one('SELECT * FROM shifts WHERE org_id=$1 AND name=$2',[org.id,name]) || await insert('shifts',{org_id:org.id,name,start_time,end_time,break_minutes:60});
  }
  const leaveTypes = await q('SELECT * FROM leave_types WHERE org_id=$1 ORDER BY id',[org.id]);
  const existingAdmin = await one("SELECT * FROM employees WHERE org_id=$1 AND role='ADMIN' ORDER BY id LIMIT 1",[org.id]);
  if (!existingAdmin) throw new Error('No administrator found for this organisation. Create the first company administrator before seeding.');

  const rows = [
    ['SMP-HR01','Nisha','Kapoor','HR','Human Resources','HR Executive','Head Office',32000,existingAdmin.id],
    ['SMP-PY01','Rohan','Shetty','PAYROLL','Finance','Accountant','Head Office',35000,existingAdmin.id],
    ['SMP-MG01','Vikram','Naik','MANAGER','Operations','Department Manager','Candolim',48000,existingAdmin.id],
    ['SMP-IT01','Aarav','Desai','EMPLOYEE','Information Technology','IT Executive','Head Office',30000,existingAdmin.id],
    ['SMP-FO01','Priya','D Souza','EMPLOYEE','Front Office','Front Office Associate','Candolim',22000,null],
    ['SMP-FB01','Kabir','Shah','EMPLOYEE','Food & Beverage','F&B Associate','Ship',20000,null],
    ['SMP-HK01','Meera','Iyer','EMPLOYEE','Housekeeping','Housekeeping Associate','Hyatt Centric',19000,null],
    ['SMP-SA01','Ananya','Sen','EMPLOYEE','Sales','Sales Executive','Head Office',28000,null],
    ['SMP-PU01','Dev','Malhotra','EMPLOYEE','Purchase','Purchase Executive','Grand Hyatt',26000,null],
    ['SMP-SE01','Joel','Fernandes','EMPLOYEE','Security','Security Officer','Ship',21000,null],
    ['SMP-FO02','Fatima','Khan','EMPLOYEE','Front Office','Front Office Associate','Candolim',22500,null],
    ['SMP-FB02','Sahil','Gaonkar','EMPLOYEE','Food & Beverage','F&B Associate','Hyatt Centric',20500,null],
    ['SMP-EX01','Tara','Pinto','EMPLOYEE','Operations','Team Leader','Grand Hyatt',29000,null],
  ];
  const people = {};
  for (const [code,first,last,role,dept,designation,location,basic,manager] of rows) {
    const isManager = code==='SMP-MG01';
    const e = await insert('employees', {org_id:org.id,emp_code:code,first_name:first,last_name:last,email:`${code.toLowerCase()}@example.test`,phone:'9000000000',joining_date:`${year-1}-04-01`,status:'ACTIVE',emp_type:'FULL_TIME',location_id:locations[location].id,department_id:departments[dept].id,designation_id:designations[designation].id,shift_id:shifts[isManager?'General':(code==='SMP-FO01'||code==='SMP-FO02'?'Morning':code==='SMP-FB01'||code==='SMP-FB02'?'Evening':'General')].id,manager_id:manager ?? (isManager?existingAdmin.id:null),role,password_hash:hash,must_change:true});
    people[code]=e;
    await insert('salary_structures',{org_id:org.id,employee_id:e.id,basic,hra:Math.round(basic*.4),special:Math.round(basic*.2),other_allowance:1000,other_deduction:0,tds:0,pf_applicable:true});
  }
  // Link team members to their sample manager after the manager record exists.
  for (const code of ['SMP-FO01','SMP-FB01','SMP-HK01','SMP-SA01','SMP-PU01','SMP-SE01','SMP-FO02','SMP-FB02','SMP-EX01']) await q('UPDATE employees SET manager_id=$1 WHERE id=$2',[people['SMP-MG01'].id,people[code].id]);

  const approver = people['SMP-HR01'];
  if (leaveTypes.length) {
    await insert('leave_requests',{org_id:org.id,employee_id:people['SMP-FO01'].id,leave_type_id:leaveTypes[0].id,from_date:`${year}-12-22`,to_date:`${year}-12-23`,days:2,reason:'Sample leave request for workflow testing',status:'PENDING',approver_id:approver.id});
  }
  await insert('expenses',{org_id:org.id,employee_id:people['SMP-IT01'].id,category:'TRAVEL',amount:650,expense_date:today,description:'Sample local travel reimbursement claim',status:'PENDING',approver_id:approver.id});
  await insert('tickets',{org_id:org.id,employee_id:people['SMP-FO01'].id,category:'IT',subject:'Sample laptop support request',description:'Demo ticket to test employee helpdesk and assignment workflow.',priority:'NORMAL',status:'OPEN',assigned_to:people['SMP-IT01'].id});
  await insert('assets',{org_id:org.id,tag:'SMP-LT-001',name:'Sample business laptop',category:'Laptop',serial_no:'SAMPLE-NOT-REAL',status:'ASSIGNED',employee_id:people['SMP-IT01'].id,assigned_on:today});
  const job = await insert('jobs',{org_id:org.id,title:'Front Office Associate - Sample Vacancy',department_id:departments['Front Office'].id,location_id:locations.Candolim.id,positions:2,description:'Fictional vacancy for recruitment workflow testing.',status:'OPEN'});
  for (const [name,stage] of [['Karan Verma','APPLIED'],['Sana Shaikh','INTERVIEW'],['John Pereira','OFFER']]) await insert('candidates',{org_id:org.id,job_id:job.id,name,email:'candidate@example.test',phone:'9000000000',stage,notes:'Fictional sample candidate'});
  await insert('exits',{org_id:org.id,employee_id:people['SMP-EX01'].id,resignation_date:today,last_working_date:`${year}-12-31`,reason:'Sample resignation record for offboarding workflow testing',status:'SUBMITTED'});
  for (const [kind,title,owner,employee] of [
    ['ONBOARDING','Complete joining documentation','HR',people['SMP-FO01']],['ONBOARDING','Complete IT asset handover','IT',people['SMP-FO01']],['ONBOARDING','Complete induction training','HR',people['SMP-FO01']],
    ['OFFBOARDING','Recover access card and company assets','IT',people['SMP-EX01']],['OFFBOARDING','Complete final settlement checklist','Payroll',people['SMP-EX01']]
  ]) await insert('tasks',{org_id:org.id,employee_id:employee.id,kind,title,owner,due_date:today});
  const course = await insert('courses',{org_id:org.id,title:'Workplace Safety and Fire Evacuation',description:'Sample mandatory training course.',mandatory:true});
  await insert('enrollments',{org_id:org.id,course_id:course.id,employee_id:people['SMP-FO01'].id,status:'ASSIGNED'});
  await insert('goals',{org_id:org.id,employee_id:people['SMP-FO01'].id,period:`FY ${year}-${String((year+1)%100).padStart(2,'0')}`,title:'Improve guest service quality',description:'Sample performance goal.',progress:35});
  await insert('reviews',{org_id:org.id,employee_id:people['SMP-FO01'].id,period:`FY ${year}-${String((year+1)%100).padStart(2,'0')}`,status:'SELF_PENDING'});
  await insert('announcements',{org_id:org.id,title:'Welcome to AURQELO HRMS',body:'This is fictional sample content. Use the portal to test attendance, leave, payroll, expenses and employee services.',pinned:true});
  await insert('holidays',{org_id:org.id,name:'Sample Company Holiday',holiday_date:`${year}-12-25`});
  // Sample attendance for the last 14 days, skipping Sundays.
  for (let offset=1;offset<=14;offset++) {
    const d=new Date(Date.now()-offset*86400000); const dow=d.getUTCDay(); if(dow===0) continue;
    const day=d.toISOString().slice(0,10);
    for (const code of ['SMP-MG01','SMP-IT01','SMP-FO01','SMP-FB01','SMP-HK01','SMP-SA01']) {
      const start = new Date(`${day}T09:30:00+05:30`); const end = new Date(`${day}T18:30:00+05:30`);
      await q(`INSERT INTO attendance(org_id,employee_id,work_date,check_in,check_out,late_minutes,source,remarks) VALUES($1,$2,$3,$4,$5,$6,'SAMPLE','Fictional sample attendance') ON CONFLICT(employee_id,work_date) DO NOTHING`,[org.id,people[code].id,day,start.toISOString(),end.toISOString(),offset%5===0?12:0]);
    }
  }
  console.log(`Sample data added to ${org.name} (${companyCode}).`);
  console.log(`Sample employee IDs: ${rows.map(r=>r[0]).join(', ')}`);
  console.log(`Temporary password for all SMP-* accounts: ${TEMP_PASSWORD} (must change at first login).`);
  console.log('No payslips were fabricated. Set up payroll settings, then calculate a draft payroll run in the Payroll module to generate payslips.');
} finally {
  await pool.end();
}
