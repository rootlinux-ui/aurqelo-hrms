import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { post, put, del } from '../api.js';
import { Page, Card, Table, Tabs, Form, FormButton, Action, useApp, useData, dateTime, thisMonth, label } from '../ui.jsx';

export function Setup({ lookups, reloadLookups }) {
  const { user } = useApp();
  const tabs = [['departments', 'Departments'], ['designations', 'Designations'], ['locations', 'Locations'], ['shifts', 'Shifts'], ['holidays', 'Holidays'], ['leave-types', 'Leave types'], ...(user.role === 'ADMIN' ? [['settings', 'Settings']] : [])];
  const [tab, setTab] = useState('departments');
  const name = { name: 'name', label: 'Name', required: true, full: true };
  const config = {
    departments: [[name], [['name', 'Name']]],
    designations: [[name], [['name', 'Name']]],
    locations: [[name, { name: 'code', label: 'Short code' }, { name: 'address', label: 'Address' }], [['name', 'Name'], ['code', 'Code'], ['address', 'Address']]],
    shifts: [[name, { name: 'start_time', label: 'Starts', type: 'time', required: true }, { name: 'end_time', label: 'Ends', type: 'time', required: true }, { name: 'break_minutes', label: 'Break (minutes)', type: 'number', value: 60, required: true }], [['name', 'Name'], ['start_time', 'Starts'], ['end_time', 'Ends'], ['break_minutes', 'Break (min)']]],
    holidays: [[name, { name: 'holiday_date', label: 'Date', type: 'date', required: true }, { name: 'location_id', label: 'Only at location', type: 'select', options: lookups.locations, empty: 'All locations' }], [['holiday_date', 'Date', 'date'], ['name', 'Holiday']]],
    'leave-types': [[name, { name: 'annual_quota', label: 'Days per year', type: 'number', min: 0, required: true }, { name: 'paid', label: 'Paid leave (unpaid types reduce salary)', type: 'checkbox', value: true }], [['name', 'Name'], ['annual_quota', 'Days per year'], ['paid', 'Paid']]],
  };
  return (<Page title="Company setup" help="Set these once. They fill the drop-down lists used across the portal.">
    <Tabs items={tabs} value={tab} onChange={setTab} />
    {tab === 'settings' ? <SettingsForm /> : <MasterList key={tab} path={tab} fields={config[tab][0]} columns={config[tab][1]} changed={reloadLookups} />}
  </Page>);
}
function MasterList({ path, fields, columns, changed }) {
  const { data, error, reload } = useData('/' + path);
  const done = () => { reload(); changed(); };
  return (<Card><div className="table-tools"><FormButton text="Add" icon={<Plus size={15} />} title="Add" fields={fields} submit={b => post('/' + path, b)} done={done} /></div>
    <Table rows={data} error={error} search={false} columns={columns.map(([key, text, type]) => ({ key, label: text, type, render: key === 'paid' ? r => (r.paid ? 'Yes' : 'No') : undefined }))}
      actions={r => <><FormButton className="btn small ghost" text="Edit" title="Edit" fields={fields} initial={r} submit={b => put(`/${path}/${r.id}`, b)} done={done} /><Action text="Delete" confirm={`Delete “${r.name}”?`} run={() => del(`/${path}/${r.id}`)} done={done} /></>} />
  </Card>);
}
function SettingsForm() {
  const { data, reload } = useData('/settings');
  const { toast, refresh } = useApp();
  const n = (name, text, hint) => ({ name, label: text, type: 'number', min: 0, required: true, hint });
  return (<Card>{data && <Form initial={data} fields={[
    { section: 'Organisation' }, { name: 'name', label: 'Organisation name', required: true }, { name: 'address', label: 'Address' }, { name: 'currency', label: 'Currency code', required: true }, { name: 'timezone', label: 'Timezone', required: true },
    { section: 'Work rules' }, { name: 'weekOff', label: 'Weekly off days', hint: '0 = Sunday … 6 = Saturday. For Saturday and Sunday type 6,0' }, n('graceMinutes', 'Late after (minutes)'),
    { section: 'Payroll rules' }, n('pfRate', 'PF rate %'), n('pfCeiling', 'PF wage ceiling'), n('esiLimit', 'ESI applies up to monthly gross'), n('esiEmployee', 'ESI employee %'), n('esiEmployer', 'ESI employer %'), n('ptAmount', 'Professional tax per month', 'Depends on your state. 0 = none'), n('ptThreshold', 'Professional tax from gross'),
  ]} submit={async b => { await put('/settings', b); toast('Settings saved'); reload(); refresh(); }} />}</Card>);
}

