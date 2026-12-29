'use strict';

/**
 * Local JSON State Store for the dating app (src/db/dating-store.js).
 * Provides realistic seeded profiles + persistent likes, blocks, message requests, and chats.
 */

const crypto = require('node:crypto');
const storage = require('../storage/local-files');
const { sanitizeOptInTags } = require('../services/visibility');

const STATE_FILE = 'dating-state.json';

function createInitialState(nowMs = Date.now()) {
  const min = 60_000;
  const hour = 60 * min;

  const profiles = [
    {
      id: 'me',
      displayName: 'You (Alex)',
      age: 27,
      city: 'Central',
      coords: { lat: -33.8688, lng: 151.2093 },
      bodyType: 'athletic',
      bio: 'Late-night espresso, vinyl digging, and zero-pressure conversations.',
      lookingFor: ['Dating', 'Long-term', 'Friends'],
      prefs: {
        minAge: 23,
        maxAge: 34,
        maxDistanceKm: 20,
        lookingFor: ['Dating', 'Long-term', 'Friends'],
        bodyTypes: [], // empty = open to all
      },
      musicTracks: [
        'Frank Ocean - Self Control (Live at FYF)',
        'Fred again.. - Delilah (pull me out of this) [Remix]',
        'Tatsuro Yamashita - Plastic Love (Remastered)',
        'Khruangbin - White Gloves (feat. Leon Bridges)',
      ],
      vibeTags: ['Cozy Café', 'Film Grain', 'Warm Golden Hour'],
      desiredVibeTags: ['Cozy Café', 'Film Grain', 'Warm Golden Hour', 'Nightlife / Neon'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: null,
      availableNowFilter: false,
      avatarTone: 'tone-kpop',
      initials: 'AX',
      lastActiveAt: new Date(nowMs - 5 * min).toISOString(),
    },
    {
      id: 'p-mina',
      displayName: 'Mina',
      age: 26,
      city: 'Surry Hills',
      coords: { lat: -33.8842, lng: 151.2116 }, // ~1.7 km
      bodyType: 'slim',
      bio: 'Analog camera collector & sound designer. Always hunting for quiet listening bars.',
      lookingFor: ['Dating', 'Long-term'],
      prefs: { minAge: 24, maxAge: 33, maxDistanceKm: 15, lookingFor: ['Dating', 'Long-term'], bodyTypes: [] },
      musicTracks: [
        'Kelela - LMK (Club Remix)',
        'Frank Ocean - Nights (Studio Cut)',
        'Four Tet - Baby (Radio Edit)',
        'Lamp - For Lovers (2004 Remaster)',
      ],
      vibeTags: ['Film Grain', 'Cozy Café', 'Minimalist Studio'],
      desiredVibeTags: ['Film Grain', 'Cozy Café'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: new Date(nowMs + 55 * min).toISOString(),
      avatarTone: 'tone-am',
      initials: 'MN',
      lastActiveAt: new Date(nowMs - 12 * min).toISOString(),
    },
    {
      id: 'p-leo',
      displayName: 'Leo',
      age: 29,
      city: 'Newtown',
      coords: { lat: -33.8975, lng: 151.1793 }, // ~4.2 km
      bodyType: 'athletic',
      bio: 'Architect by day, crate-digger & ramen nerd by night. Looking for intentional dates.',
      lookingFor: ['Dating', 'Long-term', 'Friends'],
      prefs: { minAge: 23, maxAge: 35, maxDistanceKm: 25, lookingFor: ['Dating', 'Long-term'], bodyTypes: [] },
      musicTracks: [
        'Khruangbin - Time (You and I) [Live]',
        'Anri - Remember Summer Days (Remastered)',
        'Kaytranada - 10% (feat. Kali Uchis)',
        'Jamie xx - Gosh',
      ],
      vibeTags: ['Warm Golden Hour', 'Cozy Café', 'Outdoors / Trail'],
      desiredVibeTags: ['Warm Golden Hour', 'Cozy Café'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: null,
      avatarTone: 'tone-chill',
      initials: 'LO',
      lastActiveAt: new Date(nowMs - 2 * hour).toISOString(),
    },
    {
      id: 'p-sora',
      displayName: 'Sora',
      age: 25,
      city: 'Darlinghurst',
      coords: { lat: -33.8772, lng: 151.2194 }, // ~1.3 km
      bodyType: 'average',
      bio: 'Visual artist & midnight synth producer. Down for spontaneous gallery walks or late tea.',
      lookingFor: ['Dating', 'Casual', 'Friends'],
      prefs: { minAge: 22, maxAge: 32, maxDistanceKm: 18, lookingFor: ['Dating', 'Friends', 'Casual'], bodyTypes: [] },
      musicTracks: [
        'Bicep - Glue (Live at Printworks)',
        'Fred again.. - Marea (we’ve lost dancing)',
        'FKA twigs - Cellophane',
        'Ryuichi Sakamoto - Merry Christmas Mr. Lawrence',
      ],
      vibeTags: ['Nightlife / Neon', 'Film Grain', 'Creative Studio'],
      desiredVibeTags: ['Nightlife / Neon', 'Film Grain'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: new Date(nowMs + 80 * min).toISOString(),
      avatarTone: 'tone-kpop',
      initials: 'SR',
      lastActiveAt: new Date(nowMs - 20 * min).toISOString(),
    },
    {
      id: 'p-daniel',
      displayName: 'Daniel',
      age: 31,
      city: 'Bondi',
      coords: { lat: -33.8915, lng: 151.2767 }, // ~6.7 km
      bodyType: 'muscular',
      bio: 'Ocean swimmer & specialty coffee roaster. Zero small talk, let’s grab sunrise espresso.',
      lookingFor: ['Long-term', 'Dating'],
      prefs: { minAge: 25, maxAge: 36, maxDistanceKm: 20, lookingFor: ['Long-term', 'Dating'], bodyTypes: [] },
      musicTracks: [
        'Bon Iver - Holocene (Live)',
        'Phoebe Bridgers - Kyoto',
        'Parcels - Overnight',
      ],
      vibeTags: ['Warm Golden Hour', 'Outdoors / Trail'],
      desiredVibeTags: ['Warm Golden Hour', 'Outdoors / Trail'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: null,
      avatarTone: 'tone-de',
      initials: 'DN',
      lastActiveAt: new Date(nowMs - 5 * hour).toISOString(),
    },
    {
      id: 'p-chloe',
      displayName: 'Chloe',
      age: 28,
      city: 'Glebe',
      coords: { lat: -33.8794, lng: 151.1869 }, // ~2.4 km
      bodyType: 'curvy',
      bio: 'Indie bookstore regular, vinyl swap organizer, and overly competitive trivia partner.',
      lookingFor: ['Dating', 'Friends'],
      prefs: { minAge: 24, maxAge: 34, maxDistanceKm: 15, lookingFor: ['Dating', 'Friends'], bodyTypes: [] },
      musicTracks: [
        'Radiohead - Weird Fishes (Live From the Basement)',
        'Men I Trust - Show Me How',
        'Tame Impala - Let It Happen (Soulwax Remix)',
      ],
      vibeTags: ['Cozy Café', 'Film Grain'],
      desiredVibeTags: ['Cozy Café', 'Film Grain'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: null,
      avatarTone: 'tone-chill',
      initials: 'CH',
      lastActiveAt: new Date(nowMs - 1 * hour).toISOString(),
    },
    // Asymmetric preference example: THEY only want ages 34-46, so THEY exclude viewer (27) -> mutually hidden!
    {
      id: 'p-marcus',
      displayName: 'Marcus',
      age: 33,
      city: 'Paddington',
      coords: { lat: -33.8847, lng: 151.2266 },
      bodyType: 'athletic',
      bio: 'Senior chef looking strictly for partners 34+.',
      lookingFor: ['Long-term'],
      prefs: { minAge: 34, maxAge: 46, maxDistanceKm: 20, lookingFor: ['Long-term'], bodyTypes: [] },
      musicTracks: ['Miles Davis - So What (Remastered)'],
      vibeTags: ['Warm Golden Hour'],
      desiredVibeTags: ['Warm Golden Hour'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: new Date(nowMs + 40 * min).toISOString(),
      avatarTone: 'tone-file',
      initials: 'MC',
      lastActiveAt: new Date(nowMs - 15 * min).toISOString(),
    },
    // Distance exclusion example: 75 km away -> outside mutual max distance!
    {
      id: 'p-kai',
      displayName: 'Kai',
      age: 26,
      city: 'Wollongong',
      coords: { lat: -34.4278, lng: 150.8931 }, // ~69 km
      bodyType: 'slim',
      bio: 'Coastal surfer & indie producer.',
      lookingFor: ['Dating'],
      prefs: { minAge: 22, maxAge: 32, maxDistanceKm: 30, lookingFor: ['Dating'], bodyTypes: [] },
      musicTracks: ['Fred again.. - Clara (the night is dark)'],
      vibeTags: ['Outdoors / Trail'],
      desiredVibeTags: ['Outdoors / Trail'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: null,
      avatarTone: 'tone-de',
      initials: 'KA',
      lastActiveAt: new Date(nowMs - 30 * min).toISOString(),
    },
    // Intent mismatch example: Casual only, while if viewer only wants Long-term they won't overlap
    {
      id: 'p-zoe',
      displayName: 'Zoe',
      age: 25,
      city: 'Potts Point',
      coords: { lat: -33.8705, lng: 151.2255 },
      bodyType: 'slim',
      bio: 'In town for a design residency — strictly looking for casual right-now hangs.',
      lookingFor: ['Casual'],
      prefs: { minAge: 22, maxAge: 32, maxDistanceKm: 12, lookingFor: ['Casual'], bodyTypes: [] },
      musicTracks: ['Peggy Gou - (It Goes Like) Nanana'],
      vibeTags: ['Nightlife / Neon'],
      desiredVibeTags: ['Nightlife / Neon'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: new Date(nowMs + 50 * min).toISOString(),
      avatarTone: 'tone-am',
      initials: 'ZO',
      lastActiveAt: new Date(nowMs - 8 * min).toISOString(),
    },
    {
      id: 'p-elena',
      displayName: 'Elena',
      age: 28,
      city: 'Redfern',
      coords: { lat: -33.8931, lng: 151.2044 },
      bodyType: 'average',
      bio: 'Independent photographer. Always looking for quiet galleries and late-night print talks.',
      lookingFor: ['Dating', 'Friends'],
      prefs: { minAge: 24, maxAge: 38, maxDistanceKm: 25, lookingFor: ['Dating', 'Friends'], bodyTypes: [] },
      musicTracks: ['FKA twigs - Two Weeks', 'Kelela - Washed Away'],
      vibeTags: ['Nightlife / Neon', 'Minimalist Studio'],
      desiredVibeTags: ['Nightlife / Neon', 'Film Grain'],
      vibeMatchingEnabled: true,
      optInTags: [],
      quietMode: false,
      availableUntil: new Date(nowMs + 90 * min).toISOString(),
      avatarTone: 'tone-kpop',
      initials: 'EL',
      lastActiveAt: new Date(nowMs - 10 * min).toISOString(),
    },
    // Sober-only consent-gated pool example
    {
      id: 'p-noah',
      displayName: 'Noah',
      age: 30,
      city: 'Marrickville',
      coords: { lat: -33.9111, lng: 151.1549 },
      bodyType: 'athletic',
      bio: 'Tea house regular, marathon runner, and strictly sober-lifestyle dating.',
      lookingFor: ['Long-term', 'Dating'],
      prefs: { minAge: 24, maxAge: 36, maxDistanceKm: 20, lookingFor: ['Long-term', 'Dating'], bodyTypes: [] },
      musicTracks: ['Nujabes - Feather (feat. Cise Starr)', 'Khruangbin - August 10'],
      vibeTags: ['Cozy Café', 'Outdoors / Trail'],
      desiredVibeTags: ['Cozy Café', 'Outdoors / Trail'],
      vibeMatchingEnabled: true,
      optInTags: ['sober-only'],
      quietMode: false,
      availableUntil: null,
      avatarTone: 'tone-chill',
      initials: 'NH',
      lastActiveAt: new Date(nowMs - 40 * min).toISOString(),
    },
  ];

  return {
    profiles,
    blocks: [], // { id, blockerId, blockedId, reason, createdAt }
    likes: [
      // Pre-seeded free likes from mutually eligible people!
      { id: 'like-1', fromUserId: 'p-mina', toUserId: 'me', createdAt: new Date(nowMs - 45 * min).toISOString() },
      { id: 'like-2', fromUserId: 'p-leo', toUserId: 'me', createdAt: new Date(nowMs - 95 * min).toISOString() },
    ],
    messageRequests: [
      {
        id: 'req-1',
        fromUserId: 'p-mina',
        toUserId: 'me',
        openerMessage: 'Saw we both have Frank Ocean live cuts and film grain vibes — do you have a favorite listening bar around Surry Hills?',
        status: 'pending',
        createdAt: new Date(nowMs - 30 * min).toISOString(),
        updatedAt: new Date(nowMs - 30 * min).toISOString(),
      },
    ],
    messages: [],
    reports: [],
  };
}

function scrubProfileTags(state) {
  if (!state || !Array.isArray(state.profiles)) return state;
  let changed = false;
  for (const profile of state.profiles) {
    const cleaned = sanitizeOptInTags(profile.optInTags);
    if (JSON.stringify(cleaned) !== JSON.stringify(profile.optInTags || [])) {
      profile.optInTags = cleaned;
      changed = true;
    }
    if ('adultConsentConfirmed' in profile) {
      delete profile.adultConsentConfirmed;
      changed = true;
    }
  }
  if (changed) storage.writeJsonFile(STATE_FILE, state);
  return state;
}

function loadState() {
  const existing = storage.readJsonFile(STATE_FILE, null);
  if (existing && Array.isArray(existing.profiles) && existing.profiles.length > 0) {
    return scrubProfileTags(existing);
  }
  const fresh = createInitialState();
  storage.writeJsonFile(STATE_FILE, fresh);
  return fresh;
}

function saveState(state) {
  storage.writeJsonFile(STATE_FILE, state);
  return state;
}

function resetState() {
  const fresh = createInitialState();
  storage.writeJsonFile(STATE_FILE, fresh);
  return fresh;
}

function newId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

module.exports = { createInitialState, loadState, saveState, resetState, newId };
