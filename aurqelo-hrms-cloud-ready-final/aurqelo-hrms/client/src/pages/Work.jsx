import React, { useState } from 'react';
import { post, put, patch, del, download } from '../api.js';
import { Page, Card, Table, Tabs, Modal, Form, FormButton, Action, Badge, Empty, useApp, useData, dateTime, label } from '../ui.jsx';

function Ticket({ id, close, lookups, changed }) {
  const { user } = useApp();
  const { data, reload } = useData('/tickets/' + id);
  const [version, setVersion] = useState(0);
  const t = data?.ticket, hr = ['ADMIN', 'HR'].includes(user.role);
  const done = () => { reload(); changed(); };
  return (<Modal wide title={t?.subject || 'Ticket'} close={close}>{t && <>
    <div className="row"><Badge value={t.status} /><Badge value={t.priority} /><small>{t.employee} · {label(t.category)} · {dateTime(t.created_at)}</small></div>
    <p style={{ margin: '12px 0' }}>{t.description}</p>
    <div className="row">
      {hr && <select style={{ width: 220 }} value={t.assigned_to || ''} onChange={e => e.target.value && patch('/tickets/' + id, { assigned_to: e.target.value }).then(done)}><option value="">Assign to…</option>{lookups.employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}
      {(hr || t.assigned_to === user.id) && ['IN_PROGRESS', 'RESOLVED'].map(s => t.status !== s && <Action key={s} text={'Mark ' + label(s).toLowerCase()} run={() => patch('/tickets/' + id, { status: s })} done={done} />)}
      {t.employee_id === user.id && t.status !== 'CLOSED' && <Action text="Close ticket" run={() => patch('/tickets/' + id, { status: 'CLOSED' })} done={done} />}
    </div>
    <div className="list" style={{ margin: '14px 0' }}>{data.comments.map(c => <div key={c.id}><div><b>{c.author}</b> <small>{dateTime(c.created_at)}</small><p>{c.body}</p></div></div>)}</div>
    <Form key={version} submitText="Send reply" fields={[{ name: 'body', label: 'Reply', type: 'textarea', required: true }]} submit={async b => { await post(`/tickets/${id}/comments`, b); setVersion(version + 1); reload(); }} />
  </>}</Modal>);
}

export function Helpdesk({ lookups }) {
  const { user } = useApp();
  const { data, error, reload } = useData('/tickets');
  const [open, setOpen] = useState(null);
  const hr = ['ADMIN', 'HR'].includes(user.role);
  return (<Page title="Help desk" help={hr ? 'Questions and problems raised by employees.' : 'Raise a question or problem with HR, IT, payroll or admin and follow the replies.'}
    actions={<FormButton text="Raise a ticket" fields={[{ name: 'category', label: 'Who should help?', type: 'select', options: ['HR', 'IT', 'PAYROLL', 'ADMIN', 'FACILITIES', 'OTHER'], required: true }, { name: 'priority', label: 'How urgent?', type: 'select', options: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], value: 'NORMAL', required: true }, { name: 'subject', label: 'Subject', required: true, full: true }, { name: 'description', label: 'Describe the problem', type: 'textarea', required: true }]} submit={b => post('/tickets', b)} done={reload} />}>
    <Card><Table rows={data} error={error} empty="No tickets." columns={[{ key: 'subject', label: 'Subject' }, { key: 'employee', label: 'Raised by' }, { key: 'category', label: 'Team', render: r => label(r.category) }, { key: 'priority', label: 'Priority', type: 'badge' }, { key: 'status', label: 'Status', type: 'badge' }, { key: 'assignee', label: 'Handled by' }, { key: 'created_at', label: 'Raised', render: r => dateTime(r.created_at) }]}
      actions={r => <button className="btn small ghost" onClick={() => setOpen(r.id)}>Open</button>} /></Card>
    {open && <Ticket id={open} close={() => setOpen(null)} lookups={lookups} changed={reload} />}
  </Page>);
}

