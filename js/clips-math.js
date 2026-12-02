// The sums behind the Clip stats page. Pure functions over { accounts, posts }, tested under Node.
//
// A post looks like { id, account, platform, at, url, text, viaApi, m } where m holds the numbers
// ({ views, likes, comments, shares, saves, reach, watch, avgWatch, completion, follows }) or is
// null when the platform has not reported any yet.

const DAY = 864e5;
const fmtCompact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
/** 1200 -> "1.2K" */
export const compact = (n) => fmtCompact.format(Math.round(n || 0));
/** Likes, comments, shares and saves as a share of views. */
export const engagement = (t) => (t.views ? (t.likes + t.comments + t.shares + t.saves) / t.views : 0);
/** Was this post published in the last `days` days? 0 means "any time". */
export const inRange = (p, days, now = Date.now()) => !days || (!!p.at && Date.parse(p.at) >= now - days * DAY);

const SUMMED = ['views', 'likes', 'comments', 'shares', 'saves', 'reach', 'watch', 'follows'];
const blank = () => ({ clips: 0, counted: 0, views: 0, likes: 0, comments: 0, shares: 0, saves: 0, reach: 0, watch: 0, follows: 0 });
function add(t, p) {
  t.clips++;
  if (!p.m) return t;
  t.counted++;
  for (const k of SUMMED) t[k] += p.m[k] || 0;
  return t;
}
function finish(t) {
  t.engagements = t.likes + t.comments + t.shares + t.saves;
  t.rate = engagement(t);
  t.avgViews = t.counted ? t.views / t.counted : 0; // averaged over clips that have numbers
  return t;
}
const totalsOf = (list) => finish(list.reduce(add, blank()));
const byViews = (a, b) => (b.m?.views || 0) - (a.m?.views || 0);
const byDate = (a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0);

/**
 * Everything the page shows for one period.
 * days: 7, 28, 90 or 0 for everything fetched. platform: '' for all.
 */
export function summarise({ accounts = [], posts = [] }, { days = 7, platform = '', now = Date.now() } = {}) {
  const accs = accounts.filter((a) => !platform || a.platform === platform);
  const all = posts.filter((p) => !platform || p.platform === platform);
  const current = all.filter((p) => inRange(p, days, now));

  const previous = days
    ? totalsOf(all.filter((p) => { const t = Date.parse(p.at || 0); return t >= now - 2 * days * DAY && t < now - days * DAY; }))
    : null;

  const names = [...new Set([...accs.map((a) => a.platform), ...current.map((p) => p.platform)])];
  const platforms = names.map((name) => ({
    platform: name, accounts: accs.filter((a) => a.platform === name).length, ...totalsOf(current.filter((p) => p.platform === name)),
  })).sort((a, b) => b.views - a.views || b.clips - a.clips || b.accounts - a.accounts);

  const perAccount = accs.map((a) => {
    const mine = current.filter((p) => p.account === a.id);
    const last = all.filter((p) => p.account === a.id && p.at).sort(byDate)[0];
    return {
      ...a, ...totalsOf(mine),
      best: mine.filter((p) => p.m).sort(byViews)[0] || null,
      lastAt: last?.at || null,
      daysSincePost: last ? Math.floor((now - Date.parse(last.at)) / DAY) : null,
      perWeek: days ? (mine.length / days) * 7 : null,
    };
  }).sort((a, b) => b.views - a.views || b.clips - a.clips);

  // Buckets for the chart: one per day up to a month, otherwise one per week.
  const span = days || 84;
  const size = span > 31 ? 7 : 1;
  const count = Math.ceil(span / size);
  const buckets = Array.from({ length: count }, (_, i) => ({ start: now - (count - i) * size * DAY, end: now - (count - i - 1) * size * DAY, size, clips: 0, views: 0, engagements: 0 }));
  for (const p of all) {
    const t = Date.parse(p.at || 0);
    const b = buckets.find((x) => t >= x.start && t < x.end) || (t === now ? buckets.at(-1) : null);
    if (!b) continue;
    b.clips++;
    if (p.m) { b.views += p.m.views; b.engagements += p.m.likes + p.m.comments + p.m.shares + p.m.saves; }
  }

  return {
    days, platform,
    total: totalsOf(current),
    previous,
    platforms,
    accounts: perAccount,
    top: current.filter((p) => p.m).sort(byViews).slice(0, 10),
    recent: [...current].sort(byDate).slice(0, 15),
    days: buckets,
    disconnected: accs.filter((a) => a.status !== 'connected'),
    // Connected channels that have not posted for more than three days (or ever, as far as was fetched).
    quiet: perAccount.filter((a) => a.status === 'connected' && (a.daysSincePost == null || a.daysSincePost > 3)),
    platformsAvailable: [...new Set(accounts.map((a) => a.platform))].sort(),
  };
}
