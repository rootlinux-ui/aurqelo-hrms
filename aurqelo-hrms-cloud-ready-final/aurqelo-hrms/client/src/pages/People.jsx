import React, { useState } from 'react';
import { Plus, Upload, Phone, Mail } from 'lucide-react';
import { Avatar } from '../brand.jsx';
import { api, post, put, patch, saveBlob } from '../api.js';
import { Page, Card, Table, Tabs, Modal, FormButton, Action, Badge, Empty, useApp, useData, date, label } from '../ui.jsx';

export function employeeFields(lookups, { isNew, admin }) {
  return [
    { section: 'Basic details' },
    ...(isNew ? [{ name: 'emp_code', label: 'Employee ID', required: true, hint: 'Used to sign in, e.g. EMP010' }] : []),
    { name: 'first_name', label: 'First name', required: true }, { name: 'last_name', label: 'Last name' },
    { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' },
    { name: 'dob', label: 'Date of birth', type: 'date' }, { name: 'gender', label: 'Gender', type: 'select', options: ['Female', 'Male', 'Other'].map(x => ({ id: x, name: x })) },
    { section: 'Job' },
    { name: 'joining_date', label: 'Joining date', type: 'date', required: true },
    { name: 'emp_type', label: 'Employment type', type: 'select', options: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN'] },
    { name: 'status', label: 'Status', type: 'select', options: ['ACTIVE', 'PROBATION', 'NOTICE'] },
    { name: 'role', label: 'Portal access', type: 'select', options: admin ? ['EMPLOYEE', 'MANAGER', 'HR', 'PAYROLL', 'ADMIN'] : ['EMPLOYEE', 'MANAGER'], hint: 'Employee sees only their own records.' },
    { name: 'department_id', label: 'Department', type: 'select', options: lookups.departments },
    { name: 'designation_id', label: 'Designation', type: 'select', options: lookups.designations },
    { name: 'location_id', label: 'Location', type: 'select', options: lookups.locations },
    { name: 'shift_id', label: 'Usual shift', type: 'select', options: lookups.shifts },
    { name: 'manager_id', label: 'Reports to', type: 'select', options: lookups.employees, hint: 'This person approves their leave and claims.' },
    { section: 'Personal, bank & emergency' },
    { name: 'address', label: 'Address', full: true },
    { name: 'emergency_name', label: 'Emergency contact' }, { name: 'emergency_phone', label: 'Emergency phone' },
    { name: 'bank_name', label: 'Bank name' }, { name: 'bank_account', label: 'Bank account number' },
    { name: 'ifsc', label: 'IFSC code' }, { name: 'pan', label: 'PAN' }, { name: 'uan', label: 'UAN (PF number)' },
  ];
}
const selfNames = ['phone', 'email', 'address', 'emergency_name', 'emergency_phone', 'bank_name', 'bank_account', 'ifsc', 'pan'];
const Facts = ({ items }) => <div className="facts">{items.map(([k, v]) => <div key={k}><small>{k}</small><b>{v || '—'}</b></div>)}</div>;

function ProfileView({ p }) {
  return (<>
    <Card title="Job"><Facts items={[['Employee ID', p.emp_code], ['Status', label(p.status)], ['Designation', p.designation], ['Department', p.department], ['Location', p.location], ['Reports to', p.manager], ['Shift', p.shift], ['Joined', date(p.joining_date)], ['Type', label(p.emp_type)]]} /></Card>
    <Card title="Contact"><Facts items={[['Email', p.email], ['Phone', p.phone], ['Address', p.address], ['Date of birth', p.dob && date(p.dob)], ['Emergency contact', p.emergency_name], ['Emergency phone', p.emergency_phone]]} /></Card>
    {p.bank_account !== undefined && <Card title="Bank & statutory"><Facts items={[['Bank', p.bank_name], ['Account number', p.bank_account], ['IFSC', p.ifsc], ['PAN', p.pan], ['UAN', p.uan]]} /></Card>}
  </>);
}

function MyTasks() {
  const on = useData('/tasks?mine=1&kind=ONBOARDING'), off = useData('/tasks?mine=1&kind=OFFBOARDING');
  const tasks = [...(on.data || []), ...(off.data || [])];
  if (!tasks.some(t => !t.done)) return null;
  return (<Card title="My checklist">
    {tasks.map(t => <label className="check" key={t.id} style={{ margin: '8px 0' }}>
      <input type="checkbox" checked={t.done} disabled={t.owner !== 'EMPLOYEE'} onChange={e => patch('/tasks/' + t.id, { done: e.target.checked }).then(() => { on.reload(); off.reload(); })} />
      {t.title} {t.owner !== 'EMPLOYEE' && <small>(handled by {t.owner === 'IT' || t.owner === 'HR' ? t.owner : label(t.owner)})</small>}
    </label>)}
  </Card>);
}

export function Profile() {
  const { data: p, reload, error } = useData('/profile');
  const fields = employeeFields({}, {}).filter(f => selfNames.includes(f.name));
  return (<Page title="My profile" help="Keep your contact, bank and emergency details up to date. Ask HR to change job details."
    actions={p && <FormButton text="Edit my details" fields={fields} initial={p} submit={b => put('/profile', b)} done={reload} />}>
    {error && <div className="alert">{error}</div>}
    <MyTasks />
    {p && <ProfileView p={p} />}
  </Page>);
}

export function Directory() {
  const { data, error } = useData('/directory');
  const [q, setQ] = useState('');
  const shown = (data || []).filter(p => `${p.name} ${p.designation} ${p.department} ${p.location}`.toLowerCase().includes(q.toLowerCase()));
  return (<Page title="People directory" help="Find a colleague's phone, email and team.">
    <input className="wide-search" placeholder="Search by name, role, department or location" value={q} onChange={e => setQ(e.target.value)} />
    {error && <div className="alert">{error}</div>}
    {data && !shown.length && <Card><Empty text="No matches." /></Card>}
    <div className="people">{shown.map(p => <article key={p.id}>
      <Avatar name={p.name} size={64} />
      <h3>{p.name}</h3><p>{p.designation || 'Team member'}</p>
      <span className="badge">{p.department || p.location}</span>
      <div className="row">
        {p.phone && <a className="icon" href={'tel:' + p.phone} title={p.phone} aria-label={'Call ' + p.name}><Phone size={17} /></a>}
        {p.email && <a className="icon" href={'mailto:' + p.email} title={p.email} aria-label={'Email ' + p.name}><Mail size={17} /></a>}
      </div>
      <small>{p.manager ? 'Reports to ' + p.manager : p.location}</small>
    </article>)}</div>
  </Page>);
}

function Credentials({ list, close }) {
  const { user } = useApp();
  const text = list.map(c => `Company code: ${user.companyCode}  Employee ID: ${c.employeeId}  Temporary password: ${c.temporaryPassword}`).join('\n');
  return (<Modal title="Share these sign-in details" close={close}>
    <div className="note">These temporary passwords are shown <b>only once</b>. Copy or download them now.</div>
    <pre style={{ whiteSpace: 'pre-wrap' }}>{text}</pre>
    <div className="form-actions"><button className="btn ghost" onClick={() => saveBlob(new Blob([text]), 'sign-in-details.txt')}>Download</button><button className="btn" onClick={close}>I have saved them</button></div>
  </Modal>);
}

// Minimal CSV reader that understands quoted cells.
export function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.replace(/\r$/, ''));
  const [head, ...body] = rows.filter(r => r.some(x => x.trim()));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.replace('﻿', '').trim(), (r[i] || '').trim()])));
}
const TEMPLATE = 'emp_code,first_name,last_name,joining_date,email,phone,department,designation,location,shift\nEMP100,Sample,Person,2026-01-15,sample@example.com,9000000000,Operations,Executive,Head Office,General\n';

