// Clip stats: how every channel connected to Post for Me is doing.
import { emit } from '../store.js';
import { esc, icon, toast, openSheet, closeSheet, invalid, confirmSheet, empty, panel, cell, meter, pick, GOOGLE_G, $ } from '../ui.js';
import { clipsData, clipsDaily, clipsStatus, connectClips, disconnectClips, refreshClips, openClips, checkLink } from '../clips.js';
import { summarise, compact } from '../clips-math.js';
import { account, googleReady } from '../account.js';

let range = 7;        // days; 0 = everything fetched
let platform = '';    // '' = all
let sort = 'views';
let pick_ = -1;       // chart bar being inspected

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
const avatar = (a) => `<span class="avatar">${a.photo ? `<img src="${esc(a.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<i>${esc((a.username || a.name || '?')[0].toUpperCase())}</i></span>`;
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

function clipRow(p, accounts, rank) {
  const a = accounts.find((x) => x.id === p.account);
  const m = p.m;
  const inner = `${rank ? `<span class="rank">${rank}</span>` : ''}
    <span class="two"><span>${esc(p.text || 'Untitled clip')}</span>
      <small>${esc(nameOf(p.platform))}${a ? ` · ${esc(handle(a))}` : ''}${p.at ? ` · ${esc(fmtDay.format(new Date(p.at)))}` : ''}${m ? ` · ${compact(m.likes)} likes · ${compact(m.comments)} comments` : ''}</small></span>
    ${m ? `<b>${compact(m.views)}</b>` : '<span class="r-m">no numbers yet</span>'}`;
  const key = `data-key="clip-${esc(p.account)}-${esc(p.id)}"`;
  return p.url ? `<a class="r" href="${esc(p.url)}" target="_blank" rel="noopener" ${key}>${inner}</a>` : `<div class="r" ${key}>${inner}</div>`;
}

