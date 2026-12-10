import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { useData } from './ui.jsx';
import { Avatar } from './brand.jsx';

// Ctrl+K: jump to any page, or look up a colleague.
export default function Finder({ pages, close }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0);
  const people = useData('/directory');
  const text = q.trim().toLowerCase();
  const results = [
    ...pages.filter(p => p[1].toLowerCase().includes(text)).slice(0, text ? 6 : 8).map(([path, name, Icon]) => ({ key: path, name, icon: <Icon size={16} />, to: path })),
    ...(text ? (people.data || []).filter(p => p.name.toLowerCase().includes(text)).slice(0, 5).map(p => ({ key: 'p' + p.id, name: p.name, note: [p.designation, p.phone].filter(Boolean).join(', '), icon: <Avatar name={p.name} size={26} />, to: 'directory' })) : []),
  ];
  const pick = r => { if (!r) return; location.hash = '#/' + r.to; close(); };
  const keys = e => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
    if (e.key === 'Enter') pick(results[at]);
  };
  return (<div className="backdrop top-align" onMouseDown={e => e.target === e.currentTarget && close()}>
    <div className="finder" role="dialog" aria-label="Search">
      <label><Search size={18} /><input autoFocus placeholder="Type a page or a person's name" value={q} onChange={e => { setQ(e.target.value); setAt(0); }} onKeyDown={keys} /></label>
      {results.map((r, i) => <button key={r.key} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => pick(r)}>{r.icon}<span>{r.name}</span><small>{r.note}</small></button>)}
      {!results.length && <p className="empty">No matches.</p>}
    </div>
  </div>);
}