function Import({ done, close }) {
  const [result, setResult] = useState(null), [busy, setBusy] = useState(false), { toast } = useApp();
  const upload = async file => {
    setBusy(true);
    try { setResult(await post('/employees/import', { rows: parseCsv(await file.text()) })); done(); } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  };
  if (result?.created.length && !result.errors.length) return <Credentials list={result.created} close={close} />;
  return (<Modal title="Add many employees from Excel" close={close}>
    <div className="note">1. Download the template and fill one row per person.<br />2. In Excel choose <b>Save As → CSV</b>.<br />3. Upload it here. Dates look like 2026-01-15.</div>
    <button className="btn ghost" onClick={() => saveBlob(new Blob([TEMPLATE], { type: 'text/csv' }), 'employees-template.csv')}>Download template</button>
    <p style={{ margin: '14px 0 6px' }}><input type="file" accept=".csv" disabled={busy} onChange={e => e.target.files[0] && upload(e.target.files[0])} /></p>
    {result && <>{result.errors.map(e => <div className="alert" key={e.line}>Line {e.line}: {e.error}</div>)}
      {result.created.length > 0 && <><p>{result.created.length} added. Save their sign-in details:</p><button className="btn" onClick={() => saveBlob(new Blob([result.created.map(c => `${c.employeeId}\t${c.temporaryPassword}`).join('\n')]), 'sign-in-details.txt')}>Download sign-in details</button></>}</>}
  </Modal>);
}

