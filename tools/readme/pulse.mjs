// Live stats panel -> ../../assets/pulse.svg. Run daily by .github/workflows/pulse.yml.
//   GH_PULSE=<github credential> node tools/readme/pulse.mjs
// Replaces third-party stat cards so the numbers use the same design system.
// The heatmap and the contributions tile combine the public contribution
// calendars of all three accounts (private work shows as counts only).

import { writeFileSync } from 'node:fs';
import { C, text, measure, rect, card, canvas, heading, svg } from './lib.mjs';

const LOGIN = 'SAQLAINAP';
// shades: light -> dark, one per activity level
const ACCOUNTS = [
  { login: 'SAQLAINAP', label: 'PERSONAL', shades: ['#fbeeb0', '#f9dc5c', '#e9b90c', '#a87f05'] },
  { login: 'saqlainplivo', label: 'PLIVO', shades: ['#f9cce2', '#f290c1', '#e0458f', '#9c1d5a'] },
  { login: 'saqlainlyzr', label: 'LYZR AI', shades: ['#c2f1f9', '#74dcef', '#1fb8d4', '#0b7184'] },
];
const cred = process.env.GH_PULSE;
if (!cred) { console.error('GH_PULSE is not set'); process.exit(1); }

const QUERY = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    all: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
    own: repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100) {
      nodes { stargazerCount languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }
    }
  }
}`;
const CAL = `query($login: String!) {
  user(login: $login) { contributionsCollection { contributionCalendar { weeks { contributionDays { date contributionCount } } } } }
}`;

async function gql(query, login) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cred, 'Content-Type': 'application/json', 'User-Agent': 'saqlainap-readme-pulse' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) { console.error(login, JSON.stringify(json.errors || json)); process.exit(1); }
  return json.data.user;
}
const u = await gql(QUERY, LOGIN);

// Last year of contributions, per day, per account.
const perDay = {};
for (const a of ACCOUNTS) {
  const c = await gql(CAL, a.login);
  for (const w of c.contributionsCollection.contributionCalendar.weeks)
    for (const d of w.contributionDays) (perDay[d.date] ??= {})[a.login] = d.contributionCount;
}
const dates = Object.keys(perDay).sort();
const dayTotal = (d) => ACCOUNTS.reduce((n, a) => n + (perDay[d][a.login] || 0), 0);
const contribs = dates.reduce((n, d) => n + dayTotal(d), 0);
const activeDays = dates.filter((d) => dayTotal(d) > 0).length;
const busiest = dates.reduce((b, d) => (dayTotal(d) > dayTotal(b) ? d : b), dates[0]);
let longest = 0, run = 0;
for (const d of dates) { run = dayTotal(d) ? run + 1 : 0; longest = Math.max(longest, run); }
const byAcc = Object.fromEntries(ACCOUNTS.map((a) => [a.login, dates.reduce((n, d) => n + (perDay[d][a.login] || 0), 0)]));
const fmtDay = (d) => new Date(d + 'T00:00:00Z').toLocaleString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase();

const stars = u.own.nodes.reduce((a, r) => a + r.stargazerCount, 0);
const today = new Date().toISOString().slice(0, 10);
const langs = {};
for (const r of u.own.nodes) for (const e of r.languages.edges) langs[e.node.name] = (langs[e.node.name] || 0) + e.size;
const total = Object.values(langs).reduce((a, b) => a + b, 0) || 1;
const top = Object.entries(langs).sort((a, b) => b[1] - a[1]).slice(0, 5);
const other = 1 - top.reduce((a, [, v]) => a + v, 0) / total;

// ---- render ---------------------------------------------------------------------
const W = 1200, H = 764;
let s = canvas(W, H) + heading('07', 'GITHUB PULSE', `// refreshed ${today}`, W);
const tiles = [
  ['PUBLIC REPOS', u.all.totalCount, C.yellow],
  ['STARS EARNED', stars, C.lime],
  ['FOLLOWERS', u.followers.totalCount, C.pink],
  ['CONTRIBUTIONS · 1Y', contribs, C.cyan],
];
const tw = 257, tg = 26;
tiles.forEach(([label, n, sh], i) => {
  const x = 40 + i * (tw + tg), y = 100;
  s += card(x, y, tw, 124, { shadow: sh, off: 10 });
  s += text(label, x + 22, y + 34, { size: 12, fill: C.grey, ls: 1.5 });
  s += text(n.toLocaleString('en-US'), x + 20, y + 96, { font: 'display', size: 52, fill: C.ink });
});

