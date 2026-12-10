import React, { useState } from 'react';
import { CalendarCheck, Wallet, Users } from 'lucide-react';
import { post, setToken } from '../api.js';
import { Form, useApp, useData } from '../ui.jsx';
import { Logo, DayDial, PRODUCT } from '../brand.jsx';

export default function Login() {
  const [mode, setMode] = useState('login');
  const { refresh } = useApp();
  const options = useData('/auth/options');
  const finish = async token => { setToken(token); await refresh(); };
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  return (<div className="auth">
    <aside className="auth-art">
      <div className="wordmark"><Logo size={44} />{PRODUCT}</div>
      <DayDial shift={{ start_time: '09:30', end_time: '18:30' }} now={now} checkIn={now > 570 && now < 1110 ? 572 : null} />
      <h2>Your whole workday, in one bright place.</h2>
      <ul>
        <li><CalendarCheck size={18} />Check in, apply for leave and follow approvals</li>
        <li><Wallet size={18} />Payroll, payslips and expense claims</li>
        <li><Users size={18} />Hiring, onboarding, performance and training</li>
      </ul>
    </aside>
    <main><div className="auth-box">
      <div className="wordmark mobile-only"><Logo />{PRODUCT}</div>
      {mode === 'login' ? <>
        <h1>Sign in</h1><p>HR gives you the company code, your Employee ID and a first password.</p>
        <Form key="in" submitText="Sign in" fields={[
          { name: 'company', label: 'Company code', required: true, value: localStorage.getItem('hrms_company') || '' },
          { name: 'employeeId', label: 'Employee ID', required: true },
          { name: 'password', label: 'Password', type: 'password', required: true },
        ]} submit={async b => { const r = await post('/auth/login', b); localStorage.setItem('hrms_company', b.company.toUpperCase()); await finish(r.token); }} />
        {options.data?.allowSignup && <button className="link" onClick={() => setMode('signup')}>New organisation? Create your company account</button>}
      </> : <>
        <h1>Create your company account</h1><p>This takes a minute. You will be the Administrator, with Employee ID <b>ADMIN</b>.</p>
        <Form key="up" submitText="Create account" fields={[
          { name: 'company', label: 'Organisation name', required: true },
          { name: 'code', label: 'Company code', required: true, hint: 'A short name your staff type to sign in, for example ACME.' },
          { name: 'firstName', label: 'Your first name', required: true },
          { name: 'lastName', label: 'Your last name' },
          { name: 'email', label: 'Your email', type: 'email', required: true },
          { name: 'password', label: 'Password', type: 'password', required: true, hint: 'At least 10 characters, with a letter and a number.' },
        ]} submit={async b => { const r = await post('/auth/signup', b); localStorage.setItem('hrms_company', r.companyCode); await finish(r.token); }} />
        <button className="link" onClick={() => setMode('login')}>Back to sign in</button>
      </>}
    </div></main>
  </div>);
}
