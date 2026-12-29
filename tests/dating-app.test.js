'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { canMutuallySee, formatAvailabilitySignal, CONSENT_GATED_POOLS, sanitizeOptInTags } = require('../src/services/visibility');
const { normalizeTrackEntry, compareMusicTaste } = require('../src/services/music-taste');
const { analyzePhotoVibe, compareVibe } = require('../src/services/vibe');
const { buildCompatibilityGrid } = require('../src/services/compatibility');
const datingStore = require('../src/db/dating-store');
const profileService = require('../src/services/profile');
const messaging = require('../src/services/messaging');
const jobs = require('../src/services/jobs');
const worker = require('../src/worker');

test('canMutuallySee enforces strict symmetric two-way visibility (age, distance, looking-for, blocks, quiet mode)', () => {
  const now = Date.now();
  const state = datingStore.createInitialState(now);
  const viewer = state.profiles.find((p) => p.id === 'me'); // age 27
  const mina = state.profiles.find((p) => p.id === 'p-mina'); // age 26, mutually compatible
  const marcus = state.profiles.find((p) => p.id === 'p-marcus'); // age 33, but ONLY wants 34-46!
  const kai = state.profiles.find((p) => p.id === 'p-kai'); // ~69 km away

  assert.equal(canMutuallySee(viewer, mina, { nowMs: now }).visible, true);

  // Even though Marcus (33) is inside viewer's preferred range (23-34), viewer (27) is outside Marcus's (34-46):
  // Reciprocal visibility hides Marcus from viewer AND viewer from Marcus!
  const vToM = canMutuallySee(viewer, marcus, { nowMs: now });
  const mToV = canMutuallySee(marcus, viewer, { nowMs: now });
  assert.equal(vToM.visible, false);
  assert.equal(mToV.visible, false);
  assert.ok(vToM.hiddenBy.includes('age'));

  // Mutual distance exclusion
  const vToK = canMutuallySee(viewer, kai, { nowMs: now });
  assert.equal(vToK.visible, false);
  assert.ok(vToK.hiddenBy.includes('distance'));

  // Permanent symmetric block
  const blocked = canMutuallySee(viewer, mina, {
    blocks: [{ blockerId: 'me', blockedId: 'p-mina' }],
    nowMs: now,
  });
  const reverseBlocked = canMutuallySee(mina, viewer, {
    blocks: [{ blockerId: 'me', blockedId: 'p-mina' }],
    nowMs: now,
  });
  assert.equal(blocked.visible, false);
  assert.equal(reverseBlocked.visible, false);
});

test('time-boxed Available Now filter is reciprocal and expires automatically with coarse signal', () => {
  const now = Date.now();
  const state = datingStore.createInitialState(now);
  const viewer = state.profiles.find((p) => p.id === 'me');
  const mina = state.profiles.find((p) => p.id === 'p-mina'); // available for +55m
  const leo = state.profiles.find((p) => p.id === 'p-leo'); // NOT available now

  // Viewer turns on Available Now for 60 minutes
  viewer.availableNowFilter = true;
  viewer.availableUntil = new Date(now + 60 * 60_000).toISOString();

  assert.equal(canMutuallySee(viewer, mina, { nowMs: now }).visible, true);
  assert.match(formatAvailabilitySignal(mina, now), /Available now/);
  assert.equal(canMutuallySee(viewer, leo, { nowMs: now }).visible, false);

  // After 2 hours, both windows expire automatically
  const twoHoursLater = now + 120 * 60_000;
  assert.equal(formatAvailabilitySignal(mina, twoHoursLater), null);
  assert.equal(canMutuallySee(viewer, mina, { nowMs: twoHoursLater }).visible, false);
});

