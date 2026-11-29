// Pure parsing and selection, without network or file system, so it is testable.
// XMLTV is flat and regular enough for regular expressions; a real XML parser
// would be much slower on 60 MB per feed.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decode(s) {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] !== '#') return ENTITIES[e] ?? m;
      return String.fromCodePoint(
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)),
      );
    })
    .replace(/\\n/g, '\n')
    .trim();
}

// "20260930181500 +0000" -> ms since epoch
export function parseTime(s) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-])(\d\d)(\d\d)/.exec(s);
  if (!m) return Number.NaN;
  const [, y, mo, d, h, mi, se, sign, oh, om] = m;
  const off = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om));
  return Date.UTC(+y, mo - 1, +d, +h, +mi, +se) - off * 60000;
}

const partsFmt = new Map();
function zoneParts(ms, tz) {
  let f = partsFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    partsFmt.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute };
}

// Local wall-clock time in a time zone -> ms. Two steps are enough because
// 20:15 never falls into a DST transition.
export function zonedToEpoch(y, m, d, h, mi, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const p = zoneParts(guess, tz);
  const off = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - guess;
  return guess - off;
}

export function isoDate(ms, tz) {
  const p = zoneParts(ms, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function hhmm(ms, tz) {
  const p = zoneParts(ms, tz);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

// File name of a programme image built ahead: its source URL without the
// scheme, or '' when that gets too long for a file name. The app derives the
// same name (own() in src/index.html), so both must change together.
export function thumbName(src) {
  const name = src.replace(/[^A-Za-z0-9]+/g, '-');
  return name && name.length <= 150 ? `${name}.webp` : '';
}

// The feeds are third-party data and the app puts image addresses into its
// HTML: only a plain https URL is kept, in its normalised form (quotes, angle
// brackets and spaces come out percent-encoded), anything else is no image.
export function imageUrl(s) {
  const u = URL.parse(s.replace(/^http:\/\//i, 'https://'));
  if (u?.protocol !== 'https:' || u.username || u.password) return '';
  return u.href.replace(/['\\`]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function slug(name) {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/&amp;/g, '')
    .replace(/[^a-z0-9+]/g, '');
}

// The AT feed is all caps: "OBERÖSTERREICH TV" -> "Oberösterreich TV".
// Short words and words with digits are usually abbreviations and stay.
export function prettyName(n) {
  if (n !== n.toUpperCase() || !/[A-ZÄÖÜ]{4}/.test(n)) return n;
  return n.replace(/[A-ZÄÖÜ]{4,}/g, (w) => w[0] + w.slice(1).toLowerCase()).replace(/\bSKY\b/, 'Sky');
}

export function parseChannels(xml) {
  const out = new Map();
  for (const m of xml.matchAll(/<channel id="([^"]+)">[\s\S]*?<display-name[^>]*>([^<]+)</g)) {
    out.set(decode(m[1]), decode(m[2]));
  }
  return out;
}

export function* programmes(xml) {
  const re = /<programme start="([^"]+)" stop="([^"]+)" channel="([^"]+)">([\s\S]*?)<\/programme>/g;
  for (const m of xml.matchAll(re)) {
    yield { start: parseTime(m[1]), stop: parseTime(m[2]), channel: decode(m[3]), body: m[4] };
  }
}

const one = (body, tag) => {
  const m = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(body);
  return m ? decode(m[1]) : '';
};
const all = (body, tag) =>
  [...body.matchAll(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1]));

// Crew that some feeds wrongly list as <actor>.
const NOT_A_ROLE = /^(schnitt|kamera|musik|drehbuch|regie|produktion|buch)$/i;

export function parseBody(body) {
  const actors = [...body.matchAll(/<actor(?: role="([^"]*)")?>([^<]*)<\/actor>/g)]
    .filter((m) => !(m[1] && NOT_A_ROLE.test(decode(m[1]))))
    .map((m) => (m[1] ? { n: decode(m[2]), r: decode(m[1]) } : { n: decode(m[2]) }));
  const icon = /<icon src="([^"]+)"/.exec(body);
  const rating = /<rating system="IMDB">\s*<value>([^<]+)<\/value>/.exec(body);
  const year = /^\d{4}/.exec(one(body, 'date'));
  return {
    title: one(body, 'title'),
    sub: one(body, 'sub-title'),
    desc: one(body, 'desc'),
    year: year ? Number(year[0]) : null,
    genres: all(body, 'category'),
    directors: all(body, 'director'),
    actors,
    country: one(body, 'country'),
    episode: one(body, 'episode-num'),
    img: icon ? imageUrl(decode(icon[1])) : '',
    rating: rating ? Number.parseFloat(rating[1]) || null : null,
  };
}

const EMPTY = /kein programm|sendepause|programmhinweis/i;

export function isReal(p) {
  return p.title !== '' && !EMPTY.test(p.title) && !EMPTY.test(p.desc.slice(0, 60));
}

// Title key for matching two feeds: ignores punctuation and case.
export const titleKey = (t) => slug(t).slice(0, 24);

// Fills missing fields from a second feed without overwriting existing ones.
// The feeds differ in quality: DE has year and IMDb rating, AT often the cast.
export function enrich(a, b) {
  if (!b || titleKey(a.title) !== titleKey(b.title)) return a;
  const out = { ...a };
  for (const k of ['sub', 'desc', 'country', 'episode', 'img']) if (!out[k]) out[k] = b[k];
  for (const k of ['year', 'rating']) if (out[k] == null) out[k] = b[k];
  for (const k of ['genres', 'directors', 'actors']) if (!out[k].length) out[k] = b[k];
  if (b.desc.length > out.desc.length * 2) out.desc = b.desc;
  return out;
}
