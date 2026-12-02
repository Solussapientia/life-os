// Turns Post for Me's replies into the small, uniform shape Life OS shows on the Clip stats page.
// Every platform names its numbers differently; this is the one place that knows the differences.
// Pure functions, so they are tested under Node. Nothing here may pass an access token through.

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const first = (...vals) => { for (const v of vals) if (typeof v === 'number' && Number.isFinite(v)) return v; return 0; };

/**
 * One post's numbers in common terms. Fields a platform does not report stay 0 (or null for rates).
 *   views, likes, comments, shares, saves, reach   counts
 *   watch, avgWatch                                seconds
 *   completion                                     0..1, share of the clip watched on average
 *   follows                                        followers or subscribers gained from the post
 */
export function metricsOf(platform, m) {
  if (!m || typeof m !== 'object') return null;
  const out = { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, reach: 0, watch: 0, avgWatch: 0, completion: null, follows: 0 };
  const p = String(platform || '').toLowerCase();
  if (p.startsWith('tiktok')) {
    out.views = first(m.view_count, m.video_views);
    out.likes = first(m.like_count, m.likes);
    out.comments = first(m.comment_count, m.comments);
    out.shares = first(m.share_count, m.shares);
    out.saves = n(m.favorites);
    out.reach = n(m.reach);
    out.watch = n(m.total_time_watched);
    out.avgWatch = n(m.average_time_watched);
    if (typeof m.full_video_watched_rate === 'number') out.completion = m.full_video_watched_rate > 1 ? m.full_video_watched_rate / 100 : m.full_video_watched_rate;
    out.follows = n(m.new_followers);
  } else if (p === 'instagram') {
    out.views = n(m.views); out.likes = n(m.likes); out.comments = n(m.comments); out.shares = n(m.shares); out.saves = n(m.saved); out.reach = n(m.reach);
    out.watch = n(m.ig_reels_video_view_total_time) / 1000; // Instagram reports milliseconds
    out.avgWatch = n(m.ig_reels_avg_watch_time) / 1000;
    out.follows = n(m.follows);
  } else if (p === 'youtube') {
    out.views = n(m.views); out.likes = n(m.likes); out.comments = n(m.comments); out.shares = n(m.shares);
    out.watch = n(m.estimatedMinutesWatched) * 60;
    out.avgWatch = n(m.averageViewDuration);
    if (typeof m.averageViewPercentage === 'number') out.completion = m.averageViewPercentage / 100;
    out.follows = n(m.subscribersGained) - n(m.subscribersLost);
  } else if (p === 'facebook') {
    out.views = first(m.video_views, m.media_views); out.likes = first(m.reactions_total, m.reactions_like); out.comments = n(m.comments); out.shares = n(m.shares); out.reach = n(m.reach);
    out.watch = n(m.video_view_time) / 1000; // milliseconds
    out.avgWatch = n(m.video_avg_time_watched) / 1000;
  } else if (p === 'x' || p === 'twitter') {
    const pub = m.public_metrics || {}, org = m.organic_metrics || {};
    out.views = first(pub.impression_count, org.impression_count);
    out.likes = first(pub.like_count, org.like_count);
    out.comments = first(pub.reply_count, org.reply_count);
    out.shares = first(pub.retweet_count, org.retweet_count) + n(pub.quote_count);
    out.saves = n(pub.bookmark_count);
  } else if (p === 'threads') {
    out.views = n(m.views); out.likes = n(m.likes); out.comments = n(m.replies); out.shares = n(m.shares) + n(m.reposts) + n(m.quotes);
  } else if (p === 'linkedin') {
    out.views = first(m.videoView, m.impressionCount); out.likes = n(m.likeCount); out.comments = n(m.commentCount); out.shares = n(m.shareCount);
    out.reach = n(m.impressionCount);
    out.watch = n(m.timeWatched) / 1000;
  } else if (p === 'bluesky') {
    out.likes = n(m.likeCount); out.comments = n(m.replyCount); out.shares = n(m.repostCount) + n(m.quoteCount);
  } else if (p === 'pinterest') {
    const w = m.lifetime_metrics || m['90d'] || {};
    out.views = first(w.video_views, w.impression); out.likes = n(w.reaction); out.comments = n(w.comment); out.saves = n(w.save); out.reach = n(w.impression);
    out.watch = n(w.video_total_time) / 1000;
    out.avgWatch = n(w.video_average_time) / 1000;
  } else {
    // An unknown platform: take whatever common names it happens to use.
    out.views = first(m.views, m.view_count, m.video_views, m.impressions);
    out.likes = first(m.likes, m.like_count); out.comments = first(m.comments, m.comment_count); out.shares = first(m.shares, m.share_count);
  }
  for (const k of Object.keys(out)) {
    if (typeof out[k] !== 'number') continue;
    const scale = k === 'completion' ? 10000 : 100; // rates keep more decimals than counts
    out[k] = Math.max(0, Math.round(out[k] * scale) / scale);
  }
  return out;
}

