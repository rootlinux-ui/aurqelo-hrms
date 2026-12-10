import React, { useState } from 'react';
import { date } from './ui.jsx';

// Stacked daily bars: on time and late, with hover details and a table view.
export function AttendanceChart({ data }) {
  const [tip, setTip] = useState(null), [table, setTable] = useState(false);
  const max = Math.max(4, ...data.map(d => d.present));
  const top = Math.ceil(max / 4) * 4;
  return (<>
    <div className="legend"><span><i className="s1" />On time</span><span><i className="s2" />Late</span><button className="link" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show numbers'}</button></div>
    {table ? <div className="scroll"><table><thead><tr><th>Day</th><th>On time</th><th>Late</th></tr></thead><tbody>{data.map(d => <tr key={d.day}><td>{date(d.day)}</td><td>{d.present - d.late}</td><td>{d.late}</td></tr>)}</tbody></table></div> :
      <div className="chart" onMouseLeave={() => setTip(null)}>
        <div className="grid-lines">{[1, 0.5, 0].map(f => <div key={f}><span>{top * f}</span></div>)}</div>
        <div className="bars">{data.map((d, i) => <button key={d.day} className="col" onMouseEnter={() => setTip(i)} onFocus={() => setTip(i)} onBlur={() => setTip(null)} aria-label={`${date(d.day)}: ${d.present - d.late} on time, ${d.late} late`}>
          <div className="stack" style={{ height: (d.present / top) * 100 + '%', animationDelay: i * 30 + 'ms' }}>
            {d.late > 0 && <i className="s2" style={{ flexGrow: d.late }} />}{d.present - d.late > 0 && <i className="s1" style={{ flexGrow: d.present - d.late }} />}
          </div>
          <small>{new Date(d.day + 'T00:00:00').getDate()}</small>
          {tip === i && <div className={'tip' + (i > data.length - 4 ? ' left' : '')}><b>{date(d.day)}</b><span>{d.present - d.late} on time</span><span>{d.late} late</span></div>}
        </button>)}</div>
      </div>}
  </>);
}

export function BarList({ data }) {
  const max = Math.max(1, ...data.map(d => d.count));
  return <div className="hbars">{data.map((d, i) => <div key={d.name} title={`${d.name}: ${d.count}`}><span>{d.name}</span><div><i style={{ width: (d.count / max) * 100 + '%', animationDelay: i * 60 + 'ms' }} /></div><b>{d.count}</b></div>)}</div>;
}

export function LeaveRings({ balances }) {
  return <div className="rings">{balances.filter(b => b.paid).map((b, i) => {
    const left = b.total > 0 ? Math.max(0, Math.min(1, b.available / b.total)) : 0;
    return <figure key={b.id}>
      <svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="32" className="track" /><circle cx="40" cy="40" r="32" className={`value hue${i % 3}`} pathLength="100" strokeDasharray={`${left * 100} 100`} /><text x="40" y="46" textAnchor="middle">{b.available}</text></svg>
      <figcaption><b>{b.name}</b><small>of {b.total} days left</small></figcaption>
    </figure>;
  })}</div>;
}
