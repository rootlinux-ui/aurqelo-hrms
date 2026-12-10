import React, { useState } from 'react';
import { post, put, patch, download } from '../api.js';
import { Page, Card, Table, Tabs, FormButton, Action, Badge, Empty, useApp, useData, label } from '../ui.jsx';

const STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'];

export function Recruitment({ lookups, reloadLookups }) {
  const { toast } = useApp();
  const [tab, setTab] = useState('pipeline'), [job, setJob] = useState('');
  const jobs = useData('/jobs'), people = useData('/candidates');
  const jobFields = [{ name: 'title', label: 'Job title', required: true, full: true }, { name: 'department_id', label: 'Department', type: 'select', options: lookups.departments }, { name: 'location_id', label: 'Location', type: 'select', options: lookups.locations }, { name: 'positions', label: 'Openings', type: 'number', value: 1, min: 1, required: true }, { name: 'status', label: 'Status', type: 'select', options: ['OPEN', 'ON_HOLD', 'CLOSED'], value: 'OPEN' }, { name: 'description', label: 'Description', type: 'textarea' }];
  const move = (c, stage) => patch('/candidates/' + c.id, { stage }).then(people.reload).catch(e => toast(e.message, true));
  const shown = (people.data || []).filter(c => !job || c.job_id === +job);
  return (<Page title="Recruitment" help="Create job openings, add candidates and move them along each stage."
    actions={<><FormButton className="btn ghost" text="New job opening" fields={jobFields} submit={b => post('/jobs', b)} done={() => { jobs.reload(); reloadLookups(); }} />
      <FormButton text="Add candidate" fields={[{ name: 'job_id', label: 'For which job?', type: 'select', options: lookups.jobs, required: true, full: true }, { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'file', label: 'Résumé (max 2 MB)', type: 'file' }, { name: 'notes', label: 'Notes', type: 'textarea' }]} submit={b => post('/candidates', b)} done={people.reload} /></>}>
    <Tabs items={[['pipeline', 'Candidates'], ['jobs', 'Job openings']]} value={tab} onChange={setTab} />
    {tab === 'jobs' ? <Card><Table rows={jobs.data} error={jobs.error} empty="No job openings yet." columns={[{ key: 'title', label: 'Title' }, { key: 'positions', label: 'Openings' }, { key: 'status', label: 'Status', type: 'badge' }, { key: 'created_at', label: 'Created', render: r => new Date(r.created_at).toLocaleDateString('en-GB') }]}
      actions={r => <FormButton className="btn small ghost" text="Edit" title="Edit job" fields={jobFields} initial={r} submit={b => put('/jobs/' + r.id, b)} done={() => { jobs.reload(); reloadLookups(); }} />} /></Card> : <>
      <select style={{ width: 260, marginBottom: 12 }} value={job} onChange={e => setJob(e.target.value)}><option value="">All jobs</option>{lookups.jobs.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}</select>
      <div className="board">{STAGES.map(s => <div className="lane" key={s}><h4>{label(s)} ({shown.filter(c => c.stage === s).length})</h4>
        {shown.filter(c => c.stage === s).map(c => <article key={c.id}><b>{c.name}</b><p><small>{c.job}</small></p>{c.phone && <p><small>{c.phone}</small></p>}{c.notes && <p><small>{c.notes}</small></p>}
          {c.file_id && <button className="link" style={{ marginTop: 4 }} onClick={() => download(c.file_id, c.name + '-resume').catch(e => toast(e.message, true))}>Résumé</button>}
          <select aria-label="Move to stage" value={c.stage} onChange={e => move(c, e.target.value)}>{STAGES.map(x => <option key={x} value={x}>{label(x)}</option>)}</select>
        </article>)}
      </div>)}</div>
    </>}
  </Page>);
}