// Heatmap: the last year, all three accounts. Each square is split between the
// accounts that worked that day; its shade shows how busy the day was overall.
const hx = 40, hy = 262, hw = 1108, hh = 224;
s += card(hx, hy, hw, hh, { shadow: C.yellow, off: 10 });
const facts = ['LAST 12 MONTHS · ALL ACCOUNTS', `${activeDays} ACTIVE DAYS`, `BUSIEST DAY ${dayTotal(busiest)} (${fmtDay(busiest)})`, `LONGEST STREAK ${longest}D`];
let fx = hx + 22;
facts.forEach((f, i) => {
  s += text(f, fx, hy + 32, { size: 12, fill: i ? C.ink : C.grey, ls: 1.5 });
  fx += measure(f, { size: 12, ls: 1.5 }) + 16;
  if (i < facts.length - 1) { s += text('·', fx - 10, hy + 32, { size: 12, fill: C.grey }); fx += 4; }
});
const counts = dates.map(dayTotal).filter((c) => c > 0).sort((a, b) => a - b);
const q = (p) => counts[Math.min(counts.length - 1, Math.floor(p * counts.length))] || 1;
const cuts = [q(0.25), q(0.5), q(0.75)];
const level = (c) => (c <= cuts[0] ? 0 : c <= cuts[1] ? 1 : c <= cuts[2] ? 2 : 3);
const cell = 15, gapC = 4.5, step = cell + gapC;
const firstDow = new Date(dates[0] + 'T00:00:00Z').getUTCDay();
const nCols = Math.ceil((dates.length + firstDow) / 7);
const gx = hx + 46 + Math.round((hw - 68 - (nCols * step - gapC)) / 2), gy = hy + 56;
['MON', 'WED', 'FRI'].forEach((d, i) => { s += text(d, hx + 18, gy + (1 + i * 2) * step + 11, { size: 9, fill: C.grey }); });
let lastMonth = -1;
dates.forEach((d, i) => {
  const dt = new Date(d + 'T00:00:00Z');
  const col = Math.floor((i + firstDow) / 7);
  const x = gx + col * step, y = gy + dt.getUTCDay() * step;
  const t = dayTotal(d);
  if (!t) s += rect(x, y, cell, cell, '#e8dfd2');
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
  // Month label on the first full column of each month.
  if (dt.getUTCMonth() !== lastMonth && dt.getUTCDay() === 0 && dt.getUTCDate() <= 7 && col < nCols - 1) {
    lastMonth = dt.getUTCMonth();
    s += text(dt.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase(), x, gy + 7 * step + 14, { size: 10, fill: C.grey });
  }
});

// Accounts: whose work the squares are, with each one's shade ramp.
const ay = 526, ah = 208, aw = 540;
s += card(hx, ay, aw, ah, { shadow: C.lime, off: 10 });
s += text('ACCOUNTS · LIGHT → DARK = QUIETER → BUSIER', hx + 22, ay + 32, { size: 12, fill: C.grey, ls: 1.5 });
ACCOUNTS.forEach((a, i) => {
  const y = ay + 76 + i * 46, n = byAcc[a.login];
  a.shades.forEach((c, k) => { s += rect(hx + 22 + k * 18, y - 12, 14, 14, c); });
  s += text(a.label, hx + 112, y, { size: 14, fill: C.ink });
  s += text(`@${a.login}`, hx + 112, y + 18, { font: 'monoR', size: 11, fill: C.grey });
  s += text(`${n} · ${Math.round((100 * n) / (contribs || 1))}%`, hx + aw - 22, y, { font: 'monoR', size: 13, fill: C.ink, anchor: 'end' });
});

// Languages.
const lx = 608, ly = ay, lw = 540, lh = ah;
s += card(lx, ly, lw, lh, { shadow: C.pink, off: 10 });
s += text('TOP LANGUAGES · PUBLIC REPOS', lx + 22, ly + 32, { size: 12, fill: C.grey, ls: 1.5 });
const pal = [C.yellow, C.lime, C.pink, C.cyan, C.violet];
let bx = lx + 22; const bw = lw - 44;
top.forEach(([, v], i) => { const w = bw * v / total; s += rect(bx, ly + 48, w, 18, pal[i]); bx += w; });
if (other > 0) s += rect(bx, ly + 48, bw * other, 18, C.tan);
s += `<rect x="${lx + 21}" y="${ly + 47}" width="${bw + 2}" height="20" fill="none" stroke="${C.ink}" stroke-width="2"/>`;
top.forEach(([name, v], i) => {
  const col = i < 3 ? 0 : 1, row = i < 3 ? i : i - 3;
  const x = lx + 22 + col * 260, y = ly + 104 + row * 32;
  s += rect(x, y - 11, 12, 12, pal[i]) + `<rect x="${x}" y="${y - 11}" width="12" height="12" fill="none" stroke="${C.ink}" stroke-width="1.5"/>`;
  s += text(name.toUpperCase(), x + 22, y, { size: 13, fill: C.ink, maxW: 150 });
  s += text(`${(100 * v / total).toFixed(1)}%`, x + 236, y, { font: 'monoR', size: 13, fill: C.ink, anchor: 'end' });
});

const out = svg(W, H, s, { title: `GitHub pulse: ${u.all.totalCount} public repos, ${stars} stars, ${u.followers.totalCount} followers, ${contribs} contributions in the last year across ${ACCOUNTS.map((a) => `@${a.login} (${byAcc[a.login]})`).join(', ')}; ${activeDays} active days, busiest day ${busiest} with ${dayTotal(busiest)}, longest streak ${longest} days. Top languages: ${top.map(([n, v]) => `${n} ${(100 * v / total).toFixed(0)}%`).join(', ')}.` });
writeFileSync(new URL('../../assets/pulse.svg', import.meta.url), out);
console.log(`pulse.svg: repos ${u.all.totalCount}, stars ${stars}, followers ${u.followers.totalCount}, contribs ${contribs} (${ACCOUNTS.map((a) => byAcc[a.login]).join('/')}), top ${top.map((t) => t[0]).join(',')}`);
