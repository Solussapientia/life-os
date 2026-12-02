// Tests for turning Post for Me replies into Life OS clip stats, and for the totals built from them.
// node tools/test-clips.mjs
import './agent-env.mjs';
import assert from 'node:assert/strict';
const { metricsOf, normalizePost, sanitizeAccount, isoDate, refusal, slimResult } = await import('../sync-server/clips.js');
const { summarise, inRange, engagement, compact, healthOf, plainReason } = await import('../js/clips-math.js');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { failures.push(`${name}\n    ${String(e.stack || e.message).split('\n').slice(0, 5).join('\n    ')}`); }
}

test('each platform\'s numbers land in the same fields', () => {
  assert.deepEqual(metricsOf('tiktok', { view_count: 1200, like_count: 90, comment_count: 7, share_count: 12 }),
    { views: 1200, likes: 90, comments: 7, shares: 12, saves: 0, reach: 0, watch: 0, avgWatch: 0, completion: null, follows: 0 });
  const tb = metricsOf('tiktok_business', { video_views: 5000, likes: 400, comments: 20, shares: 30, favorites: 55, reach: 4200, total_time_watched: 30000, average_time_watched: 6.4, full_video_watched_rate: 0.31, new_followers: 12 });
  assert.equal(tb.views, 5000); assert.equal(tb.saves, 55); assert.equal(tb.watch, 30000); assert.equal(tb.completion, 0.31); assert.equal(tb.follows, 12);
  const ig = metricsOf('instagram', { views: 800, likes: 60, comments: 4, shares: 9, saved: 11, reach: 700, ig_reels_video_view_total_time: 3600000, ig_reels_avg_watch_time: 4500, follows: 3 });
  assert.equal(ig.saves, 11); assert.equal(ig.watch, 3600); assert.equal(ig.avgWatch, 4.5); assert.equal(ig.follows, 3);
  const yt = metricsOf('youtube', { views: 10000, likes: 500, comments: 40, shares: 25, estimatedMinutesWatched: 300, averageViewDuration: 21, averageViewPercentage: 72.5, subscribersGained: 30, subscribersLost: 4 });
  assert.equal(yt.watch, 18000); assert.equal(yt.avgWatch, 21); assert.equal(yt.completion, 0.725); assert.equal(yt.follows, 26);
  const fb = metricsOf('facebook', { video_views: 300, reactions_total: 25, comments: 2, shares: 1, reach: 280, video_view_time: 90000, video_avg_time_watched: 3000 });
  assert.equal(fb.views, 300); assert.equal(fb.likes, 25); assert.equal(fb.watch, 90); assert.equal(fb.avgWatch, 3);
  const x = metricsOf('x', { public_metrics: { impression_count: 900, like_count: 30, reply_count: 3, retweet_count: 5, quote_count: 2, bookmark_count: 4 } });
  assert.deepEqual([x.views, x.likes, x.comments, x.shares, x.saves], [900, 30, 3, 7, 4]);
  const th = metricsOf('threads', { views: 100, likes: 9, replies: 2, shares: 1, reposts: 3, quotes: 1 });
  assert.deepEqual([th.views, th.comments, th.shares], [100, 2, 5]);
  assert.equal(metricsOf('linkedin', { videoView: 40, impressionCount: 500, likeCount: 6, commentCount: 1, shareCount: 2 }).views, 40);
  assert.equal(metricsOf('bluesky', { likeCount: 5, replyCount: 1, repostCount: 2, quoteCount: 1 }).shares, 3);
  assert.equal(metricsOf('pinterest', { lifetime_metrics: { impression: 900, video_views: 250, save: 14, reaction: 6, comment: 1 } }).views, 250);
  assert.equal(metricsOf('somethingnew', { views: 7, likes: 1 }).views, 7);
  assert.equal(metricsOf('tiktok', null), null);
  assert.equal(metricsOf('tiktok', { view_count: 'lots', like_count: -4 }).likes, 0, 'bad values never go negative or NaN');
});

