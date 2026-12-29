'use strict';

/**
 * Viewer Profile, Reciprocal Preferences, Available-Now & Grid Service (src/services/profile.js).
 */

const datingStore = require('../db/dating-store');
const { buildCompatibilityGrid } = require('./compatibility');
const { CONSENT_GATED_POOLS, sanitizeOptInTags, isAvailableNow, formatAvailabilitySignal } = require('./visibility');
const { analyzePhotoVibe, ALLOWED_VIBES } = require('./vibe');

function getViewer(state, viewerId = 'me') {
  const viewer = state.profiles.find((p) => p.id === viewerId) || state.profiles[0];
  if (!viewer) throw Object.assign(new Error('Profile not found.'), { status: 404 });
  return viewer;
}

function getWorkspaceState({ viewerId = 'me', nowMs = Date.now() } = {}) {
  const state = datingStore.loadState();
  const viewer = getViewer(state, viewerId);

  // Auto-expire availableNowFilter cleanly if the viewer's time-boxed window elapsed!
  if (viewer.availableNowFilter && !isAvailableNow(viewer, nowMs)) {
    viewer.availableNowFilter = false;
    viewer.availableUntil = null;
    datingStore.saveState(state);
  }

  const gridResult = buildCompatibilityGrid({
    viewer,
    profiles: state.profiles,
    blocks: state.blocks,
    likes: state.likes,
    nowMs,
  });

  return {
    viewer,
    availableVibes: ALLOWED_VIBES,
    consentGatedPools: CONSENT_GATED_POOLS,
    ...gridResult,
  };
}

function updateProfileAndPrefs({ viewerId = 'me', patch = {}, nowMs = Date.now() } = {}) {
  const state = datingStore.loadState();
  const viewer = getViewer(state, viewerId);

  if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
    viewer.displayName = patch.displayName.trim().slice(0, 48);
  }
  if (patch.age !== undefined) {
    const age = Number(patch.age);
    if (!Number.isFinite(age) || age < 18 || age > 99) {
      throw Object.assign(new Error('Age must be between 18 and 99.'), { status: 400 });
    }
    viewer.age = Math.round(age);
  }
  if (typeof patch.bodyType === 'string' && patch.bodyType.trim()) {
    viewer.bodyType = patch.bodyType.trim().toLowerCase();
  }
  if (typeof patch.bio === 'string') {
    viewer.bio = patch.bio.trim().slice(0, 320);
  }
  if (Array.isArray(patch.lookingFor) && patch.lookingFor.length) {
    viewer.lookingFor = patch.lookingFor.map((s) => String(s).trim()).filter(Boolean);
  }
  if (patch.prefs && typeof patch.prefs === 'object') {
    const minAge = Math.max(18, Math.min(99, Number(patch.prefs.minAge ?? viewer.prefs.minAge ?? 21)));
    const maxAge = Math.max(minAge, Math.min(99, Number(patch.prefs.maxAge ?? viewer.prefs.maxAge ?? 40)));
    const maxDistanceKm = Math.max(1, Math.min(500, Number(patch.prefs.maxDistanceKm ?? viewer.prefs.maxDistanceKm ?? 25)));
    const lookingFor = Array.isArray(patch.prefs.lookingFor)
      ? patch.prefs.lookingFor.map((s) => String(s).trim()).filter(Boolean)
      : viewer.prefs.lookingFor;
    const bodyTypes = Array.isArray(patch.prefs.bodyTypes)
      ? patch.prefs.bodyTypes.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : viewer.prefs.bodyTypes;

    viewer.prefs = { minAge, maxAge, maxDistanceKm, lookingFor, bodyTypes };
  }
  if (patch.musicTracks !== undefined) {
    const arr = Array.isArray(patch.musicTracks)
      ? patch.musicTracks
      : String(patch.musicTracks || '').split(/\r?\n|;/);
    viewer.musicTracks = arr.map((s) => String(s).trim()).filter(Boolean).slice(0, 25);
  }
  if (typeof patch.vibeMatchingEnabled === 'boolean') {
    viewer.vibeMatchingEnabled = patch.vibeMatchingEnabled;
  }
  if (Array.isArray(patch.vibeTags)) {
    viewer.vibeTags = patch.vibeTags.filter((t) => ALLOWED_VIBES.includes(t));
  }
  if (Array.isArray(patch.desiredVibeTags)) {
    viewer.desiredVibeTags = patch.desiredVibeTags.filter((t) => ALLOWED_VIBES.includes(t));
  }
  if (typeof patch.quietMode === 'boolean') {
    viewer.quietMode = patch.quietMode;
    // Quiet mode turns off Available Now automatically
    if (viewer.quietMode) {
      viewer.availableNowFilter = false;
      viewer.availableUntil = null;
    }
  }
  if (Array.isArray(patch.optInTags)) {
    viewer.optInTags = sanitizeOptInTags(patch.optInTags);
  }

  viewer.lastActiveAt = new Date(nowMs).toISOString();
  datingStore.saveState(state);
  return getWorkspaceState({ viewerId, nowMs });
}

function setAvailableNow({ viewerId = 'me', enabled = false, durationMinutes = 60, nowMs = Date.now() } = {}) {
  const state = datingStore.loadState();
  const viewer = getViewer(state, viewerId);

  if (!enabled) {
    viewer.availableNowFilter = false;
    viewer.availableUntil = null;
  } else {
    if (viewer.quietMode) {
      throw Object.assign(
        new Error('Turn off Quiet Mode before joining the reciprocal Available Now pool.'),
        { status: 400 }
      );
    }
    const mins = Math.max(15, Math.min(180, Number(durationMinutes || 60)));
    viewer.availableNowFilter = true;
    viewer.availableUntil = new Date(nowMs + mins * 60_000).toISOString();
  }

  viewer.lastActiveAt = new Date(nowMs).toISOString();
  datingStore.saveState(state);
  return {
    availableNowActive: isAvailableNow(viewer, nowMs),
    availableSignal: formatAvailabilitySignal(viewer, nowMs),
    ...getWorkspaceState({ viewerId, nowMs }),
  };
}

async function analyzeAndSavePhotoVibe({ viewerId = 'me', filename, base64Data, mimeType, caption } = {}) {
  const analysis = await analyzePhotoVibe({ filename, base64Data, mimeType, caption });
  const state = datingStore.loadState();
  const viewer = getViewer(state, viewerId);
  viewer.vibeTags = analysis.vibeTags;
  viewer.vibeMatchingEnabled = true;
  datingStore.saveState(state);
  return {
    analysis,
    workspace: getWorkspaceState({ viewerId }),
  };
}

function resetDemoWorkspace() {
  datingStore.resetState();
  return getWorkspaceState({ viewerId: 'me' });
}

module.exports = {
  getWorkspaceState,
  updateProfileAndPrefs,
  setAvailableNow,
  analyzeAndSavePhotoVibe,
  resetDemoWorkspace,
};
