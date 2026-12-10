import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Home, User, Clock, CalendarDays, Wallet, Receipt, LifeBuoy, FileText, Target, GraduationCap, LogOut, Users, CheckSquare, CalendarRange, UserPlus, UserMinus, Briefcase, Laptop, Megaphone, BarChart3, Settings, Bell, Menu, Building2, Mail, Contact, HelpCircle, KeyRound, DoorOpen, Banknote, ShieldCheck, ListChecks, Search, Moon, Sun } from 'lucide-react';
import { api, post, getToken, setToken } from './api.js';
import { App, useData, Form, Modal, dateTime } from './ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { Profile, People, Directory, Onboarding, Exits } from './pages/People.jsx';
import { Attendance, Leave, Approvals, Roster } from './pages/Time.jsx';
import { Payslips, Payroll, Expenses } from './pages/Pay.jsx';
import { Helpdesk, Documents, Letters, Assets, Announcements } from './pages/Work.jsx';
import { Recruitment, Performance, Training } from './pages/Talent.jsx';
import { Setup, Reports, Audit, Help } from './pages/Admin.jsx';
import { Logo, Avatar, PRODUCT } from './brand.jsx';
import Finder from './Finder.jsx';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './style.css';

const TONES = { '': 'iris', 'My space': 'iris', 'Team & approvals': 'teal', 'HR management': 'coral', Payroll: 'amber', Company: 'blue' };

const ALL = ['ADMIN', 'HR', 'PAYROLL', 'MANAGER', 'EMPLOYEE'];
const HR = ['ADMIN', 'HR'];
// [route, label, icon, component, who can see it, props]
const MENU = [
  ['', [['home', 'Home', Home, Dashboard, ALL]]],
  ['My space', [
    ['profile', 'My profile', User, Profile, ALL],
    ['attendance', 'My attendance', Clock, Attendance, ALL, { mine: true }],
    ['leave', 'My leave', CalendarDays, Leave, ALL, { mine: true }],
    ['payslips', 'My payslips', Wallet, Payslips, ALL],
    ['expenses', 'My expenses', Receipt, Expenses, ALL, { mine: true }],
    ['documents', 'Documents & policies', FileText, Documents, ALL, { mine: true }],
    ['letters', 'Request a letter', Mail, Letters, ALL, { mine: true }],
    ['assets', 'My assets', Laptop, Assets, ALL, { mine: true }],
    ['performance', 'My performance', Target, Performance, ALL, { mine: true }],
    ['training', 'My training', GraduationCap, Training, ALL, { mine: true }],
    ['helpdesk', 'Help desk', LifeBuoy, Helpdesk, ALL],
    ['resignation', 'Resignation', DoorOpen, Exits, ALL, { mine: true }],
    ['directory', 'People directory', Contact, Directory, ALL],
    ['announcements', 'Announcements', Megaphone, Announcements, ALL],
  ]],
  ['Team & approvals', [
    ['approvals', 'Approvals', CheckSquare, Approvals, ['ADMIN', 'HR', 'MANAGER', 'PAYROLL']],
    ['team-attendance', 'Team attendance', ListChecks, Attendance, ['ADMIN', 'HR', 'MANAGER']],
    ['team-leave', 'Team leave', CalendarRange, Leave, ['ADMIN', 'HR', 'MANAGER']],
    ['roster', 'Shift roster', CalendarDays, Roster, ['ADMIN', 'HR', 'MANAGER']],
    ['team-performance', 'Team performance', Target, Performance, ['ADMIN', 'HR', 'MANAGER']],
    ['team-training', 'Team training', GraduationCap, Training, ['ADMIN', 'HR', 'MANAGER']],
  ]],
  ['HR management', [
    ['people', 'Employees', Users, People, HR],
    ['recruitment', 'Recruitment', Briefcase, Recruitment, HR],
    ['onboarding', 'Onboarding', UserPlus, Onboarding, HR],
    ['exits', 'Exits & clearance', UserMinus, Exits, HR],
    ['assets-admin', 'Company assets', Laptop, Assets, HR],
    ['documents-admin', 'Employee documents', ShieldCheck, Documents, HR],
    ['letters-admin', 'Letter requests', Mail, Letters, HR],
    ['expenses-admin', 'All expenses', Receipt, Expenses, ['ADMIN', 'HR', 'PAYROLL']],
  ]],
  ['Payroll', [['payroll', 'Salaries & payroll', Banknote, Payroll, ['ADMIN', 'PAYROLL']]]],
  ['Company', [
    ['reports', 'Reports', BarChart3, Reports, ['ADMIN', 'HR', 'PAYROLL']],
    ['setup', 'Company setup', Building2, Setup, HR],
    ['audit', 'Activity log', Settings, Audit, ['ADMIN']],
    ['help', 'How to use', HelpCircle, Help, ALL],
  ]],
];

