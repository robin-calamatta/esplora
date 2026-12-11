import { Sheet } from '../components.jsx';

const STEPS = [
  ['🔎', 'Search and pick a trip', 'Type a city, artist, team or hotel in the search box. “Leaving from” is the airport you fly out of; “Going to” is where you want to go (or Anywhere). Pick a destination and Esplora checks live prices right away.'],
  ['⚙️', 'Filters', 'Tap “Filters” to pick dates, a max price, how much cheaper than usual, nonstop flights, trip length, hotel stars or kind of event. Tap it again to hide the panel; what’s switched on stays as chips you can ✕ off.'],
  ['👤', 'Who’s travelling', 'Set adults and children once. Flight and ticket prices show the total for your group, hotels are re-checked for your group, and booking links open with everyone filled in.'],
  ['📉', 'What “−38%” means', 'How much cheaper this is than usual: other dates on the same flight route, similar hotels in the same city, the average ticket for an event, or prices Esplora has seen before. Tap a deal to see what it’s compared to.'],
  ['👆', 'Tap any deal', 'Details in plain words, every date with its price, and the button that takes you to book. Save it, share it with friends, or tap “I grabbed it”.'],
  ['🔔', 'Price alerts', 'Turn on alerts and Esplora pings your phone when something is well below its usual price. On any deal, tap “Alert me if it drops” to watch that exact trip, hotel or event.'],
  ['💲', 'Real prices only', 'Everything you see has a real price from the seller. Events whose seller hides prices stay out unless you switch on “Also show things without a listed price” in Filters.'],
  ['👥', 'Friends, groups, free stuff', 'People: add friends and make groups that share alerts. Feed: what friends grab and share. Free: free events and giveaways near you.'],
];

export default function HelpSheet({ open, onClose }) {
  return (<Sheet open={open} onClose={onClose}>
    <h2>How Esplora works</h2>
    <p className="muted" style={{ marginTop: 0 }}>It watches prices around the clock and tells you when something’s actually cheap.</p>
    {STEPS.map(([e, t, d]) => (
      <div key={t} style={{ display: 'flex', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
        <span style={{ fontSize: 24, width: 32, textAlign: 'center', flex: 'none' }}>{e}</span>
        <div><b style={{ fontSize: 15 }}>{t}</b><div style={{ fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.45, marginTop: 2 }}>{d}</div></div>
      </div>))}
    <button className="btn block" style={{ marginTop: 16 }} onClick={onClose}>Got it</button>
    <p className="muted" style={{ textAlign: 'center', marginBottom: 0 }}>Open this again any time with the <b>?</b> button at the top.</p>
  </Sheet>);
}
