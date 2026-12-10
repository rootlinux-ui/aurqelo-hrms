import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { X, Search, Download, Inbox } from 'lucide-react';
import { api, saveBlob, toCsv } from './api.js';
import { Avatar } from './brand.jsx';

export const App = createContext(null);
export const useApp = () => useContext(App);

export function useData(path) {
  const [data, setData] = useState(null), [error, setError] = useState('');
  const reload = useCallback(() => {
    if (!path) return Promise.resolve();
    return api(path).then(d => { setData(d); setError(''); }).catch(e => setError(e.message));
  }, [path]);
  useEffect(() => { setData(null); reload(); }, [reload]);
  return { data, error, reload };
}

export const label = v => ['HR', 'IT'].includes(v) ? v : String(v ?? '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
export const date = v => (v ? new Date(v.length === 10 ? v + 'T00:00:00' : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const dateTime = v => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const clock = (v, tz) => (v ? new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }) : '—');
export const money = (v, currency = 'INR') => (v == null ? '—' : new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(v));
export const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);

const TONES = { green: ['APPROVED', 'PRESENT', 'ACTIVE', 'PAID', 'RESOLVED', 'COMPLETED', 'ISSUED', 'AVAILABLE', 'HIRED', 'OPEN_JOB', 'VERIFIED'], amber: ['PENDING', 'PROBATION', 'NOTICE', 'DRAFT', 'IN_PROGRESS', 'SUBMITTED', 'REQUESTED', 'SELF_PENDING', 'MANAGER_PENDING', 'HALF_DAY', 'HIGH', 'ON_HOLD', 'ASSIGNED', 'OPEN'], red: ['REJECTED', 'ABSENT', 'EXITED', 'URGENT', 'CANCELLED', 'WITHDRAWN', 'REPAIR'] };
export const Badge = ({ value }) => <span className={'badge ' + (Object.keys(TONES).find(t => TONES[t].includes(value)) || '')}>{label(value)}</span>;

export function Page({ title, help, actions, children }) {
  return (<>
    <div className="page-head"><div><h1>{title}</h1>{help && <p>{help}</p>}</div><div className="row">{actions}</div></div>
    {children}
  </>);
}
export const Card = ({ title, extra, children, className = '' }) => (
  <section className={'card ' + className}>{title && <header><h3>{title}</h3>{extra}</header>}{children}</section>
);
export const Stat = ({ title, value, note, onClick }) => (
  <button className="card stat" onClick={onClick} disabled={!onClick}><span>{title}</span><b>{value ?? '—'}</b><small>{note}</small></button>
);
export const Empty = ({ text = 'Nothing here yet.' }) => <div className="empty"><Inbox size={26} /><p>{text}</p></div>;
export const Tabs = ({ items, value, onChange }) => (
  <div className="tabs">{items.map(([id, name]) => <button key={id} className={value === id ? 'on' : ''} onClick={() => onChange(id)}>{name}</button>)}</div>
);

// columns: {key, label, render?, type?: 'date'|'badge'|'money'}
export function Table({ rows, columns, actions, search = true, exportName, empty, error }) {
  const [query, setQuery] = useState('');
  const { user } = useApp();
  if (error) return <div className="alert">{error}</div>;
  if (!rows) return <div className="empty"><p>Loading…</p></div>;
  const shown = rows.filter(r => !query || columns.some(c => String(r[c.key] ?? '').toLowerCase().includes(query.toLowerCase())));
  const show = (r, c) => c.render ? c.render(r) : ['employee', 'name'].includes(c.key) && r.emp_code !== undefined || c.key === 'employee' ? (r[c.key] ? <span className="person"><Avatar name={r[c.key]} />{r[c.key]}</span> : '—') : c.type === 'date' ? date(r[c.key]) : c.type === 'badge' ? <Badge value={r[c.key]} /> : c.type === 'money' ? money(r[c.key], user.currency) : r[c.key] ?? '—';
  return (<>
    {(search || exportName) && rows.length > 0 && <div className="table-tools">
      {search && <label className="search"><Search size={15} /><input placeholder="Search this list" value={query} onChange={e => setQuery(e.target.value)} /></label>}
      {exportName && <button className="btn ghost" onClick={() => saveBlob(new Blob(['﻿' + toCsv(shown, columns)], { type: 'text/csv' }), exportName + '.csv')}><Download size={15} /> Excel (CSV)</button>}
    </div>}
    {!shown.length ? <Empty text={query ? 'No matches.' : empty} /> : <div className="scroll"><table>
      <thead><tr>{columns.map(c => <th key={c.key}>{c.label}</th>)}{actions && <th />}</tr></thead>
      <tbody>{shown.map((r, i) => <tr key={r.id ?? i}>
        {columns.map(c => <td key={c.key} data-label={c.label}>{show(r, c)}</td>)}
        {actions && <td className="actions">{actions(r)}</td>}
      </tr>)}</tbody>
    </table></div>}
  </>);
}

