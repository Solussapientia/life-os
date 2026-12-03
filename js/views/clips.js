// Clip stats: how every channel connected to Post for Me is doing.
import { emit } from '../store.js';
import { esc, icon, toast, openSheet, closeSheet, invalid, confirmSheet, clamp, empty, GOOGLE_G, $ } from '../ui.js';
import { clipsData, clipsDaily, clipsStatus, connectClips, disconnectClips, refreshClips, openClips, checkLink } from '../clips.js';
import { summarise, compact } from '../clips-math.js';
import { account, googleReady } from '../account.js';

let range = 7;        // days; 0 = everything fetched
let platform = '';    // '' = all
let sort = 'views';
let pick = -1;        // chart bar being inspected

const RANGES = [[7, '7 days'], [28, '28 days'], [90, '90 days'], [0, 'All']];
const NAMES = { tiktok: 'TikTok', tiktok_business: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', x: 'X', twitter: 'X', threads: 'Threads', linkedin: 'LinkedIn', bluesky: 'Bluesky', pinterest: 'Pinterest' };
const nameOf = (p) => NAMES[p] || (p ? p[0].toUpperCase() + p.slice(1) : 'Other');
const pct = (r) => `${(r * 100).toFixed(r >= 0.1 ? 0 : 1)}%`;
const fmtDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fmtFull = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
function duration(seconds) {
  if (seconds >= 3600000) return `${compact(seconds / 3600)} h`;
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(seconds >= 36000 ? 0 : 1)} h`;
  if (seconds >= 60) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds)} s`;
}
function ago(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
/** Axis label for a chart bucket: a weekday for a week of days, a day number for a month, a date for weeks. */
function tick(d, count) {
  if (d.size > 1) return fmtDay.format(new Date(d.start));
  const date = new Date(d.end - 1);
  return count <= 8 ? fmtFull.format(date).slice(0, 3) : String(date.getDate());
}
const daysAgo = (n) => (n == null ? 'No clips found' : n === 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`);
const avatar = (a) => `<span class="avatar sm">${a.photo ? `<img src="${esc(a.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<i>${esc((a.username || a.name || '?')[0].toUpperCase())}</i></span>`;
// A handle gets an @; a channel name with spaces (YouTube, Facebook pages) is shown as it is.
const handle = (a) => (a.username ? (/\s/.test(a.username) ? a.username : `@${a.username}`) : a.name || 'Unnamed channel');

function connectSheet() {
  let busy = false;
  openSheet({
    title: 'Connect Post for Me',
    submit: 'Connect',
    body: `
      <p class="sheet-text">Paste an API key from your Post for Me dashboard. It is checked with Post for Me, then kept on the Life OS server for your account. It is never stored in this browser or shown again.</p>
      <label class="field"><span>Post for Me API key</span>
        <input name="key" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="pfm_…" enterkeyhint="go" data-autofocus></label>`,
    onSubmit(d, form) {
      if (busy) return false;
      if (!d.key.trim()) return invalid(form, 'key');
      busy = true;
      const button = $('button[type="submit"]', form);
      button.textContent = 'Checking…';
      connectClips(d.key)
        .then(() => { closeSheet(); toast('Post for Me connected'); })
        .catch((e) => { busy = false; button.textContent = 'Connect'; toast(e.message); invalid(form, 'key'); });
      return false;
    },
  });
}

const tile = (label, value, sub, ic) => `<div class="tile c-2 stat">
  <div class="tile-top"><span>${label}</span><i class="tile-plus">${icon(ic)}</i></div>
  <strong>${value}</strong><small>${sub}</small></div>`;

function clipRow(p, accounts, rank) {
  const a = accounts.find((x) => x.id === p.account);
  const m = p.m;
  const inner = `${rank ? `<span class="rank">${rank}</span>` : ''}
    <span class="row-main"><span class="row-title">${esc(p.text || 'Untitled clip')}</span>
      <span class="row-meta"><span class="chip">${esc(nameOf(p.platform))}</span>${a ? `<span class="chip">${esc(handle(a))}</span>` : ''}${p.at ? `<span class="chip">${esc(fmtDay.format(new Date(p.at)))}</span>` : ''}</span></span>
    <span class="clip-nums">${m ? `<b>${compact(m.views)}</b><small>${compact(m.likes)} likes · ${compact(m.comments)} comments${m.views ? ` · ${pct((m.likes + m.comments + m.shares + m.saves) / m.views)}` : ''}</small>` : '<small>No numbers yet</small>'}</span>`;
  return p.url
    ? `<a class="row clip" href="${esc(p.url)}" target="_blank" rel="noopener" data-key="clip-${esc(p.account)}-${esc(p.id)}">${inner}</a>`
    : `<div class="row clip" data-key="clip-${esc(p.account)}-${esc(p.id)}">${inner}</div>`;
}

function dashboard(data, st) {
  const s = summarise(data, { days: range, platform });
  const t = s.total;
  const label = RANGES.find((r) => r[0] === range)[1].toLowerCase();
  const period = range ? `the last ${label}` : 'everything loaded';

  // Chart of clips posted and the views they have collected.
  const max = Math.max(1, ...s.days.map((d) => d.views));
  const maxClips = Math.max(1, ...s.days.map((d) => d.clips));
  const anyViews = s.days.some((d) => d.views);
  const bucketName = (d) => (d.size === 1 ? fmtFull.format(new Date(d.end - 1)) : `Week of ${fmtDay.format(new Date(d.start))}`);
  if (pick >= s.days.length) pick = -1;
  const picked = pick >= 0 ? s.days[pick] : null;
  const every = Math.ceil(s.days.length / 8);

  const sorted = [...s.accounts].sort((a, b) => {
    if (sort === 'daysSincePost') return (a.daysSincePost ?? 1e9) - (b.daysSincePost ?? 1e9);
    return (b[sort] || 0) - (a[sort] || 0);
  });
  const th = (key, text) => `<th><button class="${sort === key ? 'on' : ''}" data-action="clips-sort" data-key="${key}">${text}${sort === key ? icon('down', 'sorted') : ''}</button></th>`;

  const daily = clipsDaily();
  const gainDays = Object.keys(daily).sort().slice(-14);
  const gainMax = Math.max(1, ...gainDays.map((k) => daily[k].views));
  const delta = s.previous ? t.clips - s.previous.clips : null;

  const topPlatform = Math.max(1, ...s.platforms.map((p) => p.views));
  const pipe = data.pipeline;
  const later = (data.skipped || []).filter((a) => !a.reconnect);
  const fix = s.broken.filter((a) => a.reconnect);
  const sent = (data.health || []).reduce((n, h) => n + h.checked, 0);
  const failed = (data.health || []).reduce((n, h) => n + h.failed, 0);
  const since = (iso) => (iso ? `since ${fmtDay.format(new Date(iso))}` : 'from the start');

  return `
    <div class="page-head">
      <p><b>${data.accounts.length}</b> channel${data.accounts.length === 1 ? '' : 's'} · ${st.busy ? esc(st.progress || 'Updating…') : `updated ${ago(data.at)}`}</p>
      <button class="btn soft" data-action="clips-refresh" aria-label="Refresh" ${st.busy ? 'disabled' : ''}>${icon('habits')}<span>${st.busy ? 'Updating…' : 'Refresh'}</span></button>
    </div>
    <div class="clip-filters">
      <div class="tabs mini wide" role="tablist" aria-label="Period" style="--n:${RANGES.length};--i:${RANGES.findIndex((r) => r[0] === range)}">
        ${RANGES.map(([d, text]) => `<button role="tab" aria-selected="${d === range}" class="${d === range ? 'on' : ''}" data-action="clips-range" data-days="${d}">${text}</button>`).join('')}
      </div>
      ${s.platformsAvailable.length > 1 ? `<div class="chips">${['', ...s.platformsAvailable].map((p) => `<button class="chip tap ${p === platform ? 'on' : ''}" aria-pressed="${p === platform}" data-action="clips-platform" data-platform="${esc(p)}">${p ? esc(nameOf(p)) : 'All platforms'}</button>`).join('')}</div>` : ''}
    </div>
    ${st.error ? `<p class="callout warn">${icon('cloud')}<span>${esc(st.error)}</span></p>` : ''}
    ${s.broken.length ? `<p class="callout warn">${icon('x')}<span><b>${s.broken.length} channel${s.broken.length === 1 ? ' is' : 's are'} not getting your clips</b>: ${s.broken.map((a) => `${esc(handle(a))} (${esc(nameOf(a.platform))})`).join(', ')}. ${fix.length === s.broken.length ? `Reconnect ${fix.length === 1 ? 'it' : 'them'} in Post for Me under Social Accounts.` : fix.length ? `${fix.map((a) => esc(handle(a))).join(', ')} need${fix.length === 1 ? 's' : ''} reconnecting in Post for Me under Social Accounts; the reasons are under Needs attention.` : 'The reasons are under Needs attention.'}</span></p>` : ''}
    ${later.length ? `<p class="callout warn">${icon('clock')}<span>Could not load ${later.map((a) => `${esc(a.username ? '@' + a.username : a.id)} (${esc(nameOf(a.platform))})`).join(', ')} this time. ${esc(later[0].reason)}</span></p>` : ''}

    <div class="grid">
      ${tile('Views', compact(t.views), `${compact(t.avgViews)} per clip on average`, 'trend')}
      ${tile('Engagement', compact(t.engagements), `${compact(t.likes)} likes · ${compact(t.comments)} comments · ${compact(t.shares)} shares · ${compact(t.saves)} saves`, 'check')}
      ${tile('Engagement rate', t.views ? pct(t.rate) : '–', 'likes, comments, shares and saves per view', 'target')}
      ${tile('Clips posted', String(t.clips), delta == null ? `in ${period}` : delta === 0 ? `same as the ${label} before` : `${delta > 0 ? '+' : '−'}${Math.abs(delta)} vs the ${label} before`, 'play')}
      ${tile('Watch time', t.watch ? duration(t.watch) : '–', t.watch ? 'on platforms that report it' : 'not reported by these platforms', 'clock')}
      ${tile('Followers gained', t.follows ? compact(t.follows) : '–', t.follows ? 'from these clips, where reported' : 'not reported by these platforms', 'up')}

      <section class="card c-8 fill">
        <header class="card-head"><h3>Views by posting day</h3><span class="muted">${picked ? `<b>${esc(bucketName(picked))}</b>: ${picked.clips} clip${picked.clips === 1 ? '' : 's'}, ${compact(picked.views)} views` : 'Views collected so far by clips posted on each day'}</span></header>
        ${anyViews || s.days.some((d) => d.clips) ? `<div class="bars clipbars">
          ${s.days.map((d, i) => {
            const text = `${bucketName(d)}: ${d.clips} clip${d.clips === 1 ? '' : 's'}, ${compact(d.views)} views`;
            return `<button class="bar ${i === pick || (pick < 0 && i === s.days.length - 1) ? 'on' : ''}" data-action="clips-pick" data-i="${i}" aria-label="${esc(text)}" title="${esc(text)}">
              <i style="height:${(100 * (anyViews ? d.views / max : d.clips / maxClips)).toFixed(1)}%"></i>
              <span>${i % every === 0 || i === s.days.length - 1 ? esc(tick(d, s.days.length)) : ''}</span></button>`;
          }).join('')}
        </div>` : `<p class="muted pad">No clips were posted in ${period}.</p>`}
      </section>

      <section class="card c-4">
        <header class="card-head"><h3>By platform</h3></header>
        <div class="stack">${s.platforms.map((p) => `<div class="macro" data-key="plat-${esc(p.platform)}">
          <div class="macro-top"><span><b>${esc(nameOf(p.platform))}</b> · ${p.accounts} channel${p.accounts === 1 ? '' : 's'} · ${p.clips} clip${p.clips === 1 ? '' : 's'}</span><span><b>${compact(p.views)}</b>${p.views ? ` · ${pct(p.rate)}` : ''}</span></div>
          <div class="meter"><i style="transform:scaleX(${clamp(p.views / topPlatform).toFixed(3)})"></i></div>
        </div>`).join('') || '<p class="muted pad">No channels yet.</p>'}</div>
      </section>

      ${gainDays.length ? `<section class="card c-12 trail">
        <header class="card-head"><h3>Views gained per day</h3><span class="muted">Measured between refreshes on this device since ${esc(fmtDay.format(new Date(Object.keys(daily).sort()[0] + 'T12:00')))}</span></header>
        <div class="bars short">
          ${gainDays.map((k) => `<div class="bar on" title="${esc(fmtFull.format(new Date(k + 'T12:00')))}: ${compact(daily[k].views)} views, ${compact(daily[k].likes)} likes"><i style="height:${(100 * daily[k].views / gainMax).toFixed(1)}%"></i><span>${esc(fmtDay.format(new Date(k + 'T12:00')).replace(/^[A-Za-z]+ /, ''))}</span></div>`).join('')}
        </div>
        <p class="muted top-gap">Today so far: <b>${compact(daily[gainDays.at(-1)].views)}</b> views, <b>${compact(daily[gainDays.at(-1)].likes)}</b> likes, <b>${compact(daily[gainDays.at(-1)].comments)}</b> comments, <b>${compact(daily[gainDays.at(-1)].shares)}</b> shares. Each refresh adds what changed since the one before, so open this page daily for an even picture.</p>
      </section>` : ''}

      <section class="card c-12">
        <header class="card-head"><h3>Channels</h3><span class="muted">${s.accounts.length} in ${period} · tap a heading to sort</span></header>
        <div class="table-wrap"><table class="table">
          <thead><tr><th class="left">Channel</th>${th('clips', 'Clips')}${th('views', 'Views')}${th('avgViews', 'Avg / clip')}${th('likes', 'Likes')}${th('comments', 'Comments')}${th('shares', 'Shares')}${th('rate', 'Eng. rate')}${th('daysSincePost', 'Last clip')}</tr></thead>
          <tbody>${sorted.map((a) => `<tr data-key="ch-${esc(a.id)}">
            <td class="left"><span class="chan">${avatar(a)}<span><b>${esc(handle(a))}</b><small>${esc(nameOf(a.platform))}${a.broken ? ` · <em class="bad">${a.status !== 'connected' ? 'disconnected' : 'posts failing'}</em>` : ''}${a.perWeek != null && a.clips ? ` · ${a.perWeek.toFixed(1)} clips a week` : ''}${a.posted?.failed ? ` · ${a.posted.failed} of ${a.posted.checked} posts failed` : ''}</small></span></span></td>
            <td>${a.clips}</td><td><b>${compact(a.views)}</b></td><td>${compact(a.avgViews)}</td><td>${compact(a.likes)}</td><td>${compact(a.comments)}</td><td>${compact(a.shares)}</td>
            <td>${a.views ? pct(a.rate) : '–'}</td><td class="${a.broken || a.daysSincePost == null || a.daysSincePost > 3 ? 'bad' : ''}">${esc(daysAgo(a.daysSincePost))}</td>
          </tr>`).join('') || `<tr><td class="left" colspan="9">No channels are connected to Post for Me yet.</td></tr>`}</tbody>
        </table></div>
      </section>

      <section class="card c-6">
        <header class="card-head"><h3>Top clips</h3><span class="muted">by views, ${period}</span></header>
        <div class="list flush">${s.top.map((p, i) => clipRow(p, data.accounts, i + 1)).join('') || `<p class="muted pad">No clips with numbers in ${period}.</p>`}</div>
      </section>

      <section class="card c-6">
        <header class="card-head"><h3>Latest clips</h3><span class="muted">newest first</span></header>
        <div class="list flush">${s.recent.slice(0, 10).map((p) => clipRow(p, data.accounts)).join('') || `<p class="muted pad">No clips in ${period}.</p>`}</div>
      </section>

      <section class="card c-6 lead">
        <header class="card-head"><h3>Posting queue</h3><span class="muted">in Post for Me</span></header>
        ${pipe ? `<div class="kv four"><div><span>Scheduled</span><b>${pipe.scheduled ?? '–'}</b></div><div><span>Processing</span><b>${pipe.processing ?? '–'}</b></div><div><span>Drafts</span><b>${pipe.draft ?? '–'}</b></div><div><span>Published</span><b>${pipe.processed ?? '–'}</b></div></div>
          <p class="muted top-gap">${!sent ? 'Nothing has been published through Post for Me yet.' : failed ? `<b class="bad">${failed}</b> of the last ${sent} posts sent to your channels failed (${pct(failed / sent)}).` : `All of the last ${sent} posts sent to your channels went out.`}</p>
          ${failed ? `<div class="stack top-gap">${[...data.health].filter((h) => h.checked).sort((x, y) => y.failed - x.failed).map((h) => {
            const a = data.accounts.find((x) => x.id === h.account);
            return `<div class="macro" data-key="sent-${esc(h.account)}">
              <div class="macro-top"><span><b>${esc(a ? handle(a) : 'A removed channel')}</b>${a ? ` · ${esc(nameOf(a.platform))}` : ''}</span><span>${h.failed ? `<b class="bad">${h.failed} failed</b> · ` : ''}${h.ok} posted</span></div>
              <div class="meter ${h.failed ? 'bad' : ''}"><i style="transform:scaleX(${clamp(h.ok / h.checked).toFixed(3)})"></i></div></div>`;
          }).join('')}</div>` : ''}` : '<p class="muted pad">Queue details could not be loaded this time.</p>'}
      </section>

      <section class="card c-6 lead">
        <header class="card-head"><h3>Needs attention</h3><span class="muted">${s.broken.length ? 'channels that are not working' : 'working channels gone quiet'}</span></header>
        <div class="list flush">${s.broken.map((a) => `<div class="row" data-key="broken-${esc(a.id)}">${avatar(a)}<span class="row-main"><span class="row-title">${esc(handle(a))}</span>
            <span class="row-sub wraps">${esc(a.why)}.${a.posted?.failed ? ` ${a.posted.failed} of ${a.posted.checked} posts failed, ${since(a.failedSince)}.` : ''}${a.reconnect ? ' Reconnect it in Post for Me.' : ''}</span>
            <span class="row-meta"><span class="chip">${esc(nameOf(a.platform))}</span></span></span><b class="bad">${a.reconnect ? 'Reconnect' : 'Failing'}</b></div>`).join('')}${s.quiet.map((a) => `<div class="row" data-key="quiet-${esc(a.id)}">${avatar(a)}<span class="row-main"><span class="row-title">${esc(handle(a))}</span><span class="row-meta"><span class="chip">${esc(nameOf(a.platform))}</span></span></span><b class="bad">${esc(daysAgo(a.daysSincePost))}</b></div>`).join('')
          || (s.broken.length ? '' : `<p class="muted pad">Every channel is posting and has had a clip in the last three days.</p>`)}</div>
      </section>
    </div>
    <p class="foot-note">Numbers come from each platform through Post for Me and cover the latest ${data.posts.length ? 'clips' : 'posts'} on each channel (up to 300 per channel). Clips on channels whose platform sends no numbers are still counted. <button class="link inline" data-action="clips-disconnect">Disconnect Post for Me</button></p>`;
}

export default {
  title: () => 'Clip stats',
  enter() { openClips(); },

  render() {
    const st = clipsStatus();
    const data = clipsData();
    const me = account();
    const link = st.link;

    if (link?.connected || (data && !link)) {
      if (data) return dashboard(data, st);
      return `<div class="card">${empty('play', st.error ? 'Could not load your clips' : 'Loading your channels', st.error || st.progress || 'Fetching every channel connected to Post for Me…',
        st.error ? `<button class="btn primary" data-action="clips-refresh">${icon('habits')}<span>Try again</span></button>` : '')}</div>`;
    }
    if (!link) return `<div class="card">${empty('play', 'Clip stats', st.error || 'Checking your account…')}</div>`;
    if (!link.account) {
      return `<div class="card">${empty('play', 'Sign in to see clip stats', 'Clip stats are tied to your Life OS account, so the Post for Me key is kept safely on the server and your numbers appear on every device.',
        me ? `<button class="btn soft" data-action="clips-recheck">${icon('habits')}<span>Check again</span></button>`
          : googleReady() ? `<button class="btn google" data-action="account-signin">${GOOGLE_G}<span>Sign in with Google</span></button>` : `<a class="btn primary" href="#/settings">Open Settings</a>`)}</div>`;
    }
    return `<div class="card">${empty('play', 'Connect Post for Me', 'See views, engagement and posting activity for every channel you have connected to Post for Me, all in one place.',
      `<button class="btn primary" data-action="clips-connect">${icon('plus')}<span>Connect Post for Me</span></button>`)}
      ${st.error ? `<p class="callout warn">${icon('cloud')}<span>${esc(st.error)}</span></p>` : ''}</div>`;
  },

  actions: {
    'clips-connect': connectSheet,
    'clips-recheck'() { checkLink().then(() => openClips()); },
    'clips-refresh'() { refreshClips().then(() => toast('Clip stats updated')).catch((e) => toast(e.message)); },
    'clips-range'(el) { range = +el.dataset.days; pick = -1; emit(); },
    'clips-platform'(el) { platform = el.dataset.platform; pick = -1; emit(); },
    'clips-sort'(el) { sort = el.dataset.key; emit(); },
    'clips-pick'(el) { pick = pick === +el.dataset.i ? -1 : +el.dataset.i; emit(); },
    async 'clips-disconnect'() {
      if (!(await confirmSheet({ title: 'Disconnect Post for Me?', message: 'This removes the saved API key from the Life OS server and clears the clip numbers stored on this device. Your Post for Me account and channels are not touched.', confirm: 'Disconnect' }))) return;
      disconnectClips().then(() => toast('Post for Me disconnected')).catch((e) => toast(e.message));
    },
  },
};