test('a post keeps what the page needs and nothing else', () => {
  const p = normalizePost({
    platform: 'YouTube', platform_post_id: 'vid123', social_account_id: 'spc_1', social_post_id: 'sp_9', posted_at: '2026-11-30T15:00:00Z',
    platform_url: 'https://youtube.com/shorts/vid123', caption: 'caption text', platform_data: { title: '  The   title ' }, metrics: { views: 10, likes: 1 },
    media: [[{ url: 'https://cdn.example/secret.mp4' }]], external_account_id: 'ext',
  });
  assert.deepEqual(Object.keys(p).sort(), ['account', 'at', 'id', 'm', 'platform', 'text', 'url', 'viaApi']);
  assert.equal(p.platform, 'youtube');
  assert.equal(p.text, 'The title');
  assert.equal(p.viaApi, true);
  assert.equal(p.m.views, 10);
  assert.equal(normalizePost({ platform: 'tiktok', platform_post_id: '1', platform_url: 'javascript:alert(1)', caption: 'x'.repeat(500) }).url, '', 'only https links are kept');
  assert.equal(normalizePost({ platform: 'tiktok', platform_post_id: '1', caption: 'x'.repeat(500) }).text.length, 180);
  assert.equal(normalizePost({ platform: 'tiktok', platform_post_id: '1' }).m, null, 'no numbers yet is not the same as zero');
  assert.equal(normalizePost(null), null);
});

test('account tokens never pass through', () => {
  const a = sanitizeAccount({
    id: 'spc_1', platform: 'TikTok', username: 'clipsdaily', user_id: 'u1', profile_photo_url: 'https://p16.example/a.jpg', access_token: 'SECRET-ACCESS', refresh_token: 'SECRET-REFRESH',
    access_token_expires_at: '2027-01-01T00:00:00Z', status: 'connected', external_id: 'x', metadata: { display_name: 'Clips Daily', verified_type: 'blue' },
  });
  assert.deepEqual(a, { id: 'spc_1', platform: 'tiktok', username: 'clipsdaily', name: 'Clips Daily', verified: true, status: 'connected', photo: 'https://p16.example/a.jpg' });
  assert.ok(!JSON.stringify(a).includes('SECRET'));
  assert.equal(sanitizeAccount({ id: 'a', platform: 'x', status: 'weird', profile_photo_url: 'http://insecure/a.jpg' }).status, 'disconnected');
  assert.equal(sanitizeAccount({ id: 'a', platform: 'x', profile_photo_url: 'http://insecure/a.jpg' }).photo, '');
});

/* ---------- totals ---------- */
const NOW = Date.parse('2026-12-02T12:00:00Z');
const day = (n) => new Date(NOW - n * 864e5).toISOString();
const post = (account, platform, daysAgo, views, likes = 0, comments = 0, shares = 0, saves = 0, extra = {}) =>
  ({ id: `${account}-${daysAgo}-${views}`, account, platform, at: day(daysAgo), url: '', text: `clip ${views}`, viaApi: true, m: { views, likes, comments, shares, saves, reach: 0, watch: extra.watch || 0, avgWatch: 0, completion: null, follows: extra.follows || 0 } });
const accounts = [
  { id: 'a1', platform: 'tiktok', username: 'one', name: '', verified: false, status: 'connected', photo: '' },
  { id: 'a2', platform: 'youtube', username: 'two', name: '', verified: false, status: 'connected', photo: '' },
  { id: 'a3', platform: 'instagram', username: 'three', name: '', verified: false, status: 'disconnected', photo: '' },
];
const posts = [
  post('a1', 'tiktok', 1, 1000, 100, 10, 5, 5), post('a1', 'tiktok', 3, 3000, 150, 20, 10, 20, { watch: 7200 }), post('a1', 'tiktok', 10, 500, 20),
  post('a2', 'youtube', 2, 2000, 80, 8, 2, 0, { follows: 6 }), post('a2', 'youtube', 40, 9000, 300),
  { id: 'nometrics', account: 'a2', platform: 'youtube', at: day(0.5), url: '', text: 'just posted', viaApi: true, m: null },
];

