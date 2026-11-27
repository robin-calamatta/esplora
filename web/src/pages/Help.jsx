import { Sheet } from '../components.jsx';

const STEPS = [
  ['🔥', 'Deals', 'Everything Esplora found: flights, hotels, packages, cruises, events and food. Tap the category chips to switch, and “🌍 Anywhere ▾” to narrow to a country, city or near you.'],
  ['✨', 'For you vs. Biggest drops', '“For you” shows what fits your settings, best deals first. “Biggest drops” shows the largest price cuts, “Cheapest” the lowest prices.'],
  ['👆', 'Tap any deal', 'See the price history and how it compares to normal. The orange button takes you to the deal (“Open ↗” on the card does the same). Save it, share it with friends, or tap “I grabbed it”.'],
  ['🔔', 'Price alerts', 'Turn on alerts and Esplora pings your phone when something drops well below its normal price. Choose how big a drop counts in Settings → When to alert me.'],
  ['🎁', 'Free', 'Free events, admissions and giveaways. Found something free? Tap Post to share it.'],
  ['👥', 'Friends & groups', 'People: add friends and make groups (e.g. “Cancún crew”) that get the same deal alerts. Feed: see what friends share and grab, plus tickets people are giving away. Inbox: your alerts and messages.'],
  ['⚙️', 'Settings (tap your picture)', '“Where you live” is for local stuff like events, food and free. “Flying from” is your airport for flight deals. Everything else is optional.'],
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