/** Any date Post for Me sends -> ISO text every browser can read (Instagram sends "+0000", which Safari rejects). */
export function isoDate(v) {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * Why Post for Me refused a request. A refused API key and a channel whose own sign-in has lapsed
 * both come back as 401, so the body decides: 'key' | 'channel' | 'busy' | 'other'.
 */
export function refusal(status, body) {
  const message = String(body?.message || body?.error?.message || '').slice(0, 300);
  if (status === 429) return { kind: 'busy', message };
  if (status !== 401 && status !== 403) return { kind: 'other', message };
  const keyed = /key/i.test(String(body?.error?.code || '')) || /api key/i.test(message);
  return { kind: keyed || !message ? 'key' : 'channel', message };
}

/** One publishing attempt -> { account, ok, at, reason, id, url }: what was sent where, and whether it went out. */
export function slimResult(x) {
  const at = x?.details?.requests?.[0]?.timestamp || x?.details?.responses?.[0]?.timestamp || null;
  const e = x?.error;
  const reason = x?.success === false ? String(typeof e === 'string' ? e : e?.message || e?.error || (e ? JSON.stringify(e) : '') || 'Unknown error').slice(0, 240) : '';
  const url = x?.platform_data?.url;
  return {
    account: String(x?.social_account_id || ''), ok: x?.success !== false, at: isoDate(at), reason,
    id: x?.success !== false && x?.platform_data?.id ? String(x.platform_data.id) : '',
    url: typeof url === 'string' && /^https:\/\//.test(url) ? url : '',
  };
}

/** One feed item -> { id, account, platform, at, url, text, viaApi, m }. */
export function normalizePost(item) {
  if (!item || typeof item !== 'object') return null;
  const text = String(item.platform_data?.title || item.caption || '').replace(/\s+/g, ' ').trim();
  return {
    id: String(item.platform_post_id || item.social_post_result_id || ''),
    account: String(item.social_account_id || ''),
    platform: String(item.platform || '').toLowerCase(),
    at: isoDate(item.posted_at),
    url: typeof item.platform_url === 'string' && /^https:\/\//.test(item.platform_url) ? item.platform_url : '',
    text: text.length > 180 ? text.slice(0, 179) + '…' : text,
    viaApi: !!item.social_post_id, // published through Post for Me, rather than directly in the app
    m: metricsOf(item.platform, item.metrics),
  };
}

/** One connected account, with its tokens left out. */
export function sanitizeAccount(a) {
  const verified = a?.metadata?.verified_type;
  return {
    id: String(a?.id || ''),
    platform: String(a?.platform || '').toLowerCase(),
    username: a?.username || '',
    name: a?.metadata?.display_name || '',
    verified: !!verified && verified !== 'none',
    status: a?.status === 'connected' ? 'connected' : 'disconnected',
    photo: typeof a?.profile_photo_url === 'string' && /^https:\/\//.test(a.profile_photo_url) ? a.profile_photo_url : '',
  };
}