test('totals for a period, by platform and by account', () => {
  const s = summarise({ accounts, posts }, { days: 7, now: NOW });
  assert.equal(s.total.clips, 4);
  assert.equal(s.total.views, 6000);
  assert.equal(s.total.likes, 330);
  assert.equal(s.total.engagements, 330 + 38 + 17 + 25);
  assert.equal(s.total.watch, 7200);
  assert.equal(s.total.follows, 6);
  assert.equal(Math.round(s.total.avgViews), 2000, 'average over clips that have numbers');
  assert.equal(s.total.rate, engagement(s.total));
  assert.deepEqual(s.platforms.map((p) => [p.platform, p.views, p.clips, p.accounts]), [['tiktok', 4000, 2, 1], ['youtube', 2000, 2, 1], ['instagram', 0, 0, 1]]);
  const a1 = s.accounts.find((a) => a.id === 'a1');
  assert.equal(a1.views, 4000); assert.equal(a1.clips, 2); assert.equal(a1.best.m.views, 3000); assert.equal(a1.daysSincePost, 1);
  assert.equal(s.accounts[0].id, 'a1', 'most views first');
  assert.equal(s.accounts.find((a) => a.id === 'a3').daysSincePost, null);
  assert.deepEqual(s.top.map((p) => p.m.views), [3000, 2000, 1000]);
  assert.equal(s.recent[0].id, 'nometrics');
  assert.equal(s.previous.clips, 1, 'the 7 days before that');
  assert.equal(s.days.length, 7);
  assert.equal(s.days.reduce((n, d) => n + d.clips, 0), 4);
  assert.equal(s.days.reduce((n, d) => n + d.views, 0), 6000);
  assert.equal(s.disconnected.length, 1);
  assert.equal(s.quiet.map((a) => a.id).join(), '', 'nobody connected has gone quiet in a 7 day window');
});
test('filters: platform, a longer window, and everything fetched', () => {
  assert.equal(summarise({ accounts, posts }, { days: 7, platform: 'youtube', now: NOW }).total.views, 2000);
  assert.equal(summarise({ accounts, posts }, { days: 28, now: NOW }).total.views, 6500);
  const all = summarise({ accounts, posts }, { days: 0, now: NOW });
  assert.equal(all.total.views, 15500);
  assert.equal(all.previous, null);
  assert.equal(all.top[0].m.views, 9000);
  assert.ok(inRange(posts[0], 7, NOW) && !inRange(posts[4], 7, NOW));
  const quiet = summarise({ accounts, posts: posts.filter((p) => p.account !== 'a2') }, { days: 28, now: NOW }).quiet;
  assert.equal(quiet.map((a) => a.id).join(), 'a2', 'a connected account with no clips is flagged');
  const empty = summarise({ accounts: [], posts: [] }, { days: 7, now: NOW });
  assert.equal(empty.total.views, 0); assert.equal(empty.total.rate, 0); assert.equal(empty.top.length, 0);
});
test('dates come out readable by every browser', () => {
  assert.equal(isoDate('2026-11-27T09:09:03+0000'), '2026-11-27T09:09:03.000Z', 'Instagram leaves the colon out of the offset');
  assert.equal(isoDate('2026-11-27T09:08:40.000Z'), '2026-11-27T09:08:40.000Z');
  assert.equal(isoDate('2026-12-07T02:06:00+00:00'), '2026-12-07T02:06:00.000Z');
  assert.equal(isoDate('nonsense'), null); assert.equal(isoDate(undefined), null);
  assert.equal(normalizePost({ platform: 'instagram', platform_post_id: '1', posted_at: '2026-11-27T09:09:03+0000' }).at, '2026-11-27T09:09:03.000Z');
});

test('a dead API key is told apart from one channel whose sign-in lapsed', () => {
  assert.equal(refusal(401, { meta: {}, error: { code: 'err:frontline:client:invalid_key', message: 'Authentication failed. The provided API key is invalid.' } }).kind, 'key');
  const ch = refusal(401, { statusCode: 401, message: 'The connected YouTube account could not be authenticated. Please reconnect the account.' });
  assert.equal(ch.kind, 'channel'); assert.match(ch.message, /reconnect/);
  assert.equal(refusal(401, null).kind, 'key', 'an unexplained 401 is treated as the key');
  assert.equal(refusal(429, {}).kind, 'busy');
  assert.equal(refusal(500, { message: 'boom' }).kind, 'other');
});

