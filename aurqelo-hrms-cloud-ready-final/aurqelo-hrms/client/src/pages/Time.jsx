import React, { useState } from 'react';
import { post, patch } from '../api.js';
import { Avatar, celebrate } from '../brand.jsx';
import { Page, Card, Table, Tabs, FormButton, Action, Badge, Empty, useApp, useData, date, clock, thisMonth } from '../ui.jsx';
import { PunchCard } from './Dashboard.jsx';

export function Attendance({ mine, lookups }) {
  const { user } = useApp();
  const [month, setMonth] = useState(thisMonth());
  const [tab, setTab] = useState('log');
  const log = useData(`/attendance?month=${month}${mine ? '&mine=1' : ''}`);
  const fixes = useData('/regularizations' + (mine ? '?mine=1' : ''));
  const time = { type: 'time', required: true };
  const rows = log.data;
  const actions = mine
    ? <FormButton text="Fix attendance" title="Ask to correct a day" fields={[{ name: 'work_date', label: 'Date', type: 'date', required: true, full: true }, { name: 'check_in', label: 'Actual check-in', ...time }, { name: 'check_out', label: 'Actual check-out', ...time }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]} submit={b => post('/regularizations', b)} done={fixes.reload} />
    : ['ADMIN', 'HR'].includes(user.role) && <FormButton text="Mark attendance" fields={[{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.employees, required: true }, { name: 'work_date', label: 'Date', type: 'date', required: true }, { name: 'status', label: 'Status', type: 'select', options: ['PRESENT', 'ABSENT', 'HALF_DAY', 'WEEK_OFF', 'HOLIDAY'], required: true }, { name: 'check_in', label: 'Check-in', type: 'time' }, { name: 'check_out', label: 'Check-out', type: 'time' }, { name: 'remarks', label: 'Remarks' }]} submit={b => post('/attendance', b)} done={log.reload} />;
  return (<Page title={mine ? 'My attendance' : 'Team attendance'} help={mine ? 'Check in and out each day. Forgot? Use “Fix attendance” and your manager will approve it.' : 'See who was in, who was late and how long they worked. Days marked Absent are deducted in payroll.'} actions={actions}>
    {mine && <PunchCard />}
    <Tabs items={[['log', 'Daily record'], ['fix', 'Corrections']]} value={tab} onChange={setTab} />
    {tab === 'log' ? <Card title="Month" extra={<input type="month" style={{ width: 170 }} value={month} onChange={e => e.target.value && setMonth(e.target.value)} />}>
      <Table rows={rows} error={log.error} exportName={'attendance-' + month} empty="No attendance for this month." columns={[{ key: 'work_date', label: 'Date', type: 'date' }, ...(mine ? [] : [{ key: 'employee', label: 'Employee' }]),
        { key: 'check_in', label: 'In', render: r => clock(r.check_in, user.timezone) }, { key: 'check_out', label: 'Out', render: r => clock(r.check_out, user.timezone) }, { key: 'hours', label: 'Hours' }, { key: 'late_minutes', label: 'Late (min)', render: r => r.late_minutes || '—' }, { key: 'status', label: 'Status', type: 'badge' }, { key: 'remarks', label: 'Remarks' }]} />
    </Card> : <Card><Table rows={fixes.data} error={fixes.error} empty="No corrections requested." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'work_date', label: 'Date', type: 'date' }, { key: 'check_in', label: 'In' }, { key: 'check_out', label: 'Out' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', type: 'badge' }, { key: 'note', label: 'Reply' }]} /></Card>}
  </Page>);
}

export function Leave({ mine, lookups }) {
  const { user } = useApp();
  const leaves = useData('/leave' + (mine ? '?mine=1' : ''));
  const bal = useData(mine ? '/leave/balances' : null);
  const reload = () => { leaves.reload(); bal.reload(); };
  const apply = <FormButton text="Apply for leave" fields={[{ name: 'leave_type_id', label: 'Leave type', type: 'select', options: lookups.leaveTypes, required: true, full: true }, { name: 'from_date', label: 'From', type: 'date', required: true }, { name: 'to_date', label: 'To', type: 'date', required: true }, { name: 'half_day', label: 'This is a half day', type: 'checkbox' }, { name: 'reason', label: 'Reason', type: 'textarea', required: true, hint: 'Holidays and weekly offs are not counted.' }]} submit={b => post('/leave', b)} done={reload} />;
  const adjust = ['ADMIN', 'HR'].includes(user.role) && <FormButton className="btn ghost" text="Add / remove leave days" fields={[{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.employees, required: true }, { name: 'leave_type_id', label: 'Leave type', type: 'select', options: lookups.leaveTypes, required: true }, { name: 'year', label: 'Year', type: 'number', value: new Date().getFullYear(), required: true }, { name: 'days', label: 'Days (use minus to remove)', type: 'number', required: true }, { name: 'reason', label: 'Reason', required: true, full: true, hint: 'For example: carried forward from last year' }]} submit={b => post('/leave/adjustments', b)} />;
  return (<Page title={mine ? 'My leave' : 'Team leave'} help={mine ? 'Check your balance and apply. Your manager gets notified.' : 'All leave requests. Approve pending ones under “Approvals”.'} actions={mine ? apply : adjust}>
    {mine && <div className="stats">{bal.data?.map(b => <div className="card stat" key={b.id}><span>{b.name}</span><b>{b.paid ? b.available : b.taken}</b><small>{b.paid ? `left of ${b.total} · ${b.pending} waiting` : 'unpaid days taken'}</small></div>)}</div>}
    <Card><Table rows={leaves.data} error={leaves.error} exportName="leave" empty="No leave requests yet." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'leave_type', label: 'Type' }, { key: 'from_date', label: 'From', type: 'date' }, { key: 'to_date', label: 'To', type: 'date' }, { key: 'days', label: 'Days' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', type: 'badge' }, { key: 'note', label: 'Reply' }]}
      actions={mine ? r => ['PENDING', 'APPROVED'].includes(r.status) && <Action text="Cancel" confirm="Cancel this leave?" run={() => post(`/leave/${r.id}/cancel`)} done={reload} /> : undefined} /></Card>
  </Page>);
}

export function Approvals() {
  const { data, reload, error } = useData('/approvals');
  const sections = [
    ['leave', 'Leave', 'leave', r => `${r.leave_type}: ${date(r.from_date)} to ${date(r.to_date)} (${r.days} day/s). ${r.reason}`],
    ['attendance', 'Attendance corrections', 'regularizations', r => `${date(r.work_date)}: ${r.check_in} – ${r.check_out}. ${r.reason}`],
    ['expenses', 'Expense claims', 'expenses', r => `${r.category}: ${r.amount} on ${date(r.expense_date)}. ${r.description}`],
  ];
  const empty = data && !Object.values(data).flat().length;
  return (<Page title="Approvals" help="Everything waiting for your decision, in one place.">
    {error && <div className="alert">{error}</div>}
    {empty && <Card><Empty text="Nothing is waiting for you." /></Card>}
    {data && sections.filter(([k]) => data[k].length).map(([key, title, path, describe]) => <Card key={key} title={`${title} (${data[key].length})`}>
      <div className="list">{data[key].map(r => <div key={r.id}><div className="row nowrap"><Avatar name={r.employee} size={40} /><div><b>{r.employee}</b><p className="off">{describe(r)}</p></div></div><div className="row">
        <Action className="btn small good" text="Approve" run={async () => { await patch(`/${path}/${r.id}`, { action: 'APPROVE' }); celebrate(); }} done={reload} />
        <FormButton className="btn small ghost" text="Reject" fields={[{ name: 'note', label: 'Reason (the employee will see it)', type: 'textarea' }]} submit={b => patch(`/${path}/${r.id}`, { action: 'REJECT', note: b.note })} done={reload} submitText="Reject request" />
      </div></div>)}</div>
    </Card>)}
  </Page>);
}

const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
export function Roster({ lookups }) {
  const today = new Date().toLocaleDateString('en-CA');
  const [from, setFrom] = useState(addDays(today, -((new Date(today).getUTCDay() + 6) % 7))); // Monday
  const { data, reload, error } = useData('/roster?from=' + from);
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(from, i));
  const shiftName = id => lookups.shifts.find(s => s.id === id)?.name;
  const cell = (p, d) => {
    const e = data.entries.find(x => x.employee_id === p.id && x.work_date === d);
    const off = e ? e.week_off : data.weekOff.includes(new Date(d).getUTCDay());
    return off ? <span className="off">Off</span> : shiftName(e?.shift_id || p.shift_id) || <span className="off">—</span>;
  };
  return (<Page title="Shift roster" help="Plan who works which shift. Only changes from the usual shift and weekly off need to be set."
    actions={<><button className="btn ghost" onClick={() => setFrom(addDays(from, -7))}>← Previous</button><button className="btn ghost" onClick={() => setFrom(addDays(from, 7))}>Next →</button>
      <FormButton text="Set shift" fields={[{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.team, required: true, full: true }, { name: 'from_date', label: 'From', type: 'date', required: true }, { name: 'to_date', label: 'To', type: 'date', required: true }, { name: 'shift_id', label: 'Shift', type: 'select', options: lookups.shifts }, { name: 'week_off', label: 'Make these days off', type: 'checkbox' }]} submit={b => post('/roster', b)} done={reload} /></>}>
    <Card>{error && <div className="alert">{error}</div>}{data && <div className="scroll"><table className="roster">
      <thead><tr><th>Employee</th>{days.map(d => <th key={d}>{new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })}</th>)}</tr></thead>
      <tbody>{data.people.map(p => <tr key={p.id}><td>{p.name}</td>{days.map(d => <td key={d}>{cell(p, d)}</td>)}</tr>)}</tbody>
    </table></div>}</Card>
  </Page>);
}
export { Badge };