const useRoute = () => {
  const read = () => location.hash.replace(/^#\/?/, '') || 'home';
  const [route, setRoute] = useState(read);
  useEffect(() => { const on = () => setRoute(read()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return route;
};

function Shell({ user, signOut }) {
  const route = useRoute(), [open, setOpen] = useState(false), [bell, setBell] = useState(false), [pw, setPw] = useState(false);
  const notes = useData('/notifications'), lookups = useData('/lookups');
  const [find, setFind] = useState(false);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
  const flip = () => { const next = theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; localStorage.setItem('aurqelo_theme', next); setTheme(next); };
  useEffect(() => {
    const key = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFind(true); } };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, []);
  const unread = notes.data?.filter(n => !n.is_read).length || 0;
  useEffect(() => { setOpen(false); setBell(false); notes.reload(); scrollTo(0, 0); }, [route]);
  const pages = MENU.flatMap(([, items]) => items).filter(p => p[4].includes(user.role));
  const [id, , , View, , props] = pages.find(p => p[0] === route) || pages[0];
  const openBell = async () => { setBell(!bell); if (!bell && unread) { await post('/notifications/read'); setTimeout(notes.reload, 1500); } };
  const group = MENU.find(([, items]) => items.some(p => p[0] === id))?.[0] ?? '';
  return (<div className="shell" data-tone={TONES[group]}>
    {open && <div className="scrim" onClick={() => setOpen(false)} />}
    <aside className={'side' + (open ? ' open' : '')}>
      <div className="brand"><Logo /><div>{PRODUCT}<small>{user.company}</small></div></div>
      <nav>{MENU.map(([group, items]) => {
        const visible = items.filter(p => p[4].includes(user.role));
        return visible.length > 0 && <div key={group} data-tone={TONES[group]}>{group && <h5>{group}</h5>}
          {visible.map(([path, name, Icon]) => <a key={path} href={'#/' + path} className={path === id ? 'on' : ''}><span><Icon size={15} /></span>{name}</a>)}
        </div>;
      })}</nav>
      <div className="side-foot">Company code <b>{user.companyCode}</b></div>
    </aside>
    <div className="main">
      <header className="top">
        <button className="icon menu-btn" onClick={() => setOpen(true)} aria-label="Menu"><Menu /></button>
        <button className="finder-btn" onClick={() => setFind(true)}><Search size={16} /><span>Search pages and people</span><kbd>Ctrl K</kbd></button>
        <div className="spacer" />
        <button className="icon" onClick={flip} aria-label="Switch light or dark" title="Light / dark">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
        <button className="icon" onClick={openBell} aria-label="Notifications"><Bell size={19} />{unread > 0 && <span className="dot">{unread}</span>}</button>
        <Avatar name={user.name} size={36} />
        <div className="who"><b>{user.name}</b><small>{user.empCode} · {user.role === 'HR' ? 'HR' : user.role[0] + user.role.slice(1).toLowerCase()}</small></div>
        <button className="icon" onClick={() => setPw(true)} aria-label="Change password" title="Change password"><KeyRound size={18} /></button>
        <button className="icon" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
        {bell && <div className="pop">{notes.data?.length ? notes.data.map(n => <a key={n.id} href={'#/' + (n.link || 'home')} className={n.is_read ? '' : 'new'}>{n.title}<small>{dateTime(n.created_at)}</small></a>) : <div className="empty"><p>No notifications</p></div>}</div>}
      </header>
      <main className="content">
        {lookups.data ? <View key={id} lookups={lookups.data} reloadLookups={lookups.reload} {...props} /> : <div className="empty"><p>{lookups.error || 'Loading…'}</p></div>}
      </main>
    </div>
    {find && <Finder pages={pages} close={() => setFind(false)} />}
    {pw && <Modal title="Change password" close={() => setPw(false)}><ChangePassword done={() => setPw(false)} /></Modal>}
  </div>);
}

function ChangePassword({ done }) {
  return <Form submitText="Update password" fields={[
    { name: 'currentPassword', label: 'Current password', type: 'password', required: true, full: true },
    { name: 'newPassword', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 10 characters, with a letter and a number.' },
  ]} submit={async body => { const r = await post('/auth/change-password', body); setToken(r.token); done(); }} />;
}

function Root() {
  const [user, setUser] = useState(null), [ready, setReady] = useState(false), [message, setMessage] = useState(null);
  const toast = useCallback((text, bad) => { setMessage({ text, bad }); setTimeout(() => setMessage(null), 3500); }, []);
  const refresh = useCallback(async () => {
    try { setUser(getToken() ? await api('/auth/me') : null); } catch { setUser(null); }
    setReady(true);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { document.title = user ? `${PRODUCT} · ${user.company}` : PRODUCT; }, [user]);
  const signOut = () => { setToken(''); location.hash = ''; setUser(null); };
  if (!ready) return null;
  return (<App.Provider value={{ user, toast, refresh }}>
    {!user ? <Login /> : user.mustChange ? <div className="auth single"><main><div className="auth-box"><Logo size={48} /><h1>Set your own password</h1><p>You signed in with a temporary password. Choose a new one to continue.</p><ChangePassword done={refresh} /><button className="link" onClick={signOut}>Sign out</button></div></main></div> : <Shell user={user} signOut={signOut} />}
    {message && <div className={'toast' + (message.bad ? ' bad' : '')} role="status">{message.text}</div>}
  </App.Provider>);
}
document.documentElement.dataset.theme = localStorage.getItem('aurqelo_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
createRoot(document.getElementById('root')).render(<Root />);