test('publishing attempts are slimmed down and summed per channel', () => {
  const okRow = slimResult({ social_account_id: 'a1', success: true, error: null, platform_data: { id: 'vid9', url: 'https://www.youtube.com/watch?v=vid9' },
    details: { requests: [{ timestamp: '2026-11-18T15:12:44.812Z', postRequest: { secret: 'x'.repeat(5000) } }] }, media: [{ url: 'https://storage/x.mp4' }] });
  assert.deepEqual(okRow, { account: 'a1', ok: true, at: '2026-11-18T15:12:44.812Z', reason: '', id: 'vid9', url: 'https://www.youtube.com/watch?v=vid9' });
  const badRow = slimResult({ social_account_id: 'a1', success: false, error: 'Failed to post to Youtube: invalid_grant', platform_data: null, details: { requests: [{ timestamp: '2026-11-30T01:54:48.312Z' }] } });
  assert.deepEqual(badRow, { account: 'a1', ok: false, at: '2026-11-30T01:54:48.312Z', reason: 'Failed to post to Youtube: invalid_grant', id: '', url: '' });
  assert.equal(slimResult({ social_account_id: 'a2', success: false, error: { message: 'nope' }, details: { requests: [] } }).reason, 'nope');
  assert.equal(slimResult({ social_account_id: 'a2', success: false, error: null }).reason, 'Unknown error');

  const fb = { account: 'fb', ok: false, at: null, reason: 'Account needs to be reconnected: Error validating access token: Sessions for the user are not allowed because the user is not a confirmed user.' };
  const h = healthOf([okRow, badRow, { ...badRow, at: '2026-11-29T01:00:00.000Z' }, fb, fb, { account: 'fb', ok: true, at: '2026-11-16T10:00:00.000Z', reason: '' },
    { account: 'tt', ok: false, at: '2026-11-20T10:00:00.000Z', reason: 'Failed to post to TikTok' }, { account: 'tt', ok: true, at: '2026-11-27T10:00:00.000Z', reason: '' }]);
  const of = (id) => h.find((x) => x.account === id);
  assert.deepEqual([of('a1').checked, of('a1').ok, of('a1').failed, of('a1').failing, of('a1').reconnect], [3, 1, 2, true, true]);
  assert.equal(of('a1').lastOkAt, '2026-11-18T15:12:44.812Z');
  assert.match(of('a1').reason, /sign-in has expired/);
  assert.deepEqual([of('fb').failing, of('fb').reconnect], [true, true], 'undated failures that outnumber successes count as current');
  assert.match(of('fb').reason, /Facebook has not confirmed/);
  assert.deepEqual([of('tt').failing, of('tt').failed], [false, 1], 'one old failure followed by a success is not a broken channel');
  assert.equal(plainReason('Failed to post to TikTok').text, 'The platform did not accept the post');
  assert.match(plainReason('The request cannot be completed because you have exceeded your <a href="/youtube/data/getting-started#quota">quota</a>.').text, /daily upload limit/);
  assert.equal(of('tt').reconnect, false);
  assert.equal(plainReason('Failed to post to TikTok: video too long').text, 'video too long');
});

test('broken channels are named, with why, and are not also called quiet', () => {
  const accs = [...accounts, { id: 'a4', platform: 'youtube', username: 'four', name: '', verified: false, status: 'connected', photo: '' }, { id: 'a5', platform: 'facebook', username: 'five', name: '', verified: false, status: 'connected', photo: '' }];
  const health = healthOf([{ account: 'a4', ok: false, at: day(1), reason: 'Failed to post to Youtube: invalid_grant' }, { account: 'a4', ok: true, at: day(9), reason: '' }, { account: 'a1', ok: true, at: day(1), reason: '' }]);
  const skipped = [{ id: 'a5', username: 'five', platform: 'facebook', reason: 'The connected Facebook account could not be authenticated. Please reconnect the account.', reconnect: true }];
  const s = summarise({ accounts: accs, posts, health, skipped }, { days: 7, now: NOW });
  assert.deepEqual(s.broken.map((a) => a.id).sort(), ['a3', 'a4', 'a5']);
  const a4 = s.broken.find((a) => a.id === 'a4');
  assert.equal(a4.reconnect, true); assert.equal(a4.failedSince, day(9)); assert.deepEqual(a4.posted, { checked: 2, ok: 1, failed: 1 });
  assert.match(s.broken.find((a) => a.id === 'a5').why, /connection has expired/);
  assert.equal(s.broken.find((a) => a.id === 'a3').why, 'It is disconnected in Post for Me');
  assert.equal(s.quiet.length, 0, 'a4 and a5 have no clips, but they are listed as broken instead');
  assert.equal(s.accounts.find((a) => a.id === 'a1').broken, false);
  assert.equal(summarise({ accounts, posts }, { days: 7, now: NOW }).broken.length, 1, 'works without health data');
});

test('numbers read well', () => {
  assert.equal(compact(950), '950');
  assert.equal(compact(1200), '1.2K');
  assert.equal(compact(15500), '15.5K');
  assert.equal(compact(2400000), '2.4M');
  assert.equal(compact(0), '0');
});

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log('\n' + failures.map((f) => `FAIL ${f}`).join('\n\n')); process.exit(1); }