export function Performance({ mine, lookups }) {
  const { user } = useApp();
  const [tab, setTab] = useState('reviews');
  const q = mine ? '?mine=1' : '';
  const reviews = useData('/reviews' + q), goals = useData('/goals' + q);
  const hr = ['ADMIN', 'HR'].includes(user.role);
  const period = { name: 'period', label: 'Review period', required: true, placeholder: 'e.g. FY 2026-27' };
  const rate = [{ name: 'rating', label: 'Rating', type: 'select', required: true, full: true, options: [[1, '1 – Needs a lot of improvement'], [2, '2 – Below expectations'], [3, '3 – Meets expectations'], [4, '4 – Exceeds expectations'], [5, '5 – Outstanding']].map(([id, name]) => ({ id, name })) }, { name: 'comments', label: 'Comments', type: 'textarea', required: true, rows: 5 }];
  const canWrite = r => (r.employee_id === user.id ? r.status === 'SELF_PENDING' : r.status !== 'COMPLETED' && !mine);
  return (<Page title={mine ? 'My performance' : 'Team performance'} help={mine ? 'Set goals, update progress and write your self review.' : 'Review your team’s goals and rate them.'}
    actions={<><FormButton className="btn ghost" text="Add goal" fields={[...(mine ? [] : [{ name: 'employee_id', label: 'Employee', type: 'select', options: lookups.team, required: true }]), period, { name: 'title', label: 'Goal', required: true, full: true }, { name: 'description', label: 'How will it be measured?', type: 'textarea' }]} submit={b => post('/goals', b)} done={goals.reload} />
      {!mine && hr && <FormButton text="Start review cycle" fields={[{ ...period, full: true, hint: 'Creates a review for every employee and asks them for a self review.' }]} submit={b => post('/reviews/cycle', b)} done={reviews.reload} submitText="Start" />}</>}>
    <Tabs items={[['reviews', 'Reviews'], ['goals', 'Goals']]} value={tab} onChange={setTab} />
    {tab === 'reviews' ? <Card><Table rows={reviews.data} error={reviews.error} empty="No reviews yet." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'period', label: 'Period' }, { key: 'status', label: 'Stage', type: 'badge' }, { key: 'self_rating', label: 'Self rating' }, { key: 'self_comments', label: 'Self comments' }, { key: 'manager_rating', label: 'Manager rating' }, { key: 'manager_comments', label: 'Manager comments' }]}
      actions={r => canWrite(r) && <FormButton className="btn small" text={r.employee_id === user.id ? 'Write self review' : 'Rate'} fields={rate} submit={b => patch('/reviews/' + r.id, b)} done={reviews.reload} />} /></Card>
      : <Card><Table rows={goals.data} error={goals.error} empty="No goals yet." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'period', label: 'Period' }, { key: 'title', label: 'Goal' }, { key: 'description', label: 'Measure' }, { key: 'progress', label: 'Progress', render: r => <div style={{ minWidth: 120 }}>{r.progress}%<div className="bar"><i style={{ width: r.progress + '%' }} /></div></div> }]}
        actions={r => <FormButton className="btn small ghost" text="Update" title="Update progress" fields={[{ name: 'progress', label: 'Progress %', type: 'number', min: 0, max: 100, required: true, full: true }]} initial={r} submit={b => patch('/goals/' + r.id, b)} done={goals.reload} />} /></Card>}
  </Page>);
}

export function Training({ mine, lookups, reloadLookups }) {
  const { user } = useApp();
  const [tab, setTab] = useState('assigned');
  const rows = useData('/enrollments' + (mine ? '?mine=1' : ''));
  const courses = useData(mine ? null : '/courses');
  const hr = ['ADMIN', 'HR'].includes(user.role);
  const courseFields = [{ name: 'title', label: 'Course title', required: true, full: true }, { name: 'link', label: 'Link to material (optional)', full: true, placeholder: 'https://…' }, { name: 'description', label: 'Description', type: 'textarea' }, { name: 'mandatory', label: 'Mandatory', type: 'checkbox' }];
  const changed = () => { courses.reload(); reloadLookups(); };
  return (<Page title={mine ? 'My training' : 'Team training'} help={mine ? 'Courses assigned to you. Mark each one when finished.' : 'Create courses and assign them to your people.'}
    actions={!mine && <>{hr && <FormButton className="btn ghost" text="New course" fields={courseFields} submit={b => post('/courses', b)} done={changed} />}
      <FormButton text="Assign course" fields={[{ name: 'course_id', label: 'Course', type: 'select', options: lookups.courses, required: true, full: true }, { name: 'employee_id', label: 'Who?', type: 'select', options: lookups.team, empty: hr ? 'Everyone' : 'My whole team' }, { name: 'due_date', label: 'Finish by', type: 'date' }]} submit={b => post('/enrollments', b)} done={rows.reload} /></>}>
    {!mine && <Tabs items={[['assigned', 'Progress'], ['courses', 'Courses']]} value={tab} onChange={setTab} />}
    {tab === 'courses' && !mine ? <Card><Table rows={courses.data} empty="No courses yet." columns={[{ key: 'title', label: 'Title' }, { key: 'description', label: 'Description' }, { key: 'mandatory', label: 'Mandatory', render: r => (r.mandatory ? 'Yes' : 'No') }]}
      actions={hr ? r => <FormButton className="btn small ghost" text="Edit" title="Edit course" fields={courseFields} initial={r} submit={b => put('/courses/' + r.id, b)} done={changed} /> : undefined} /></Card>
      : <Card><Table rows={rows.data} error={rows.error} empty="No training assigned." columns={[...(mine ? [] : [{ key: 'employee', label: 'Employee' }]), { key: 'course', label: 'Course', render: r => <>{r.course} {r.mandatory && <span className="badge amber">Mandatory</span>}{r.link && /^https?:/.test(r.link) && <> · <a href={r.link} target="_blank" rel="noreferrer">Open</a></>}</> }, { key: 'due_date', label: 'Finish by', type: 'date' }, { key: 'status', label: 'Status', type: 'badge' }]}
        actions={r => r.status !== 'COMPLETED' && <Action text="Mark finished" run={() => post(`/enrollments/${r.id}/complete`)} done={rows.reload} />} /></Card>}
  </Page>);
}
