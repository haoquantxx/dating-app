'use strict';

/**
 * Reciprocal Visibility Engine (src/services/visibility.js).
 * Core Trust Mechanic:
 * - Preferences are SYMMETRIC. If I exclude you, you also cannot see or message me.
 * - "Available now" is an opt-in, reciprocal, time-boxed filter (off by default, coarse signal, auto-expires).
 * - Consent-gated opt-in pools require BOTH sides to opt in; tags are never exposed to non-members.
 * - Permanent blocks remove mutual visibility in both directions.
 */

const CONSENT_GATED_POOLS = {
  'sober-only': {
    label: 'Sober-Lifestyle Pool',
    description: 'Only visible to members who mutually opt into sober dating.',
  },
  'poly-open': {
    label: 'ENM / Polyamorous Pool',
    description: 'Only visible to members who mutually opt into ethically non-monogamous dating.',
  },
};

// Only known pools are kept. Unknown or retired tags are dropped so leftover values cannot isolate anyone.
function sanitizeOptInTags(tags) {
  return [...new Set((tags || []).filter((tag) => Object.hasOwn(CONSENT_GATED_POOLS, tag)))];
}

function haversineKm(a, b) {
  if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

function isAvailableNow(profile, nowMs = Date.now()) {
  if (!profile?.availableUntil) return false;
  const ts = Date.parse(profile.availableUntil);
  return Number.isFinite(ts) && ts > nowMs;
}

function formatAvailabilitySignal(profile, nowMs = Date.now()) {
  if (!isAvailableNow(profile, nowMs)) return null;
  const minsLeft = Math.max(1, Math.ceil((Date.parse(profile.availableUntil) - nowMs) / 60_000));
  // Coarse signal only — never a real-time green stalker dot
  if (minsLeft <= 15) return 'Available now · ending soon';
  if (minsLeft <= 60) return `Available now · ~${Math.ceil(minsLeft / 15) * 15}m window`;
  return `Available now · ~${Math.round(minsLeft / 60)}h window`;
}

function isBlockedPair(userAId, userBId, blocks = []) {
  return (blocks || []).some(
    (b) =>
      (b.blockerId === userAId && b.blockedId === userBId) ||
      (b.blockerId === userBId && b.blockedId === userAId)
  );
}

function passesDirectionalFilter(observer, target, distanceKm) {
  const prefs = observer?.prefs || {};
  const failed = [];

  const minAge = Number(prefs.minAge ?? 18);
  const maxAge = Number(prefs.maxAge ?? 99);
  if (target.age < minAge || target.age > maxAge) {
    failed.push('age');
  }

  const maxDist = Number(prefs.maxDistanceKm ?? 100);
  if (distanceKm > maxDist) {
    failed.push('distance');
  }

  const desiredIntents = Array.isArray(prefs.lookingFor) && prefs.lookingFor.length
    ? prefs.lookingFor
    : observer?.lookingFor || [];
  const targetIntents = target?.lookingFor || [];
  if (desiredIntents.length && targetIntents.length) {
    const overlap = targetIntents.some((i) => desiredIntents.includes(i));
    if (!overlap) failed.push('looking-for');
  }

  const allowedBodyTypes = Array.isArray(prefs.bodyTypes) ? prefs.bodyTypes.filter(Boolean) : [];
  if (allowedBodyTypes.length && target.bodyType && !allowedBodyTypes.includes(target.bodyType)) {
    failed.push('body-type');
  }

  return failed;
}

function canMutuallySee(viewer, candidate, { blocks = [], nowMs = Date.now(), requireAvailableNow = false } = {}) {
  if (!viewer || !candidate || viewer.id === candidate.id) {
    return { visible: false, distanceKm: 0, reasons: [], hiddenBy: ['self'], sharedOptInTags: [] };
  }

  const distanceKm = haversineKm(viewer.coords, candidate.coords);

  // 1. Permanent symmetric block check
  if (isBlockedPair(viewer.id, candidate.id, blocks)) {
    return { visible: false, distanceKm, reasons: [], hiddenBy: ['blocked'], sharedOptInTags: [] };
  }

  // 2. Quiet mode: a user in quiet mode is invisible to everyone else
  if (candidate.quietMode) {
    return { visible: false, distanceKm, reasons: [], hiddenBy: ['quiet-mode'], sharedOptInTags: [] };
  }

  // 3. Consent-gated opt-in pools (strict double opt-in on BOTH sides)
  const viewerTags = new Set(sanitizeOptInTags(viewer.optInTags));
  const candTags = new Set(sanitizeOptInTags(candidate.optInTags));
  for (const tag of candTags) {
    if (!viewerTags.has(tag)) {
      return { visible: false, distanceKm, reasons: [], hiddenBy: ['consent-gated-pool'], sharedOptInTags: [] };
    }
  }
  for (const tag of viewerTags) {
    if (!candTags.has(tag)) {
      return { visible: false, distanceKm, reasons: [], hiddenBy: ['consent-gated-pool'], sharedOptInTags: [] };
    }
  }
  const sharedOptInTags = [...viewerTags].filter((t) => candTags.has(t));

  // 4. Symmetric two-way preference check (both directions MUST pass!)
  const viewerRejectsCand = passesDirectionalFilter(viewer, candidate, distanceKm);
  const candRejectsViewer = passesDirectionalFilter(candidate, viewer, distanceKm);
  const hiddenBy = [...new Set([...viewerRejectsCand, ...candRejectsViewer])];

  if (hiddenBy.length > 0) {
    return {
      visible: false,
      distanceKm,
      reasons: [],
      hiddenBy,
      rejectedByViewer: viewerRejectsCand,
      rejectedByCandidate: candRejectsViewer,
      sharedOptInTags: [],
    };
  }

  // 5. Reciprocal "Available now" filter (Design Decision: BOTH must be available now AND pass reciprocal filters)
  const viewerAvail = isAvailableNow(viewer, nowMs);
  const candAvail = isAvailableNow(candidate, nowMs);
  const activeFilter = Boolean(requireAvailableNow || viewer.availableNowFilter);
  if (activeFilter) {
    if (!viewerAvail || !candAvail) {
      return {
        visible: false,
        distanceKm,
        reasons: [],
        hiddenBy: ['available-now'],
        sharedOptInTags,
      };
    }
  }

  const sharedLookingFor = (viewer.lookingFor || []).filter((x) => (candidate.lookingFor || []).includes(x));
  const reasons = [
    `Mutual filters passed (${distanceKm} km away · ${sharedLookingFor.join(', ') || 'compatible intent'})`,
  ];
  if (activeFilter && viewerAvail && candAvail) {
    reasons.push(`Both opted into Available Now (${formatAvailabilitySignal(candidate, nowMs)})`);
  }
  if (sharedOptInTags.length) {
    reasons.push(`Mutual opt-in pool: ${sharedOptInTags.map((t) => CONSENT_GATED_POOLS[t]?.label || t).join(', ')}`);
  }

  return {
    visible: true,
    distanceKm,
    reasons,
    hiddenBy: [],
    sharedLookingFor,
    sharedOptInTags,
    availabilitySignal: activeFilter ? formatAvailabilitySignal(candidate, nowMs) : null,
  };
}

module.exports = {
  CONSENT_GATED_POOLS,
  sanitizeOptInTags,
  haversineKm,
  isAvailableNow,
  formatAvailabilitySignal,
  isBlockedPair,
  canMutuallySee,
};