export function Documents({ mine, lookups }) {
  const { user, toast } = useApp();
  const [tab, setTab] = useState('docs');
  const docs = useData('/documents' + (mine ? '?mine=1' : ''));
  const policies = useData(mine ? '/documents?kind=policy' : null);
  const hr = ['ADMIN', 'HR'].includes(user.role);
  const list = tab === 'policy' ? policies : docs;
  const reload = () => { docs.reload(); policies.reload(); };
  const categories = ['ID_PROOF', 'ADDRESS_PROOF', 'EDUCATION', 'EXPERIENCE', 'CONTRACT', 'POLICY', 'OTHER'];
  const base = [{ name: 'title', label: 'Title', required: true }, { name: 'category', label: 'Category', type: 'select', options: categories, required: true }, { name: 'file', label: 'File (max 2 MB)', type: 'file', required: true, full: true }];
  return (<Page title={mine ? 'Documents & policies' : 'Employee documents'} help={mine ? 'Upload your proofs and read company policies.' : 'Check and verify what employees have uploaded.'}
    actions={<><FormButton text="Upload document" fields={mine ? base : [{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.employees, required: true, full: true }, ...base]} submit={b => post('/documents', b)} done={reload} />
      {mine && hr && <FormButton className="btn ghost" text="Publish company policy" fields={base} initial={{ category: 'POLICY' }} submit={b => post('/documents', { ...b, company_wide: true })} done={reload} />}</>}>
    {mine && <Tabs items={[['docs', 'My documents'], ['policy', 'Company policies']]} value={tab} onChange={setTab} />}
    <Card><Table rows={list.data} error={list.error} empty="No documents." columns={[{ key: 'title', label: 'Title' }, ...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'category', label: 'Category', render: r => label(r.category) }, { key: 'created_at', label: 'Uploaded', render: r => dateTime(r.created_at) }, ...(tab === 'policy' ? [] : [{ key: 'verified', label: 'Checked', render: r => <Badge value={r.verified ? 'VERIFIED' : 'PENDING'} /> }])]}
      actions={r => <>
        <button className="btn small ghost" onClick={() => download(r.file_id, r.file_name).catch(e => toast(e.message, true))}>Download</button>
        {!mine && !r.verified && <Action text="Verify" run={() => post(`/documents/${r.id}/verify`)} done={reload} />}
        {(hr || (tab === 'docs' && !r.verified)) && <Action text="Delete" confirm="Delete this document?" run={() => del('/documents/' + r.id)} done={reload} />}
      </>} /></Card>
  </Page>);
}

function LetterView({ letter, close }) {
  React.useEffect(() => { document.body.classList.add('printing'); return () => document.body.classList.remove('printing'); }, []);
  return <Modal wide title="Your letter" close={close}><div className="letter">{letter.body}</div><div className="form-actions"><button className="btn" onClick={() => window.print()}>Print / Save as PDF</button></div></Modal>;
}
function IssueLetter({ id, close, done }) {
  const { data } = useData(`/letters/${id}/draft`);
  return <Modal wide title="Check and issue letter" close={close}>{data && <Form submitText="Issue to employee" cancel={close} initial={data} fields={[{ name: 'body', label: 'Letter text (edit as needed)', type: 'textarea', rows: 14, required: true }]} submit={async b => { await post(`/letters/${id}/issue`, b); done(); close(); }} />}</Modal>;
}
export function Letters({ mine }) {
  const { data, error, reload } = useData('/letters' + (mine ? '?mine=1' : ''));
  const [view, setView] = useState(null), [issue, setIssue] = useState(null);
  const types = [['EMPLOYMENT', 'Employment certificate'], ['SALARY', 'Salary certificate'], ['EXPERIENCE', 'Experience letter'], ['ADDRESS', 'Address proof letter']].map(([id, name]) => ({ id, name }));
  return (<Page title={mine ? 'Request a letter' : 'Letter requests'} help={mine ? 'Ask HR for a certificate, then print it here.' : 'The letter is drafted for you. Check it, edit and issue.'}
    actions={mine && <FormButton text="Request a letter" fields={[{ name: 'letter_type', label: 'Which letter?', type: 'select', options: types, required: true, full: true }, { name: 'purpose', label: 'Purpose', placeholder: 'e.g. bank loan', full: true }]} submit={b => post('/letters', b)} done={reload} />}>
    <Card><Table rows={data} error={error} empty="No letter requests." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'letter_type', label: 'Letter', render: r => types.find(t => t.id === r.letter_type)?.name }, { key: 'purpose', label: 'Purpose' }, { key: 'created_at', label: 'Requested', render: r => dateTime(r.created_at) }, { key: 'status', label: 'Status', type: 'badge' }]}
      actions={r => <>{r.status === 'ISSUED' && <button className="btn small ghost" onClick={() => setView(r)}>View</button>}{!mine && <button className="btn small ghost" onClick={() => setIssue(r.id)}>{r.status === 'ISSUED' ? 'Reissue' : 'Prepare'}</button>}</>} /></Card>
    {view && <LetterView letter={view} close={() => setView(null)} />}
    {issue && <IssueLetter id={issue} close={() => setIssue(null)} done={reload} />}
  </Page>);
}

