import React from 'react';

export const PRODUCT = 'Aurqelo';
export const Logo = ({ size = 38 }) => <img src="/logo.svg" width={size} height={size} alt="" />;

const HUES = [255, 170, 345, 30, 205, 290, 135, 5];
export function Avatar({ name = '', size = 30 }) {
  const hue = HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return <span className="avatar" style={{ '--h': hue, width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">{initials}</span>;
}

export function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#5B3DF5', '#FF6B6B', '#FFC53D', '#12B8A6', '#C84BD8'];
  const box = document.createElement('div');
  box.className = 'confetti';
  for (let i = 0; i < 70; i++) {
    const bit = document.createElement('i');
    bit.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.25}s;--dx:${Math.random() * 160 - 80}px;--r:${Math.random() * 720}deg`;
    box.appendChild(bit);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2200);
}

export const nowMinutes = tz => {
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
  return h * 60 + m;
};
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

// 24-hour dial: midnight at the bottom, noon at the top. Shows the shift, the check-in and the time now.
export function DayDial({ shift, checkIn, checkOut, now }) {
  const R = 84, C = 110;
  const point = (min, r = R) => { const a = (min / 1440) * 2 * Math.PI + Math.PI / 2; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
  const arc = (from, to) => {
    const span = (to - from + 1440) % 1440 || 1;
    const [x1, y1] = point(from), [x2, y2] = point(from + span);
    return `M${x1} ${y1} A${R} ${R} 0 ${span > 720 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const clockText = `${String(Math.floor(now / 60)).padStart(2, '0')}:${String(now % 60).padStart(2, '0')}`;
  return (<svg className="dial" viewBox="0 0 220 220" role="img" aria-label={`Time now ${clockText}${shift ? `, shift ${shift.start_time} to ${shift.end_time}` : ''}`}>
    <circle cx={C} cy={C} r={R} fill="none" stroke="#ffffff2e" strokeWidth="14" />
    {Array.from({ length: 24 }, (_, h) => { const [x1, y1] = point(h * 60, 99), [x2, y2] = point(h * 60, h % 6 ? 102 : 106); return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffffff90" strokeWidth={h % 6 ? 1 : 2} strokeLinecap="round" />; })}
    {shift && <path className="draw" pathLength="1" d={arc(toMin(shift.start_time), toMin(shift.end_time))} fill="none" stroke="#ffffffa6" strokeWidth="14" strokeLinecap="round" />}
    {checkIn != null && <path className="draw late-draw" pathLength="1" d={arc(checkIn, checkOut ?? now)} fill="none" stroke="#FFC53D" strokeWidth="8" strokeLinecap="round" />}
    {(() => { const [x, y] = point(now); return <g><circle className="pulse" cx={x} cy={y} r="9" fill="#fff" opacity=".45" /><circle cx={x} cy={y} r="7" fill="#FFC53D" stroke="#fff" strokeWidth="3" /></g>; })()}
    <text x={C} y={C + 4} textAnchor="middle" className="dial-time">{clockText}</text>
    <text x={C} y={C + 28} textAnchor="middle" className="dial-note">{shift ? `${shift.start_time} to ${shift.end_time}` : 'No shift today'}</text>
  </svg>);
}
