'use strict';

/**
 * Compatibility-Sorted Grid & Transparency Builder (src/services/compatibility.js).
 * Default sort: Compatibility Score + Gentle Freshness — NEVER sorted by online presence!
 */

const { canMutuallySee, isAvailableNow, formatAvailabilitySignal } = require('./visibility');
const { compareMusicTaste } = require('./music-taste');
const { compareVibe } = require('./vibe');

function computeFreshnessScore(lastActiveAt, nowMs = Date.now()) {
  const ts = Date.parse(lastActiveAt || '');
  if (!Number.isFinite(ts)) return 50;
  const ageHours = Math.max(0, (nowMs - ts) / 3_600_000);
  // Gentle decay over 7 days — rewards recent real activity without punishing anyone for being offline!
  return Math.max(20, Math.round(100 - Math.min(80, (ageHours / 168) * 80)));
}

function buildCompatibilityGrid({ viewer, profiles = [], blocks = [], likes = [], nowMs = Date.now() } = {}) {
  const visible = [];
  const hiddenCounts = {
    totalHidden: 0,
    ageOrDistance: 0,
    lookingForOrBody: 0,
    availableNowPool: 0,
    consentGatedPool: 0,
    blockedOrQuiet: 0,
  };

  const likedByViewer = new Set((likes || []).filter((l) => l.fromUserId === viewer.id).map((l) => l.toUserId));
  const likedViewer = new Set((likes || []).filter((l) => l.toUserId === viewer.id).map((l) => l.fromUserId));

  for (const candidate of profiles) {
    if (candidate.id === viewer.id) continue;
    const vis = canMutuallySee(viewer, candidate, { blocks, nowMs, requireAvailableNow: viewer.availableNowFilter });
    if (!vis.visible) {
      hiddenCounts.totalHidden += 1;
      if (vis.hiddenBy.includes('blocked') || vis.hiddenBy.includes('quiet-mode')) hiddenCounts.blockedOrQuiet += 1;
      else if (vis.hiddenBy.includes('consent-gated-pool')) hiddenCounts.consentGatedPool += 1;
      else if (vis.hiddenBy.includes('available-now')) hiddenCounts.availableNowPool += 1;
      else if (vis.hiddenBy.includes('age') || vis.hiddenBy.includes('distance')) hiddenCounts.ageOrDistance += 1;
      else hiddenCounts.lookingForOrBody += 1;
      continue;
    }

    const musicMatch = compareMusicTaste(viewer.musicTracks, candidate.musicTracks);
    const vibeMatch = compareVibe(viewer, candidate);
    const freshness = computeFreshnessScore(candidate.lastActiveAt, nowMs);

    const intentScore = Math.min(100, 60 + (vis.sharedLookingFor?.length || 1) * 20);
    const compatibilityScore = vibeMatch.enabled
      ? Math.round(intentScore * 0.35 + musicMatch.score * 0.35 + vibeMatch.score * 0.2 + freshness * 0.1)
      : Math.round(intentScore * 0.45 + musicMatch.score * 0.4 + freshness * 0.15);

    const whyYouSeeThem = [...vis.reasons];
    if (musicMatch.score >= 25) {
      whyYouSeeThem.push(`Music taste (${musicMatch.score}%): ${musicMatch.summary}`);
    }
    if (vibeMatch.enabled && vibeMatch.sharedVibes.length) {
      whyYouSeeThem.push(`Photo vibe (${vibeMatch.score}%): ${vibeMatch.sharedVibes.join(', ')}`);
    }

    visible.push({
      id: candidate.id,
      displayName: candidate.displayName,
      age: candidate.age,
      city: candidate.city,
      distanceKm: vis.distanceKm,
      bodyType: candidate.bodyType,
      bio: candidate.bio,
      lookingFor: candidate.lookingFor,
      avatarTone: candidate.avatarTone || 'tone-chill',
      initials: candidate.initials || candidate.displayName.slice(0, 2).toUpperCase(),
      musicTracks: candidate.musicTracks,
      vibeTags: vibeMatch.enabled ? candidate.vibeTags : [],
      sharedOptInTags: vis.sharedOptInTags,
      compatibilityScore,
      freshnessScore: freshness,
      musicMatch,
      vibeMatch,
      // Only expose coarse availability badge when viewer opted into Available Now filter (never a mandatory online dot!)
      availabilitySignal: vis.availabilitySignal,
      whyYouSeeThem,
      youLikedThem: likedByViewer.has(candidate.id),
      theyLikedYou: likedViewer.has(candidate.id),
      isMutualLike: likedByViewer.has(candidate.id) && likedViewer.has(candidate.id),
    });
  }

  // Sort strictly by compatibilityScore, then freshness — NEVER by online presence!
  visible.sort((a, b) => b.compatibilityScore - a.compatibilityScore || b.freshnessScore - a.freshnessScore);

  return {
    viewerStatus: {
      quietMode: Boolean(viewer.quietMode),
      availableNowActive: isAvailableNow(viewer, nowMs),
      availableSignal: formatAvailabilitySignal(viewer, nowMs),
      availableNowFilter: Boolean(viewer.availableNowFilter),
    },
    grid: visible,
    hiddenAudit: hiddenCounts,
  };
}

module.exports = { buildCompatibilityGrid, computeFreshnessScore };