export function Reports() {
  const { user } = useApp();
  const all = [['headcount', 'Headcount', ['ADMIN', 'HR']], ['attendance', 'Attendance', ['ADMIN', 'HR']], ['leave', 'Leave taken', ['ADMIN', 'HR']], ['joiners_and_leavers', 'Joiners & leavers', ['ADMIN', 'HR']], ['payroll', 'Salary register', ['ADMIN', 'PAYROLL']], ['expenses', 'Expenses', ['ADMIN', 'HR', 'PAYROLL']]].filter(r => r[2].includes(user.role));
  const [name, setName] = useState(all[0][0]), [month, setMonth] = useState(thisMonth());
  const { data, error } = useData(`/reports/${name}?month=${month}`);
  const columns = data?.length ? Object.keys(data[0]).map(key => ({ key, label: label(key), type: key.endsWith('_date') ? 'date' : ['gross', 'deductions', 'net', 'amount'].includes(key) ? 'money' : key === 'status' ? 'badge' : undefined })) : [];
  return (<Page title="Reports" help="Pick a report and a month, then download it for Excel.">
    <Tabs items={all.map(([id, text]) => [id, text])} value={name} onChange={setName} />
    <Card title={name === 'headcount' ? 'As of today' : 'Month'} extra={name !== 'headcount' && <input type="month" style={{ width: 170 }} value={month} onChange={e => e.target.value && setMonth(e.target.value)} />}>
      <Table rows={data} error={error} columns={columns} exportName={`${name}-${month}`} empty="No data for this period." />
    </Card>
  </Page>);
}

export function Audit() {
  const { data, error } = useData('/audit');
  return (<Page title="Activity log" help="Who did what, and when. The latest 300 actions."><Card>
    <Table rows={data} error={error} exportName="activity-log" columns={[{ key: 'created_at', label: 'When', render: r => dateTime(r.created_at) }, { key: 'who', label: 'Who' }, { key: 'action', label: 'Action', render: r => label(r.action) }, { key: 'entity', label: 'Record', render: r => label(r.entity) }, { key: 'entity_id', label: 'Ref' }, { key: 'ip', label: 'From (IP)' }]} />
  </Card></Page>);
}

export function Help() {
  const { user } = useApp();
  const guides = [
    ['For every employee', null, ['Check in and out from the Home page.', 'Apply for leave under “My leave”.', 'Forgot to check in? “My attendance” → “Fix attendance”.', 'Download payslips under “My payslips”.', 'Claim expenses with a photo of the bill under “My expenses”.', 'Any question or problem: “Help desk”.']],
    ['For managers', ['ADMIN', 'HR', 'MANAGER'], ['“Approvals” shows everything waiting for you.', 'Plan shifts in “Shift roster”.', 'Rate your team under “Team performance”.']],
    ['For HR', ['ADMIN', 'HR'], ['First set departments, locations, shifts and holidays in “Company setup”.', 'Add people in “Employees” and share their temporary password.', 'Choose “Reports to” for each person so approvals reach the right manager.', 'Accept resignations and close them under “Exits & clearance”.']],
    ['For payroll', ['ADMIN', 'PAYROLL'], ['Enter salaries once under “Salaries & payroll”.', 'Each month: approve pending leave, then “Calculate payroll”.', 'Check the salary sheet, approve, transfer the money, then “Mark as paid”.']],
  ].filter(g => !g[1] || g[1].includes(user.role));
  return (<Page title="How to use this portal" help="Short answers for the common tasks."><div className="cols">
    {guides.map(([title, , steps]) => <Card key={title} title={title}><ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>{steps.map(s => <li key={s}>{s}</li>)}</ol></Card>)}
  </div></Page>);
}
