import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { post, put, patch, download } from '../api.js';
import { Page, Card, Table, Tabs, Modal, FormButton, Action, Badge, Empty, useApp, useData, money, label } from '../ui.jsx';

const monthName = (m, y) => new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

function PayslipModal({ slip, title, close }) {
  const { user } = useApp();
  useEffect(() => { document.body.classList.add('printing'); return () => document.body.classList.remove('printing'); }, []);
  const part = (name, rows) => <table><thead><tr><th>{name}</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead><tbody>{rows.map(x => <tr key={x.name}><td>{x.name}</td><td style={{ textAlign: 'right' }}>{money(x.amount, user.currency)}</td></tr>)}</tbody></table>;
  return (<Modal title={title} close={close}><div className="payslip">
    <p><b>{user.company}</b></p><p className="off">Days in month: {slip.days_in_month} · Unpaid days: {slip.unpaid_days}</p>
    {part('Earnings', slip.lines.earnings)}{part('Deductions', slip.lines.deductions)}{slip.lines.employer.length > 0 && part('Paid by employer (not deducted)', slip.lines.employer)}
    <p>Gross {money(slip.gross, user.currency)} − Deductions {money(slip.deductions, user.currency)}</p>
    <p className="net">Net pay: {money(slip.net, user.currency)}</p>
    <div className="form-actions"><button className="btn" onClick={() => window.print()}><Printer size={15} /> Print / Save as PDF</button></div>
  </div></Modal>);
}

export function Payslips() {
  const { data, error } = useData('/payslips');
  const [open, setOpen] = useState(null);
  return (<Page title="My payslips" help="Payslips appear here once payroll is approved.">
    <Card><Table rows={data} error={error} search={false} empty="No payslips yet." columns={[{ key: 'month', label: 'Month', render: r => monthName(r.month, r.year) }, { key: 'gross', label: 'Gross', type: 'money' }, { key: 'deductions', label: 'Deductions', type: 'money' }, { key: 'net', label: 'Net pay', type: 'money' }, { key: 'status', label: 'Status', type: 'badge' }]}
      actions={r => <button className="btn small ghost" onClick={() => setOpen(r)}>View</button>} /></Card>
    {open && <PayslipModal slip={open} title={'Payslip – ' + monthName(open.month, open.year)} close={() => setOpen(null)} />}
  </Page>);
}

function RunView({ id, close, changed }) {
  const { data, reload } = useData('/payroll/' + id);
  const [slip, setSlip] = useState(null);
  const done = () => { reload(); changed(); };
  const run = data?.run;
  if (slip) return <PayslipModal slip={slip} title={`${slip.employee} – ${monthName(run.month, run.year)}`} close={() => setSlip(null)} />;
  return (<Modal wide title={run ? `Payroll – ${monthName(run.month, run.year)}` : 'Payroll'} close={close}>
    {run && <>
      <div className="row" style={{ marginBottom: 12 }}><Badge value={run.status} />
        {run.status === 'DRAFT' && <><Action text="Recalculate" run={() => post('/payroll', { month: run.month, year: run.year })} done={() => { close(); changed(); }} /><Action className="btn small good" text="Approve & publish payslips" confirm="Approve? Amounts are locked and employees can see their payslips." run={() => post(`/payroll/${id}/approve`)} done={done} /></>}
        {run.status === 'APPROVED' && <Action className="btn small good" text="Mark as paid" confirm="Confirm salaries have been transferred?" run={() => post(`/payroll/${id}/paid`)} done={done} />}
      </div>
      <Table rows={data.slips} exportName={`salary-sheet-${run.year}-${run.month}`} columns={[{ key: 'emp_code', label: 'ID' }, { key: 'employee', label: 'Employee' }, { key: 'unpaid_days', label: 'Unpaid days' }, { key: 'gross', label: 'Gross', type: 'money' }, { key: 'deductions', label: 'Deductions', type: 'money' }, { key: 'net', label: 'Net pay', type: 'money' }, { key: 'bank_account', label: 'Bank account' }, { key: 'ifsc', label: 'IFSC' }]}
        actions={s => <button className="btn small ghost" onClick={() => setSlip(s)}>Payslip</button>} />
    </>}
  </Modal>);
}