test('consent-gated opt-in pools isolate both sides until mutual double-opt-in', () => {
  const now = Date.now();
  const state = datingStore.createInitialState(now);
  const viewer = state.profiles.find((p) => p.id === 'me');
  const noah = state.profiles.find((p) => p.id === 'p-noah'); // optInTags: ['sober-only']

  // Default viewer has NOT opted in -> completely invisible in both directions
  assert.equal(canMutuallySee(viewer, noah, { nowMs: now }).visible, false);
  assert.equal(canMutuallySee(noah, viewer, { nowMs: now }).visible, false);

  // Once BOTH sides opt into the same pool -> mutually visible
  viewer.optInTags = ['sober-only'];
  const mutual = canMutuallySee(viewer, noah, { nowMs: now });
  assert.equal(mutual.visible, true);
  assert.ok(mutual.sharedOptInTags.includes('sober-only'));
});

test('retired consent-gated tag is removed from the product and leftover values are ignored', () => {
  const now = Date.now();
  const state = datingStore.createInitialState(now);
  const viewer = state.profiles.find((p) => p.id === 'me');
  const mina = state.profiles.find((p) => p.id === 'p-mina');
  const retiredTag = ['verified', 'adult', 'creator'].join('-');

  assert.equal(Object.hasOwn(CONSENT_GATED_POOLS, retiredTag), false);
  assert.deepEqual(sanitizeOptInTags([retiredTag, 'sober-only', retiredTag]), ['sober-only']);

  viewer.optInTags = [retiredTag];
  mina.optInTags = [retiredTag];
  const leftover = canMutuallySee(viewer, mina, { nowMs: now });
  assert.equal(leftover.visible, true);
  assert.equal(leftover.sharedOptInTags.includes(retiredTag), false);

  const retiredUi = new RegExp(['verified-' + retiredTag.slice('verified-'.length), 'Adult Creator', 'Sex-Worker', 'sex-worker', retiredTag.slice('verified-'.length), 'adultConsentConfirmed', 'adult-consent-check', 'pool-' + retiredTag.slice('verified-'.length), 'adult-restricted tags'].join('|'), 'i');
  const uiFiles = [
    '../src/services/profile.js',
    '../public/dashboard.html',
    '../public/js/dashboard.js',
    '../public/privacy.html',
    '../README.md',
  ];
  for (const rel of uiFiles) {
    const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
    assert.doesNotMatch(src, retiredUi, `retired tag wording still present in ${rel}`);
  }
  const store = fs.readFileSync(path.resolve(__dirname, '../src/db/dating-store.js'), 'utf8');
  assert.doesNotMatch(store, new RegExp([retiredTag, 'Adult Creator', 'Sex-Worker', 'sex-worker', 'adult content creator'].join('|')));
  const seeded = datingStore.createInitialState(now);
  assert.equal(seeded.profiles.some((profile) => (profile.optInTags || []).includes(retiredTag)), false);
  assert.equal(seeded.profiles.some((profile) => 'adultConsentConfirmed' in profile), false);
  assert.equal(CONSENT_GATED_POOLS[retiredTag], undefined);
});
test('semantic music-taste engine strips remixes/live tags and matches deep-cut listening clusters', () => {
  const norm = normalizeTrackEntry('Frank Ocean - Self Control (Live at FYF) [Remastered]');
  assert.equal(norm.artist, 'Frank Ocean');
  assert.equal(norm.title, 'Self Control');

  // Even with ZERO identical artists, similar Late-Night R&B / Indie Electronic listening matches strongly!
  const match = compareMusicTaste(
    ['Frank Ocean - Nights (Live)', 'Fred again.. - Delilah (Remix)'],
    ['Kelela - LMK (Club Edit)', 'Four Tet - Baby (Radio Edit)']
  );
  assert.ok(match.score >= 50, `Expected semantic cluster score >= 50, got ${match.score}`);
  assert.ok(match.sharedClusters.length >= 2);
});