export function Modal({ title, close, children, wide }) {
  useEffect(() => { const esc = e => e.key === 'Escape' && close(); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, [close]);
  return (<div className="backdrop" onMouseDown={e => e.target === e.currentTarget && close()}>
    <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
      <header><h2>{title}</h2><button className="icon" onClick={close} aria-label="Close"><X size={18} /></button></header>
      {children}
    </div>
  </div>);
}

const readFile = file => new Promise((resolve, reject) => {
  if (file.size > 2 * 1024 * 1024) return reject(new Error('File must be 2 MB or smaller'));
  const r = new FileReader();
  r.onload = () => resolve({ name: file.name, type: file.type, data: String(r.result).split(',')[1] });
  r.onerror = () => reject(new Error('Could not read the file'));
  r.readAsDataURL(file);
});

// fields: {name, label, type, options: [value] | [{id,name}], required, hint, full, empty}
export function Form({ fields, initial = {}, submit, submitText = 'Save', cancel }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(f => [f.name, initial[f.name] ?? f.value ?? (f.type === 'checkbox' ? false : '')])));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const set = (k, v) => setValues(s => ({ ...s, [k]: v }));
  const send = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const body = { ...values };
      for (const f of fields) if (f.type === 'file') body[f.name] = values[f.name] ? await readFile(values[f.name]) : undefined;
      await submit(body);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const input = f => {
    const common = { id: f.name, required: f.required, value: values[f.name] ?? '', onChange: e => set(f.name, e.target.value) };
    if (f.type === 'select') return <select {...common}><option value="">{f.empty || 'Select…'}</option>{(f.options || []).map(o => typeof o === 'object' ? <option key={o.id} value={o.id}>{o.name}</option> : <option key={o} value={o}>{label(o)}</option>)}</select>;
    if (f.type === 'textarea') return <textarea rows={f.rows || 3} {...common} />;
    if (f.type === 'file') return <input id={f.name} type="file" required={f.required} accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.txt" onChange={e => set(f.name, e.target.files[0])} />;
    return <input type={f.type || 'text'} {...common} min={f.min} max={f.max} step={f.type === 'number' ? 'any' : undefined} placeholder={f.placeholder} />;
  };
  return (<form onSubmit={send}>
    <div className="grid2">{fields.map(f => f.section ? <h4 className="full" key={f.section}>{f.section}</h4> : f.type === 'checkbox'
      ? <label className="check full" key={f.name}><input type="checkbox" checked={!!values[f.name]} onChange={e => set(f.name, e.target.checked)} /> {f.label}</label>
      : <div key={f.name} className={f.full || f.type === 'textarea' ? 'full' : ''}><label htmlFor={f.name}>{f.label}{f.required && <i> *</i>}</label>{input(f)}{f.hint && <small>{f.hint}</small>}</div>)}
    </div>
    {error && <div className="alert">{error}</div>}
    <div className="form-actions">{cancel && <button type="button" className="btn ghost" onClick={cancel}>Cancel</button>}<button className="btn" disabled={busy}>{busy ? 'Please wait…' : submitText}</button></div>
  </form>);
}

// A button that opens a form in a pop-up.
export function FormButton({ text, title, fields, initial, submit, done, className = 'btn', icon, wide, submitText }) {
  const [open, setOpen] = useState(false);
  const { toast } = useApp();
  return (<>
    <button className={className} onClick={() => setOpen(true)}>{icon}{text}</button>
    {open && <Modal title={title || text} close={() => setOpen(false)} wide={wide}>
      <Form fields={fields} initial={initial} submitText={submitText} cancel={() => setOpen(false)}
        submit={async body => { await submit(body); setOpen(false); toast('Saved'); done?.(); }} />
    </Modal>}
  </>);
}

// A one-click action with optional confirmation.
export function Action({ text, run, done, confirm: question, className = 'btn small ghost' }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (question && !window.confirm(question)) return;
    setBusy(true);
    try { await run(); toast('Done'); await done?.(); } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  };
  return <button className={className} onClick={go} disabled={busy}>{text}</button>;
}