/** The page once data has loaded. Order: what is broken, the totals, each channel, then the clips. */
function loaded(data, st) {
  const s = summarise(data, { days: range, platform });
  const t = s.total;
  const label = RANGES.find((r) => r[0] === range)[1].toLowerCase();
  const period = range ? `the last ${label}` : 'everything loaded';

  const max = Math.max(1, ...s.days.map((d) => d.views));
  const maxClips = Math.max(1, ...s.days.map((d) => d.clips));
  const anyViews = s.days.some((d) => d.views);
  const bucket = (d) => (d.size === 1 ? fmtFull.format(new Date(d.end - 1)) : `Week of ${fmtDay.format(new Date(d.start))}`);
  if (pick_ >= s.days.length) pick_ = -1;
  const picked = pick_ >= 0 ? s.days[pick_] : null;
  const every = Math.ceil(s.days.length / 8);

  const sorted = [...s.accounts].sort((a, b) => (sort === 'daysSincePost' ? (a.daysSincePost ?? 1e9) - (b.daysSincePost ?? 1e9) : (b[sort] || 0) - (a[sort] || 0)));
  const th = (key, text) => `<th><button class="${sort === key ? 'on' : ''}" data-action="clips-sort" data-key="${key}">${text}${sort === key ? icon('down') : ''}</button></th>`;

  const daily = clipsDaily();
  const gainDays = Object.keys(daily).sort().slice(-14);
  const gainMax = Math.max(1, ...gainDays.map((k) => daily[k].views));
  const delta = s.previous ? t.clips - s.previous.clips : null;
  const topPlatform = Math.max(1, ...s.platforms.map((p) => p.views));
  const pipe = data.pipeline;
  const later = (data.skipped || []).filter((a) => !a.reconnect);
  const sent = (data.health || []).reduce((n, h) => n + h.checked, 0);
  const failed = (data.health || []).reduce((n, h) => n + h.failed, 0);
  const since = (iso) => (iso ? `since ${fmtDay.format(new Date(iso))}` : 'from the start');
  const trouble = s.broken.length + s.quiet.length;

  return `
    <div class="head">
      <p class="head-t"><b>${data.accounts.length} channel${data.accounts.length === 1 ? '' : 's'}</b> · ${st.busy ? esc(st.progress || 'Updating…') : `updated ${ago(data.at)}`}</p>
      <span class="sp"></span>
      ${pick('clips-range', 'days', RANGES, range, 'Period')}
      <button class="btn" data-action="clips-refresh" ${st.busy ? 'disabled' : ''}>${icon('habits')}<span>${st.busy ? 'Updating…' : 'Refresh'}</span></button>
    </div>
    ${s.platformsAvailable.length > 1 ? `<div class="tags">${['', ...s.platformsAvailable].map((p) => `<button class="tag ${p === platform ? 'on' : ''}" aria-pressed="${p === platform}" data-action="clips-platform" data-platform="${esc(p)}">${p ? esc(nameOf(p)) : 'All platforms'}</button>`).join('')}</div>` : ''}
    ${st.error ? `<p class="note warn">${icon('cloud')}<span>${esc(st.error)}</span></p>` : ''}
    ${later.length ? `<p class="note warn">${icon('clock')}<span>Could not load ${later.map((a) => `${esc(a.username ? '@' + a.username : a.id)} (${esc(nameOf(a.platform))})`).join(', ')} this time. ${esc(later[0].reason)}</span></p>` : ''}

    <div class="strip many" style="--n:6">
      ${cell({ k: 'Views', v: compact(t.views), n: `${compact(t.avgViews)} per clip` })}
      ${cell({ k: 'Clips posted', v: String(t.clips), n: delta == null ? `in ${period}` : delta === 0 ? `same as the ${label} before` : `${delta > 0 ? '+' : '−'}${Math.abs(delta)} vs the ${label} before` })}
      ${cell({ k: 'Engagement', v: compact(t.engagements), n: `${compact(t.likes)} likes · ${compact(t.comments)} comments` })}
      ${cell({ k: 'Engagement rate', v: t.views ? pct(t.rate) : '–', n: 'reactions per view' })}
      ${cell({ k: 'Watch time', v: t.watch ? duration(t.watch) : '–', n: t.watch ? 'where reported' : 'not reported' })}
      ${cell({ k: 'Followers gained', v: t.follows ? compact(t.follows) : '–', n: t.follows ? 'where reported' : 'not reported' })}
    </div>

    <div class="cols side">
      ${panel('Views by the day a clip was posted', `<span class="aside">${picked ? `<b>${esc(bucket(picked))}</b>: ${picked.clips} clip${picked.clips === 1 ? '' : 's'}, ${compact(picked.views)} views` : 'press a bar for its numbers'}</span>`,
        anyViews || s.days.some((d) => d.clips) ? `<div class="pb"><div class="bars tall">
          ${s.days.map((d, i) => { const text = `${bucket(d)}: ${d.clips} clip${d.clips === 1 ? '' : 's'}, ${compact(d.views)} views`; return `<button class="b ${i === pick_ || (pick_ < 0 && i === s.days.length - 1) ? 'on' : ''}" data-action="clips-pick" data-i="${i}" aria-label="${esc(text)}" title="${esc(text)}">
            <i style="height:${(100 * (anyViews ? d.views / max : d.clips / maxClips)).toFixed(1)}%"></i><span>${i % every === 0 || i === s.days.length - 1 ? esc(tick(d, s.days.length)) : ''}</span></button>`; }).join('')}
        </div></div>` : `<p class="none">No clips were posted in ${period}.</p>`)}
      ${panel('Needs attention', `<span class="state ${trouble ? 'bad' : 'ok'}">${trouble ? `${trouble} channel${trouble === 1 ? '' : 's'}` : 'All good'}</span>`,
        s.broken.map((a) => `<div class="r top" data-key="broken-${esc(a.id)}">${avatar(a)}<span class="two"><span>${esc(handle(a))} <span class="faint">· ${esc(nameOf(a.platform))}</span></span>
            <small>${esc(a.why)}.${a.posted?.failed ? ` ${a.posted.failed} of ${a.posted.checked} posts failed, ${since(a.failedSince)}.` : ''}${a.reconnect ? ' Reconnect it in Post for Me, under Social Accounts.' : ''}</small></span>
          <span class="tag bad bad">${a.reconnect ? 'Reconnect' : 'Failing'}</span></div>`).join('')
        + s.quiet.map((a) => `<div class="r" data-key="quiet-${esc(a.id)}">${avatar(a)}<span class="r-t">${esc(handle(a))} <span class="faint">· ${esc(nameOf(a.platform))}</span></span><span class="r-m">last clip ${esc(daysAgo(a.daysSincePost)).toLowerCase()}</span></div>`).join('')
        || `<p class="none">Every channel is posting and has had a clip in the last three days.</p>`)}
    </div>

    ${panel('Channels', `<span class="aside">${s.accounts.length} in ${period} · press a heading to sort</span>`, `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th class="l">Channel</th>${th('clips', 'Clips')}${th('views', 'Views')}${th('avgViews', 'Per clip')}${th('likes', 'Likes')}${th('comments', 'Comments')}${th('shares', 'Shares')}${th('rate', 'Rate')}${th('daysSincePost', 'Last clip')}</tr></thead>
      <tbody>${sorted.map((a) => `<tr data-key="ch-${esc(a.id)}">
        <td class="l"><span class="chan">${avatar(a)}<span><b>${esc(handle(a))}</b><small>${esc(nameOf(a.platform))}${a.broken ? ` · <em class="bad">${a.status !== 'connected' ? 'disconnected' : 'posts failing'}</em>` : ''}${a.perWeek != null && a.clips ? ` · ${a.perWeek.toFixed(1)} a week` : ''}</small></span></span></td>
        <td>${a.clips}</td><td><b>${compact(a.views)}</b></td><td>${compact(a.avgViews)}</td><td>${compact(a.likes)}</td><td>${compact(a.comments)}</td><td>${compact(a.shares)}</td>
        <td>${a.views ? pct(a.rate) : '–'}</td><td class="${a.broken || a.daysSincePost == null || a.daysSincePost > 3 ? 'bad' : ''}">${esc(daysAgo(a.daysSincePost))}</td>
      </tr>`).join('') || `<tr><td class="l" colspan="9">No channels are connected to Post for Me yet.</td></tr>`}</tbody>
    </table></div>`)}

    <div class="cols two">
      ${panel('Top clips', `<span class="aside">most views, ${period}</span>`, s.top.map((p, i) => clipRow(p, data.accounts, i + 1)).join('') || `<p class="none">No clips with numbers in ${period}.</p>`)}
      ${panel('Latest clips', `<span class="aside">newest first</span>`, s.recent.slice(0, 10).map((p) => clipRow(p, data.accounts)).join('') || `<p class="none">No clips in ${period}.</p>`)}
    </div>

    <div class="cols three">
      ${panel('Posting queue', `<span class="aside">in Post for Me</span>`, pipe ? `
        <div class="r"><span class="r-t">Scheduled</span><b>${pipe.scheduled ?? '–'}</b></div>
        <div class="r"><span class="r-t">Processing</span><b>${pipe.processing ?? '–'}</b></div>
        <div class="r"><span class="r-t">Drafts</span><b>${pipe.draft ?? '–'}</b></div>
        <div class="r"><span class="r-t">Published</span><b>${pipe.processed ?? '–'}</b></div>
        <p class="pf">${!sent ? 'Nothing has been published through Post for Me yet.' : failed ? `<b class="bad">${failed}</b> of the last ${sent} posts failed (${pct(failed / sent)}).` : `All of the last ${sent} posts went out.`}</p>`
        : '<p class="none">Queue details could not be loaded this time.</p>')}
      ${panel('By platform', '', s.platforms.length ? `<div class="pb">${s.platforms.map((p) => `<div class="line" data-key="plat-${esc(p.platform)}">
        <div class="line-t"><span><b>${esc(nameOf(p.platform))}</b> · ${p.accounts} channel${p.accounts === 1 ? '' : 's'} · ${p.clips} clip${p.clips === 1 ? '' : 's'}</span><span class="fig"><b>${compact(p.views)}</b></span></div>${meter(p.views / topPlatform)}</div>`).join('')}</div>` : '<p class="none">No channels yet.</p>')}
      ${failed ? panel('Posts sent per channel', `<span class="aside">last ${sent}</span>`, `<div class="pb">${[...data.health].filter((h) => h.checked).sort((x, y) => y.failed - x.failed).map((h) => {
        const a = data.accounts.find((x) => x.id === h.account);
        return `<div class="line" data-key="sent-${esc(h.account)}"><div class="line-t"><span><b>${esc(a ? handle(a) : 'A removed channel')}</b></span><span class="fig">${h.failed ? `<b class="bad">${h.failed} failed</b> · ` : ''}${h.ok} sent</span></div>${meter(h.ok / h.checked)}</div>`;
      }).join('')}</div>`) : ''}
      ${gainDays.length ? panel('Views gained per day', `<span class="aside">today <b>${compact(daily[gainDays.at(-1)].views)}</b></span>`, `<div class="pb"><div class="bars">
        ${gainDays.map((k, i) => `<div class="b ${i === gainDays.length - 1 ? 'on' : ''}" title="${esc(fmtFull.format(new Date(k + 'T12:00')))}: ${compact(daily[k].views)} views, ${compact(daily[k].likes)} likes"><i style="height:${(100 * daily[k].views / gainMax).toFixed(1)}%"></i><span>${new Date(k + 'T12:00').getDate()}</span></div>`).join('')}
        </div></div><p class="pf">Counted between refreshes on this device, so open this page daily for an even picture.</p>`) : ''}
    </div>
    <p class="foot">Numbers come from each platform through Post for Me and cover up to 300 recent clips per channel. Channels whose platform sends no numbers are still counted as clips. <button class="link u" data-action="clips-disconnect">Disconnect Post for Me</button></p>`;
}

