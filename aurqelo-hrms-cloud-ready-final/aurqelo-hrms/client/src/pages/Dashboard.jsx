import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, CalendarPlus, Receipt, Wallet, LifeBuoy, Mail, Contact, Users, UserCheck, Palmtree, Inbox, Briefcase, FileSignature, DoorOpen, LogIn, LogOut, PartyPopper, Cake } from 'lucide-react';
import { post } from '../api.js';
import { Card, Action, Empty, useApp, useData, date, clock } from '../ui.jsx';
import { Avatar, DayDial, celebrate, nowMinutes } from '../brand.jsx';
import { AttendanceChart, BarList, LeaveRings } from '../charts.jsx';

const go = path => () => { location.hash = '#/' + path; };
const daypart = now => (now < 300 || now >= 1200 ? 'night' : now < 720 ? 'morning' : now < 1020 ? 'day' : 'evening');
const minutesOf = (value, tz) => value ? ((h, m) => h * 60 + m)(...clock(value, tz).split(':').map(Number)) : null;

// The banner at the top of Home and My attendance: greeting, check-in button and the day dial.
export function PunchCard({ greet }) {
  const { user } = useApp();
  const { data, reload } = useData('/attendance/today');
  const [now, setNow] = useState(() => nowMinutes(user.timezone));
  useEffect(() => { const t = setInterval(() => setNow(nowMinutes(user.timezone)), 15000); return () => clearInterval(t); }, [user.timezone]);
  const r = data?.record, done = r?.check_out;
  const part = daypart(now);
  const hello = { morning: 'Good morning', day: 'Good afternoon', evening: 'Good evening', night: 'Hello' }[part];
  const status = !data ? ' ' : done ? `You worked from ${clock(r.check_in, user.timezone)} to ${clock(r.check_out, user.timezone)}. Enjoy your time off.`
    : r?.check_in ? `Checked in at ${clock(r.check_in, user.timezone)}${r.late_minutes ? `, ${r.late_minutes} minutes after shift start` : ', right on time'}.`
      : 'You have not checked in yet.';
  return (<section className={'hero ' + part}>
    <div>
      <h1>{greet ? `${hello}, ${user.name.split(' ')[0]}` : "Today's attendance"}</h1>
      <p className="hero-date">{new Date().toLocaleDateString('en-GB', { timeZone: user.timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <p>{status}</p>
      {data && !done && <Action className="btn big sun" text={<>{r?.check_in ? <LogOut size={18} /> : <LogIn size={18} />}{r?.check_in ? 'Check out' : 'Check in'}</>}
        run={async () => { await post('/attendance/punch'); celebrate(); }} done={reload} />}
    </div>
    <DayDial shift={data?.shift} now={now} checkIn={minutesOf(r?.check_in, user.timezone)} checkOut={minutesOf(r?.check_out, user.timezone)} />
  </section>);
}

const Tile = ({ tone, icon: Icon, title, value, note, to }) => (
  <button className={'tile ' + tone} onClick={to && go(to)} disabled={!to}>
    <span className="tile-icon"><Icon size={19} /></span><b>{value ?? '–'}</b><span>{title}</span>{note && <small>{note}</small>}
  </button>
);

export default function Dashboard() {
  const { user } = useApp();
  const { data: d, error } = useData('/dashboard');
  const approvals = useData(user.role === 'EMPLOYEE' ? null : '/approvals');
  const waiting = approvals.data ? Object.values(approvals.data).flat().length : null;
  const setup = d?.setup && [
    ['Check your departments, locations and shifts', true, 'setup'], ['Add your employees, one by one or from Excel', d.setup.employees, 'people'],
    ['Set who reports to whom', d.setup.managers, 'people'], ['Add this year’s holidays', d.setup.holidays, 'setup'], ['Enter salaries for payroll', d.setup.salaries, 'payroll'],
  ];
  const quick = [['leave', 'Apply leave', CalendarPlus, 'iris'], ['expenses', 'Claim expense', Receipt, 'coral'], ['payslips', 'Payslips', Wallet, 'teal'], ['helpdesk', 'Get help', LifeBuoy, 'amber'], ['letters', 'Request letter', Mail, 'violet'], ['directory', 'Find a colleague', Contact, 'blue']];
  const todo = [['tasks', 'joining or exit task(s)', 'profile'], ['training', 'training course(s) to finish', 'training'], ['reviews', 'self review(s) to write', 'performance']].filter(([k]) => d?.todo[k]);
  return (<>
    <PunchCard greet />
    {error && <div className="alert">{error}</div>}
    <div className="quick">{quick.map(([path, text, Icon, tone]) => <button key={path} className={tone} onClick={go(path)}><span><Icon size={20} /></span>{text}</button>)}</div>
    {setup && setup.some(s => !s[1]) && <Card title="Getting started">
      <div className="list">{setup.map(([text, ok, path]) => <div key={text}><span className="row">{ok ? <CheckCircle2 size={18} color="#0f9d6e" /> : <Circle size={18} color="#a5a0c0" />}{text}</span>{!ok && <button className="btn small ghost" onClick={go(path)}>Do this</button>}</div>)}</div>
    </Card>}
    {d?.team && <div className="tiles">
      <Tile tone="iris" icon={Users} title={user.role === 'MANAGER' ? 'People in my team' : 'Employees'} value={d.team.headcount} note={`${d.team.joiners} joined this month`} />
      <Tile tone="teal" icon={UserCheck} title="Checked in today" value={d.team.present} to={user.role === 'PAYROLL' ? undefined : 'team-attendance'} />
      <Tile tone="amber" icon={Palmtree} title="On leave today" value={d.team.on_leave} />
      <Tile tone="coral" icon={Inbox} title="Waiting for you" value={waiting} to="approvals" />
      {d.hr && <><Tile tone="violet" icon={LifeBuoy} title="Open help tickets" value={d.hr.tickets} to="helpdesk" /><Tile tone="blue" icon={Briefcase} title="Open jobs" value={d.hr.jobs} to="recruitment" />
        <Tile tone="teal" icon={FileSignature} title="Letter requests" value={d.hr.letters} to="letters-admin" /><Tile tone="coral" icon={DoorOpen} title="Exits in progress" value={d.hr.exits} to="exits" /></>}
    </div>}
    {d?.charts && <div className="split">
      <Card title="Attendance, last 14 working days">{d.charts.trend.length ? <AttendanceChart data={d.charts.trend} /> : <Empty text="Attendance will appear here after people check in." />}</Card>
      <Card title="People by department">{d.charts.departments.length ? <BarList data={d.charts.departments} /> : <Empty />}</Card>
    </div>}
    <div className="cols">
      <Card title="My leave" extra={<button className="btn small" onClick={go('leave')}>Apply leave</button>}>{d && <LeaveRings balances={d.balances} />}</Card>
      <Card title="To do">
        {todo.length ? <div className="list">{todo.map(([k, text, path]) => <div key={k}><span>{d.todo[k]} {text}</span><button className="btn small ghost" onClick={go(path)}>Open</button></div>)}</div>
          : d && <div className="empty cheer"><PartyPopper size={28} /><p>You are all caught up.</p></div>}
      </Card>
      <Card title="Announcements">{d?.announcements.length ? <div className="list">{d.announcements.map(a => <div key={a.id} className="notice"><div><b>{a.title}</b><p className="off">{a.body}</p></div></div>)}</div> : <Empty text="No announcements yet." />}</Card>
      <Card title="Upcoming holidays">{d?.holidays.length ? <div className="list">{d.holidays.map(h => <div key={h.name + h.holiday_date}><span className="row"><span className="cal"><b>{h.holiday_date.slice(8)}</b>{new Date(h.holiday_date + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short' })}</span>{h.name}</span><small>{date(h.holiday_date)}</small></div>)}</div> : <Empty text="No holidays added." />}</Card>
      {d?.birthdays.length > 0 && <Card title="Birthdays this week"><div className="list">{d.birthdays.map(b => <div key={b.name}><span className="row"><Avatar name={b.name} />{b.name}</span><span className="row"><Cake size={15} />{b.day}</span></div>)}</div></Card>}
    </div>
  </>);
}