export function Payroll() {
  const { user } = useApp();
  const [tab, setTab] = useState('runs'), [open, setOpen] = useState(null);
  const runs = useData('/payroll'), salaries = useData('/salaries');
  const amount = (name, text) => ({ name, label: text, type: 'number', min: 0, value: 0, required: true });
  const now = new Date();
  return (<Page title="Salaries & payroll" help="Step 1: enter each person’s monthly salary. Step 2: calculate the month. Step 3: check, approve and mark as paid."
    actions={<FormButton text="Calculate payroll" fields={[{ name: 'month', label: 'Month', type: 'select', required: true, value: now.getMonth() + 1, options: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: new Date(2000, i, 1).toLocaleDateString('en-GB', { month: 'long' }) })) }, { name: 'year', label: 'Year', type: 'number', value: now.getFullYear(), required: true }]}
      submit={async b => { const r = await post('/payroll', b); setOpen(r.id); }} done={runs.reload} submitText="Calculate" />}>
    <div className="note">PF, ESI and professional tax rates are set under <b>Company setup → Settings</b>. Income tax (TDS) is the monthly figure you enter per person. Please have your accountant confirm the results before paying.</div>
    <Tabs items={[['runs', 'Monthly payroll'], ['salaries', 'Employee salaries']]} value={tab} onChange={setTab} />
    {tab === 'runs' ? <Card><Table rows={runs.data} error={runs.error} search={false} empty="No payroll yet. Enter salaries first, then press “Calculate payroll”." columns={[{ key: 'month', label: 'Month', render: r => monthName(r.month, r.year) }, { key: 'employees', label: 'Employees' }, { key: 'gross', label: 'Gross', type: 'money' }, { key: 'net', label: 'Net pay', type: 'money' }, { key: 'status', label: 'Status', type: 'badge' }]}
      actions={r => <button className="btn small ghost" onClick={() => setOpen(r.id)}>Open</button>} /></Card>
      : <Card><Table rows={salaries.data} error={salaries.error} columns={[{ key: 'emp_code', label: 'ID' }, { key: 'employee', label: 'Employee' }, { key: 'basic', label: 'Basic', type: 'money' }, { key: 'hra', label: 'HRA', type: 'money' }, { key: 'monthly_gross', label: 'Monthly gross', type: 'money' }, { key: 'tds', label: 'TDS', type: 'money' }]}
        actions={r => <FormButton className="btn small ghost" text={r.id ? 'Edit' : 'Set salary'} title={'Monthly salary – ' + r.employee} initial={r.id ? r : {}}
          fields={[amount('basic', 'Basic'), amount('hra', 'House rent allowance'), amount('special', 'Special allowance'), amount('other_allowance', 'Other allowance'), amount('tds', 'Income tax (TDS) per month'), amount('other_deduction', 'Other deduction'), { name: 'pf_applicable', label: 'Provident Fund applies', type: 'checkbox', value: true }]}
          submit={b => put('/salaries/' + r.employee_id, b)} done={salaries.reload} />} /></Card>}
    {open && <RunView id={open} close={() => setOpen(null)} changed={runs.reload} />}
  </Page>);
}

export function Expenses({ mine }) {
  const { user, toast } = useApp();
  const { data, error, reload } = useData('/expenses' + (mine ? '?mine=1' : ''));
  const pay = ['ADMIN', 'PAYROLL'].includes(user.role);
  return (<Page title={mine ? 'My expenses' : 'All expenses'} help={mine ? 'Claim money you spent for work. Attach the bill.' : 'Every claim in the company. Mark approved claims as paid after transferring the money.'}
    actions={mine && <FormButton text="New claim" fields={[{ name: 'category', label: 'Category', type: 'select', required: true, options: ['TRAVEL', 'FOOD', 'ACCOMMODATION', 'PURCHASE', 'PHONE', 'OTHER'] }, { name: 'amount', label: `Amount (${user.currency})`, type: 'number', min: 1, required: true }, { name: 'expense_date', label: 'Date spent', type: 'date', required: true }, { name: 'file', label: 'Bill / receipt', type: 'file' }, { name: 'description', label: 'What was it for?', type: 'textarea', required: true }]} submit={b => post('/expenses', b)} done={reload} />}>
    <Card><Table rows={data} error={error} exportName="expenses" empty="No claims." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'expense_date', label: 'Date', type: 'date' }, { key: 'category', label: 'Category', render: r => label(r.category) }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount', type: 'money' }, { key: 'status', label: 'Status', type: 'badge' }]}
      actions={r => <>
        {r.file_id && <button className="btn small ghost" onClick={() => download(r.file_id, 'receipt').catch(e => toast(e.message, true))}>Receipt</button>}
        {!mine && pay && r.status === 'APPROVED' && <Action text="Mark paid" run={() => post(`/expenses/${r.id}/paid`)} done={reload} />}
      </>} /></Card>
  </Page>);
}