export function People({ lookups, reloadLookups }) {
  const { user, toast } = useApp();
  const { data, error, reload } = useData('/employees');
  const [view, setView] = useState(null), [creds, setCreds] = useState(null), [importing, setImporting] = useState(false);
  const admin = user.role === 'ADMIN';
  const refresh = () => { reload(); reloadLookups(); };
  const open = async id => { try { setView(await api('/employees/' + id)); } catch (e) { toast(e.message, true); } };
  return (<Page title="Employees" help="Add people, edit their job details and give them sign-in access."
    actions={<><button className="btn ghost" onClick={() => setImporting(true)}><Upload size={15} /> Import from Excel</button>
      <FormButton wide text="Add employee" icon={<Plus size={15} />} fields={[...employeeFields(lookups, { isNew: true, admin }), { name: 'onboarding', label: 'Create a joining checklist', type: 'checkbox', value: true }]}
        submit={async b => setCreds([await post('/employees', b)])} done={refresh} /></>}>
    <Card><Table rows={data} error={error} exportName="employees" columns={[{ key: 'emp_code', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'designation', label: 'Designation' }, { key: 'department', label: 'Department' }, { key: 'location', label: 'Location' }, { key: 'manager', label: 'Reports to' }, { key: 'role', label: 'Access', render: r => label(r.role) }, { key: 'status', label: 'Status', type: 'badge' }]}
      actions={r => <button className="btn small ghost" onClick={() => open(r.id)}>Open</button>} /></Card>
    {view && <Modal wide title={`${view.name} (${view.emp_code})`} close={() => setView(null)}>
      <div className="row" style={{ marginBottom: 12 }}>
        <Badge value={view.status} />
        <FormButton wide className="btn small" text="Edit" title="Edit employee" fields={employeeFields({ ...lookups, employees: lookups.employees.filter(e => e.id !== view.id) }, { admin }).filter(f => !(f.name === 'role' && view.id === user.id) && !(f.name === 'role' && !admin && !['EMPLOYEE', 'MANAGER'].includes(view.role)))}
          initial={view} submit={b => put('/employees/' + view.id, b)} done={() => { refresh(); open(view.id); }} />
        {view.id !== user.id && <button className="btn small ghost" onClick={async () => {
          if (!confirm('Reset password? The old one will stop working.')) return;
          try { setCreds([await post(`/employees/${view.id}/reset-password`)]); setView(null); } catch (e) { toast(e.message, true); }
        }}>Reset password</button>}
      </div>
      <ProfileView p={view} />
    </Modal>}
    {creds && <Credentials list={creds} close={() => setCreds(null)} />}
    {importing && <Import done={refresh} close={() => setImporting(false)} />}
  </Page>);
}