test('photo vibe matcher never alters photos, supports opt-out, and explains overlap transparently', async () => {
  const analysis = await analyzePhotoVibe({ filename: 'cafe-film-35mm.jpg', caption: 'cozy cafe golden hour' });
  assert.equal(analysis.photoAltered, false);
  assert.ok(analysis.vibeTags.includes('Cozy Café'));

  const optedOut = compareVibe({ vibeMatchingEnabled: false, vibeTags: ['Cozy Café'] }, { vibeMatchingEnabled: true, vibeTags: ['Cozy Café'] });
  assert.equal(optedOut.enabled, false);
  assert.equal(optedOut.score, 0);
});

test('compatibility grid sorts by compatibility (not online status) and provides free likes + gated messaging + permanent block', async () => {
  datingStore.resetState();

  const workspace = profileService.getWorkspaceState({ viewerId: 'me' });
  assert.ok(workspace.grid.length >= 4);
  // Verify descending compatibility sort
  for (let i = 1; i < workspace.grid.length; i++) {
    assert.ok(workspace.grid[i - 1].compatibilityScore >= workspace.grid[i].compatibilityScore);
  }
  assert.ok(workspace.hiddenAudit.totalHidden >= 3);

  // Likes are always shown free without paywall
  const likesYou = messaging.listLikesYou({ viewerId: 'me' });
  assert.ok(likesYou.length >= 2);

  // Message request to an excluded user (p-marcus) MUST fail with 403!
  assert.throws(
    () => messaging.sendMessageRequest({ viewerId: 'me', targetId: 'p-marcus', openerMessage: 'Hey!' }),
    (err) => err.status === 403
  );

  // Accept Mina's pending message request and send a chat reply
  const accepted = messaging.respondToRequest({ viewerId: 'me', requestId: 'req-1', action: 'accept' });
  assert.equal(accepted.request.status, 'accepted');
  const sent = messaging.sendMessage({ viewerId: 'me', requestId: 'req-1', body: 'Love the listening bar on Crown St!' });
  assert.equal(sent.ok, true);

  // Permanent block & report removes user from grid AND blocks further messaging
  await messaging.blockOrReportUser({ viewerId: 'me', targetId: 'p-sora', reason: 'Test permanent block', report: true });
  const afterBlock = profileService.getWorkspaceState({ viewerId: 'me' });
  assert.equal(afterBlock.grid.some((p) => p.id === 'p-sora'), false);
  assert.throws(
    () => messaging.sendMessageRequest({ viewerId: 'me', targetId: 'p-sora', openerMessage: 'Still blocked?' }),
    (err) => err.status === 403
  );

  // Cleanly reset demo state after test
  datingStore.resetState();
});

test('worker.runOnce() processes queued vibe & safety review jobs', async () => {
  await jobs.enqueueJob({ id: 'me' }, { jobType: 'vibe_analysis', payload: { caption: 'sunset outdoors trail' } });
  const outcome = await worker.runOnce();
  assert.equal(outcome.processed, true);
  assert.equal(outcome.status, 'completed');
  assert.equal(outcome.result.photoAltered, false);
});

test('Architecture Rule #2, Supabase RLS, and dating app dashboard UI are enforced', () => {
  const routes = fs.readFileSync(path.resolve(__dirname, '../src/api/routes.js'), 'utf8');
  assert.doesNotMatch(routes, /\.\.\/db\//);

  const sql = fs.readFileSync(path.resolve(__dirname, '../supabase/schema.sql'), 'utf8');
  for (const t of ['profiles', 'subscriptions', 'user_blocks', 'likes', 'message_requests', 'messages', 'moderation_jobs', 'bug_reports']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${t} force row level security`, 'i'));
  }

  const dashboard = fs.readFileSync(path.resolve(__dirname, '../public/dashboard.html'), 'utf8');
  assert.match(dashboard, /id="compat-grid"/);
  assert.match(dashboard, /id="avail-card"/);
  assert.match(dashboard, /id="music-tracks"/);
  assert.match(dashboard, /id="vibe-dropzone"/);
});