const gate = (title, text, action = '', extra = '') => `<section class="panel">${empty('play', title, text, action)}${extra}</section>`;

export default {
  title: () => 'Clip stats',
  enter() { openClips(); },

  render() {
    const st = clipsStatus();
    const data = clipsData();
    const link = st.link;

    if (link?.connected || (data && !link)) {
      if (data) return loaded(data, st);
      return gate(st.error ? 'Could not load your clips' : 'Loading your channels', st.error || st.progress || 'Fetching every channel connected to Post for Me…',
        st.error ? `<button class="btn primary" data-action="clips-refresh">${icon('habits')}<span>Try again</span></button>` : '');
    }
    if (!link) return gate('Clip stats', st.error || 'Checking your account…');
    if (!link.account) {
      return gate('Sign in to see clip stats', 'Clip stats belong to your Life OS account, so your numbers show up on every device.',
        account() ? `<button class="btn" data-action="clips-recheck">${icon('habits')}<span>Check again</span></button>`
          : googleReady() ? `<button class="btn google" data-action="account-signin">${GOOGLE_G}<span>Sign in with Google</span></button>` : `<a class="btn primary" href="#/settings">Open Settings</a>`);
    }
    return gate('Connect Post for Me', 'See views, engagement and posting activity for every channel you have connected to Post for Me.',
      `<button class="btn primary" data-action="clips-connect">${icon('plus')}<span>Connect Post for Me</span></button>`,
      st.error ? `<p class="note warn">${icon('cloud')}<span>${esc(st.error)}</span></p>` : '');
  },

  actions: {
    'clips-connect': connectSheet,
    'clips-recheck'() { checkLink().then(() => openClips()); },
    'clips-refresh'() { refreshClips().then(() => toast('Clip stats updated')).catch((e) => toast(e.message)); },
    'clips-range'(el) { range = +el.dataset.days; pick_ = -1; emit(); },
    'clips-platform'(el) { platform = el.dataset.platform; pick_ = -1; emit(); },
    'clips-sort'(el) { sort = el.dataset.key; emit(); },
    'clips-pick'(el) { pick_ = pick_ === +el.dataset.i ? -1 : +el.dataset.i; emit(); },
    async 'clips-disconnect'() {
      if (!(await confirmSheet({ title: 'Disconnect Post for Me?', message: 'This removes the saved API key from the Life OS server and clears the clip numbers stored on this device. Your Post for Me account and channels are not touched.', confirm: 'Disconnect' }))) return;
      disconnectClips().then(() => toast('Post for Me disconnected')).catch((e) => toast(e.message));
    },
  },
};