export function Onboarding({ lookups }) {
  const { data, error, reload } = useData('/tasks?kind=ONBOARDING');
  const [tab, setTab] = useState('open');
  const people = [...new Set((data || []).map(t => t.employee_id))].map(id => data.filter(t => t.employee_id === id))
    .filter(list => (tab === 'open') === list.some(t => !t.done));
  return (<Page title="Onboarding" help="A joining checklist is created for every new employee. Tick each item when it is finished."
    actions={<FormButton text="Add task" fields={[{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.employees, required: true }, { name: 'title', label: 'Task', required: true }, { name: 'owner', label: 'Who does it', type: 'select', options: ['HR', 'IT', 'ADMIN', 'FINANCE', 'EMPLOYEE'], required: true }, { name: 'due_date', label: 'Due date', type: 'date' }]}
      submit={b => post('/tasks', { ...b, kind: 'ONBOARDING' })} done={reload} />}>
    <Tabs items={[['open', 'In progress'], ['done', 'Completed']]} value={tab} onChange={setTab} />
    {error && <div className="alert">{error}</div>}
    {data && !people.length && <Empty />}
    <div className="cols">{people.map(list => <Card key={list[0].employee_id} title={list[0].employee} extra={<small>{list.filter(t => t.done).length} of {list.length} done</small>}>
      <div className="bar"><i style={{ width: (list.filter(t => t.done).length / list.length) * 100 + '%' }} /></div>
      {list.map(t => <label className="check" key={t.id} style={{ margin: '10px 0 0' }}><input type="checkbox" checked={t.done} onChange={e => patch('/tasks/' + t.id, { done: e.target.checked }).then(reload)} />{t.title} <small>· {t.owner}</small></label>)}
    </Card>)}</div>
  </Page>);
}

export function Exits({ mine, lookups }) {
  const { user } = useApp();
  const exits = useData('/exits' + (mine ? '?mine=1' : ''));
  const tasks = useData(mine ? null : '/tasks?kind=OFFBOARDING');
  const reload = () => { exits.reload(); tasks.reload(); };
  const fields = [...(mine ? [] : [{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.employees, required: true, full: true }]),
    { name: 'last_working_date', label: 'Last working date', type: 'date', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }];
  const open = exits.data?.some(x => ['SUBMITTED', 'ACCEPTED'].includes(x.status));
  return (<Page title={mine ? 'Resignation' : 'Exits & clearance'} help={mine ? 'Submit your resignation and follow its progress.' : 'Accept resignations, finish clearance, then close the exit. Closing it switches off the login.'}
    actions={!(mine && open) && <FormButton className={mine ? 'btn ghost' : 'btn'} text={mine ? 'Submit resignation' : 'Start an exit'} fields={fields} submit={b => post('/exits', b)} done={reload} />}>
    <Card><Table rows={exits.data} error={exits.error} empty="No resignations." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'resignation_date', label: 'Submitted', type: 'date' }, { key: 'last_working_date', label: 'Last day', type: 'date' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', type: 'badge' },
      ...(mine ? [] : [{ key: 'open_tasks', label: 'Open tasks' }, { key: 'assets_held', label: 'Assets to return' }])]}
      actions={x => <>
        {x.status === 'SUBMITTED' && x.employee_id === user.id && <Action text="Withdraw" run={() => post(`/exits/${x.id}/withdraw`)} done={reload} />}
        {!mine && x.status === 'SUBMITTED' && <Action text="Accept" run={() => post(`/exits/${x.id}/accept`)} done={reload} />}
        {!mine && x.status === 'ACCEPTED' && <Action text="Close exit" confirm="Close this exit? The person will no longer be able to sign in." run={() => post(`/exits/${x.id}/complete`)} done={reload} />}
        {!mine && <FormButton className="btn small ghost" text="Interview notes" fields={[{ name: 'interview_notes', label: 'Exit interview notes (only HR can see)', type: 'textarea', rows: 6 }]} initial={x} submit={b => put(`/exits/${x.id}/notes`, b)} done={reload} />}
      </>} /></Card>
    {!mine && tasks.data?.length > 0 && <Card title="Clearance checklist"><Table rows={tasks.data} columns={[{ key: 'employee', label: 'Employee' }, { key: 'title', label: 'Task' }, { key: 'owner', label: 'Team' }, { key: 'done', label: 'Done', render: t => <input type="checkbox" style={{ width: 'auto' }} checked={t.done} onChange={e => patch('/tasks/' + t.id, { done: e.target.checked }).then(reload)} /> }]} /></Card>}
  </Page>);
}
