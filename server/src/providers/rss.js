// Generic RSS/Atom deal-feed reader. This is how you plug in "many, many" sources without writing code:
// flight-deal blogs, cruise last-minute pages, restaurant promo feeds, city "free this weekend" feeds, etc.
// Configure with DEAL_FEEDS='[{"url":"https://…/feed","category":"cruise","name":"…"}]'
import { XMLParser } from 'fast-xml-parser';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { audienceFrom } from './util.js';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' });
const priceRe = /(?:CA?\$|US\$|\$|€|£)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{1,5}(?:\.\d{2})?)/;
const wasRe = /(?:was|reg\.?|regular(?:ly)?|normally|usually)\s*(?:CA?\$|\$|€|£)\s?(\d{1,3}(?:,\d{3})+|\d{1,5})/i;
const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function guessCategory(text, fallback) {
  const t = text.toLowerCase();
  if (/\bfree\b|no cost|complimentary/.test(t) && !/free (wifi|breakfast|cancellation|checked bag)/.test(t)) return 'free';
  if (/cruise|sailing|royal caribbean|carnival|norwegian cruise/.test(t)) return 'cruise';
  if (/all[- ]inclusive|vacation package|flight \+ hotel|package/.test(t)) return 'package';
  if (/hotel|resort|suite|nights? stay/.test(t)) return 'hotel';
  if (/flight|fare|round[- ]trip|nonstop|airline/.test(t)) return 'flight';
  if (/restaurant|dinner|lunch|brunch|% off food|meal|pizza|burger/.test(t)) return 'restaurant';
  if (/concert|tickets?|show|festival|game/.test(t)) return 'event';
  return fallback || 'package';
}

const gnews = (q, region = 'CA') => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:7d`)}` +
  (region === 'US' ? '&hl=en-US&gl=US&ceid=US:en' : '&hl=en-CA&gl=CA&ceid=CA:en');

// Deal news that works everywhere, with no keys: travel sales get written up quickly, so this catches the big ones.
const BUILT_IN = [
  { url: gnews('"cruise deal" OR "cruise sale" OR "last-minute cruise"'), category: 'cruise', name: 'Cruise deals (CA)' },
  { url: gnews('"cruise deal" OR "cruise sale" OR "cruise discount"', 'US'), category: 'cruise', name: 'Cruise deals (US)' },
  { url: gnews('"all-inclusive" (deal OR sale OR discount)'), category: 'package', name: 'All-inclusive deals' },
  { url: gnews('"vacation package" (deal OR sale) OR "vacation sale"'), category: 'package', name: 'Vacation package deals' },
  { url: gnews('"hotel deal" OR "hotel sale" OR "hotel discount" OR "hotel promo"'), category: 'hotel', name: 'Hotel deals (CA)' },
  { url: gnews('"hotel deal" OR "hotel sale" OR "hotel flash sale"', 'US'), category: 'hotel', name: 'Hotel deals (US)' },
  { url: gnews('"seat sale" OR "flight deal" OR "airfare sale" OR "cheap flights"'), category: 'flight', name: 'Flight deals (CA)' },
  { url: gnews('"flight deal" OR "airfare sale" OR "fare sale"', 'US'), category: 'flight', name: 'Flight deals (US)' },
  { url: gnews('"restaurant deal" OR "food deal" OR "BOGO" OR "half-price" restaurant OR "kids eat free"'), category: 'restaurant', name: 'Food deals (CA)' },
  { url: gnews('"food deals" OR "restaurant deals" OR "free food" OR "BOGO"', 'US'), category: 'restaurant', name: 'Food deals (US)' },
  { url: gnews('"free admission" OR "free event" OR "free entry" OR "free concert" OR "free skating"'), category: 'free', name: 'Free events (CA)' },
  { url: gnews('"free admission" OR "free day" OR "free concert" OR "freebies"', 'US'), category: 'free', name: 'Free stuff (US)' },
  { url: gnews('"tickets on sale" OR "presale" OR "cheap tickets" concert OR tour'), category: 'event', name: 'Ticket news (CA)' },
];
const allFeeds = () => [...(config.defaultFeeds ? BUILT_IN : []), ...config.rssFeeds];

export default {
  name: 'rss',
  label: 'Deal feeds (RSS)',
  enabled: () => allFeeds().length > 0,
  async fetch() {
    const out = [];
    for (const f of allFeeds()) {
      try {
        const r = await fetch(f.url, { headers: { 'User-Agent': 'EsploraDeals/1.0' } });
        if (!r.ok) throw new Error(`${r.status}`);
        const x = parser.parse(await r.text());
        const items = x?.rss?.channel?.item || x?.feed?.entry || [];
        for (const it of [].concat(items).slice(0, 40)) {
          let title = strip(it.title?.['#text'] ?? it.title);
          const publisher = strip(it.source?.['#text'] ?? '') || (title.match(/ - ([^-]{2,40})$/)?.[1] ?? '');
          if (publisher) title = title.replace(new RegExp(` - ${publisher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '');
          const desc = strip(it.description ?? it.summary?.['#text'] ?? it.summary ?? it.content?.['#text'] ?? '');
          const link = typeof it.link === 'string' ? it.link : it.link?.href || [].concat(it.link || [])[0]?.href || '';
          const text = `${title} ${desc}`;
          const price = text.match(priceRe)?.[1]; const was = text.match(wasRe)?.[1];
          const cat = f.category === 'auto' || !f.category ? guessCategory(text) : f.category;
          const pub = it.pubDate || it.published || it.updated;
          if (pub && Date.now() - new Date(pub) > 14 * 864e5) continue; // deals go stale fast
          out.push({
            source: 'rss', external_id: crypto.createHash('sha1').update(link || title).digest('hex').slice(0, 16),
            category: cat, title, subtitle: [publisher || f.name || new URL(f.url).hostname, desc && !title.toLowerCase().startsWith(desc.replace(/(\.\.\.|…)$/, '').toLowerCase().slice(0, 40)) ? desc.slice(0, 120) : ''].filter(Boolean).join(' · '),
            url: link, image: it.enclosure?.url || it['media:content']?.url || '',
            price: cat === 'free' ? 0 : price ? Number(price.replace(/,/g, '')) : null, original_price: was ? Number(was.replace(/,/g, '')) : null,
            city: f.city || '', lat: f.lat ?? null, lon: f.lon ?? null, audience: audienceFrom(text),
            tags: ['feed'], expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
          });
        }
      } catch (e) { console.warn(`[rss] ${f.url}: ${e.message}`); }
    }
    return out;
  },
};
