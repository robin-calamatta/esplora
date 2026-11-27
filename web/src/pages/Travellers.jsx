import { useEffect, useState } from 'react';
import { put } from '../api.js';
import { Sheet, useToast } from '../components.jsx';
import { useApp } from '../App.jsx';

export const partyLabel = (p) => {
  const a = p.adults || 1, k = (p.children || []).length;
  return `${a} adult${a > 1 ? 's' : ''}${k ? ` · ${k} child${k > 1 ? 'ren' : ''}` : ''}`;
};

const Step = ({ label, sub, value, set, min, max }) => (
  <div className="kv" style={{ alignItems: 'center' }}>
    <span><b>{label}</b>{sub && <><br /><span className="muted" style={{ fontSize: 12.5 }}>{sub}</span></>}</span>
    <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <button className="iconbtn" style={{ width: 36, height: 36 }} disabled={value <= min} onClick={() => set(value - 1)} aria-label={`Fewer ${label}`}>−</button>
      <b style={{ minWidth: 18, textAlign: 'center', fontSize: 17 }}>{value}</b>
      <button className="iconbtn" style={{ width: 36, height: 36 }} disabled={value >= max} onClick={() => set(value + 1)} aria-label={`More ${label}`}>＋</button>
    </span>
  </div>);

/** Who's travelling: adults + children (with ages, which airlines and hotels need) */
export default function TravellersSheet({ open, onClose, onSaved }) {
  const { me, refreshMe } = useApp(); const toast = useToast();
  const [adults, setAdults] = useState(1); const [kids, setKids] = useState([]);
  useEffect(() => { if (open) { setAdults(me.prefs.adults || 1); setKids(me.prefs.children || []); } }, [open]); // eslint-disable-line
  const save = async () => {
    try { await put('/prefs', { adults, children: kids }); await refreshMe(); toast(`Prices and links now for ${partyLabel({ adults, children: kids })}`); onSaved?.(); onClose(); }
    catch (e) { toast(e.message); }
  };
  return (<Sheet open={open} onClose={onClose}>
    <h2>Who’s travelling?</h2>
    <p className="muted" style={{ marginTop: 0 }}>Hotel prices are checked for your group, and booking links open with everyone filled in.</p>
    <div className="card" style={{ padding: '4px 14px' }}>
      <Step label="Adults" sub="18 and over" value={adults} set={setAdults} min={1} max={9} />
      <Step label="Children" sub="Under 18" value={kids.length} min={0} max={8}
        set={(n) => setKids((k) => (n > k.length ? [...k, 8] : k.slice(0, n)))} />
      {kids.map((age, i) => (
        <div key={i} className="kv" style={{ alignItems: 'center' }}>
          <span className="muted">Child {i + 1} age</span>
          <select className="input" style={{ width: 130, padding: '6px 8px' }} value={age} onChange={(e) => setKids(kids.map((x, j) => (j === i ? +e.target.value : x)))}>
            {Array.from({ length: 18 }, (_, a) => <option key={a} value={a}>{a === 0 ? 'Under 1' : `${a} year${a > 1 ? 's' : ''}`}{a < 2 ? ' (lap)' : ''}</option>)}
          </select>
        </div>))}
    </div>
    <p className="muted" style={{ fontSize: 12.5 }}>Flight deals show the price per person plus an estimated total for your group. The airline confirms the exact total.</p>
    <button className="btn block" onClick={save}>Save</button>
  </Sheet>);
}
