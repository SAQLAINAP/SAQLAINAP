// One contribution heatmap for a whole year across several GitHub accounts
// -> ../../assets/year-<year>.svg
//   GH_PULSE=<github credential> node tools/readme/year.mjs [year]
// Contribution calendars are public (private work shows as counts only when
// an account has "private contributions" switched on), so any token works.

import { writeFileSync } from 'node:fs';
import { C, text, measure, rect, card, canvas, heading, svg } from './lib.mjs';

const YEAR = process.argv[2] || '2026';
const ACCOUNTS = [
  // shades: light -> dark, one per activity level
  { login: 'SAQLAINAP', label: 'PERSONAL', shades: ['#fbeeb0', '#f9dc5c', '#e9b90c', '#a87f05'] },
  { login: 'saqlainplivo', label: 'PLIVO', shades: ['#f9cce2', '#f290c1', '#e0458f', '#9c1d5a'] },
  { login: 'saqlainlyzr', label: 'LYZR AI', shades: ['#c2f1f9', '#74dcef', '#1fb8d4', '#0b7184'] },
];
const cred = process.env.GH_PULSE;
if (!cred) { console.error('GH_PULSE is not set'); process.exit(1); }

const QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { contributionsCollection(from: $from, to: $to) {
    contributionCalendar { weeks { contributionDays { date contributionCount } } } } }
}`;

const perDay = {}; // date -> { login: count }
for (const a of ACCOUNTS) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cred, 'Content-Type': 'application/json', 'User-Agent': 'saqlainap-readme-year' },
    body: JSON.stringify({ query: QUERY, variables: { login: a.login, from: `${YEAR}-01-01T00:00:00Z`, to: `${YEAR}-12-31T23:59:59Z` } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) { console.error(a.login, JSON.stringify(json.errors || json)); process.exit(1); }
  for (const w of json.data.user.contributionsCollection.contributionCalendar.weeks)
    for (const d of w.contributionDays) if (d.date.startsWith(YEAR)) (perDay[d.date] ??= {})[a.login] = d.contributionCount;
}

const dates = Object.keys(perDay).sort();
const total = (d) => ACCOUNTS.reduce((n, a) => n + (perDay[d][a.login] || 0), 0);
const sum = dates.reduce((n, d) => n + total(d), 0);
const active = dates.filter((d) => total(d) > 0).length;
const busiest = dates.reduce((b, d) => (total(d) > total(b) ? d : b), dates[0]);
let longest = 0, run = 0;
for (const d of dates) { run = total(d) ? run + 1 : 0; longest = Math.max(longest, run); }
const byAcc = Object.fromEntries(ACCOUNTS.map((a) => [a.login, dates.reduce((n, d) => n + (perDay[d][a.login] || 0), 0)]));
const fmtDay = (d) => new Date(d + 'T00:00:00Z').toLocaleString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase();

// ---- render ---------------------------------------------------------------------
// One heatmap: each day's square is split between the accounts that worked that
// day, in proportion, and its shade shows how busy the day was overall.
const W = 1200, H = 470;
let s = canvas(W, H) + heading('08', `${YEAR} IN CODE`, '// three accounts, one year', W);

const hx = 40, hy = 100, hw = 1108, hh = 330;
s += card(hx, hy, hw, hh, { shadow: C.lime, off: 10 });
const facts = [`${sum.toLocaleString('en-US')} CONTRIBUTIONS`, `${active} ACTIVE DAYS`, `BUSIEST DAY ${total(busiest)} (${fmtDay(busiest)})`, `LONGEST STREAK ${longest}D`];
let fx = hx + 24;
facts.forEach((f, i) => {
  s += text(f, fx, hy + 38, { size: 14, fill: C.ink, ls: 1 });
  fx += measure(f, { size: 14, ls: 1 }) + 18;
  if (i < facts.length - 1) { s += text('·', fx - 12, hy + 38, { size: 14, fill: C.grey }); fx += 6; }
});

const counts = dates.map(total).filter((c) => c > 0).sort((a, b) => a - b);
const q = (p) => counts[Math.min(counts.length - 1, Math.floor(p * counts.length))] || 1;
const cuts = [q(0.25), q(0.5), q(0.75)];
const level = (c) => (c <= cuts[0] ? 0 : c <= cuts[1] ? 1 : c <= cuts[2] ? 2 : 3);
const EMPTY = '#e8dfd2';
const cell = 15, gap = 4.5, gx = hx + 56, gy = hy + 72;
const jan1 = new Date(`${YEAR}-01-01T00:00:00Z`).getUTCDay();
['MON', 'WED', 'FRI'].forEach((d, i) => { s += text(d, hx + 18, gy + (1 + i * 2) * (cell + gap) + 11, { size: 9, fill: C.grey }); });
let lastMonth = -1;
dates.forEach((d, i) => {
  const dt = new Date(d + 'T00:00:00Z');
  const x = gx + Math.floor((i + jan1) / 7) * (cell + gap), y = gy + dt.getUTCDay() * (cell + gap);
  const t = total(d);
  if (!t) s += rect(x, y, cell, cell, EMPTY);
  else {
    const lv = level(t);
    let sy = y;
    ACCOUNTS.forEach((a) => {
      const v = perDay[d][a.login] || 0;
      if (!v) return;
      const h = (cell * v) / t;
      s += rect(x, sy, cell, h, a.shades[lv]);
      sy += h;
    });
  }
  if (dt.getUTCMonth() !== lastMonth) {
    lastMonth = dt.getUTCMonth();
    s += text(dt.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase(), x, gy + 7 * (cell + gap) + 14, { size: 10, fill: C.grey });
  }
});

// Legend: one shade ramp per account, with its total and share.
const ly = gy + 7 * (cell + gap) + 46;
s += `<rect x="${hx + 24}" y="${ly - 22}" width="${hw - 48}" height="2" fill="${C.ink}" opacity="0.12"/>`;
const colW = (hw - 48) / ACCOUNTS.length;
ACCOUNTS.forEach((a, i) => {
  const x = hx + 24 + i * colW, n = byAcc[a.login];
  a.shades.forEach((c, k) => { s += rect(x + k * 18, ly, 14, 14, c); });
  s += text(a.label, x + 84, ly + 12, { size: 13, fill: C.ink });
  s += text(`${n} · ${Math.round((100 * n) / (sum || 1))}%`, x + 84 + measure(a.label, { size: 13 }) + 12, ly + 12, { font: 'monoR', size: 13, fill: C.grey });
  s += text(`@${a.login}`, x + 84, ly + 32, { font: 'monoR', size: 11, fill: C.grey });
});
s += text('LIGHT → DARK = QUIETER → BUSIER DAY · SPLIT SQUARE = SEVERAL ACCOUNTS THAT DAY', hx + hw - 24, hy + hh - 16, { size: 9, fill: C.grey, anchor: 'end' });

const out = svg(W, H, s, { title: `${YEAR} in code: ${sum} contributions across ${ACCOUNTS.map((a) => `@${a.login} (${byAcc[a.login]})`).join(', ')}; ${active} active days, busiest day ${busiest} with ${total(busiest)}, longest streak ${longest} days.` });
writeFileSync(new URL(`../../assets/year-${YEAR}.svg`, import.meta.url), out);
console.log(`year-${YEAR}.svg: ${sum} contributions, ${active} active days, busiest ${busiest} (${total(busiest)}), streak ${longest}, ${ACCOUNTS.map((a) => a.login + ' ' + byAcc[a.login]).join(', ')}`);