export function Assets({ mine, lookups }) {
  const { data, error, reload } = useData('/assets' + (mine ? '?mine=1' : ''));
  const fields = [{ name: 'tag', label: 'Asset tag', required: true, hint: 'e.g. LT-001' }, { name: 'name', label: 'Name', required: true }, { name: 'category', label: 'Category', placeholder: 'Laptop, phone, uniform…' }, { name: 'serial_no', label: 'Serial number' }, { name: 'employee_id', label: 'Issued to', type: 'select', options: lookups.employees, empty: 'Nobody (in stock)' }, { name: 'status', label: 'Condition', type: 'select', options: ['AVAILABLE', 'ASSIGNED', 'REPAIR', 'RETIRED'] }];
  return (<Page title={mine ? 'My assets' : 'Company assets'} help={mine ? 'Company items issued to you.' : 'Track laptops, phones, ID cards and other items. Choose a person to issue; clear it when returned.'}
    actions={!mine && <FormButton text="Add asset" fields={fields} submit={b => post('/assets', b)} done={reload} />}>
    <Card><Table rows={data} error={error} exportName={mine ? undefined : 'assets'} empty="No assets." columns={[{ key: 'tag', label: 'Tag' }, { key: 'name', label: 'Name' }, { key: 'category', label: 'Category' }, { key: 'serial_no', label: 'Serial' }, ...(mine ? [] : [{ key: 'employee', label: 'Issued to' }]), { key: 'assigned_on', label: 'Since', type: 'date' }, { key: 'status', label: 'Status', type: 'badge' }]}
      actions={mine ? undefined : r => <FormButton className="btn small ghost" text="Edit" title="Edit asset" fields={fields} initial={r} submit={b => put('/assets/' + r.id, b)} done={reload} />} /></Card>
  </Page>);
}

export function Announcements() {
  const { user } = useApp();
  const { data, error, reload } = useData('/announcements');
  const hr = ['ADMIN', 'HR'].includes(user.role);
  const fields = [{ name: 'title', label: 'Title', required: true, full: true }, { name: 'body', label: 'Message', type: 'textarea', required: true, rows: 5 }, { name: 'pinned', label: 'Keep at the top', type: 'checkbox' }];
  return (<Page title="Announcements" help="Company news and notices." actions={hr && <FormButton text="New announcement" fields={fields} submit={b => post('/announcements', b)} done={reload} />}>
    {error && <div className="alert">{error}</div>}
    {data && !data.length && <Card><Empty /></Card>}
    {data?.map(a => <Card key={a.id} title={(a.pinned ? '📌 ' : '') + a.title} extra={<small>{dateTime(a.created_at)}</small>}>
      <p style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p>
      {hr && <div className="form-actions"><FormButton className="btn small ghost" text="Edit" title="Edit announcement" fields={fields} initial={a} submit={b => put('/announcements/' + a.id, b)} done={reload} /><Action text="Delete" confirm="Delete this announcement?" run={() => del('/announcements/' + a.id)} done={reload} /></div>}
    </Card>)}
  </Page>);
}
export { Tabs };
