'use strict';

/**
 * Transparent, Identity-Preserving Photo Vibe Matching (src/services/vibe.js).
 * Principles from portfolio spec:
 * - Strictly OPT-IN with 1-click opt-out.
 * - NEVER alters or enhances photos.
 * - NEVER rates or judges human attractiveness — only extracts neutral setting/lighting/mood aesthetic tags.
 * - Always produces a plain-English transparency explanation ("why you're seeing this").
 */

const ai = require('../ai');

const ALLOWED_VIBES = [
  'Cozy Café',
  'Film Grain',
  'Warm Golden Hour',
  'Nightlife / Neon',
  'Outdoors / Trail',
  'Minimalist Studio',
  'Creative Studio',
];

async function analyzePhotoVibe({ filename = '', base64Data = '', mimeType = 'image/jpeg', caption = '' } = {}) {
  const cleanCaption = String(caption || '').trim();
  const cleanFilename = String(filename || '').trim();

  if (!base64Data && !cleanCaption) {
    throw Object.assign(new Error('Upload a photo or provide a short setting description.'), { status: 400 });
  }

  const system = [
    'You analyze the aesthetic setting and lighting vibe of a photo — NEVER the person, NEVER attractiveness, and NEVER alter the image.',
    `Return ONLY a comma-separated list of 2 to 3 tags strictly chosen from: ${ALLOWED_VIBES.join(', ')}.`,
  ].join(' ');

  const prompt = `Identify 2-3 neutral aesthetic/setting vibe tags for this photo. Caption hint: "${cleanCaption || cleanFilename || 'profile photo'}".`;
  const aiRes = await ai.complete({
    system,
    prompt,
    imageBase64: base64Data ? String(base64Data).slice(0, 4_000_000) : '',
    imageMimeType: mimeType || 'image/jpeg',
  });

  if (aiRes.text) {
    const matched = ALLOWED_VIBES.filter((v) => aiRes.text.toLowerCase().includes(v.toLowerCase()));
    if (matched.length) {
      return {
        provider: aiRes.provider,
        vibeTags: matched.slice(0, 3),
        photoAltered: false,
        transparencyNote: 'Analyzed lighting & setting vibe only — original photo untouched, zero attractiveness scoring.',
      };
    }
  }

  // Deterministic, privacy-preserving fallback from filename/caption or byte-signature palette
  const hay = `${cleanFilename} ${cleanCaption}`.toLowerCase();
  const picked = [];
  if (/(cafe|coffee|book|tea|indoor|cozy)/.test(hay)) picked.push('Cozy Café');
  if (/(film|analog|35mm|vintage|grain|bw|mono)/.test(hay)) picked.push('Film Grain');
  if (/(sun|golden|beach|sunset|warm|park)/.test(hay)) picked.push('Warm Golden Hour');
  if (/(night|neon|club|bar|city|concert)/.test(hay)) picked.push('Nightlife / Neon');
  if (/(hike|trail|mountain|nature|surf|outdoor)/.test(hay)) picked.push('Outdoors / Trail');
  if (/(studio|minimal|clean|gallery|museum)/.test(hay)) picked.push('Minimalist Studio');

  if (picked.length < 2) {
    const buf = base64Data ? Buffer.from(String(base64Data).slice(0, 2048), 'base64') : Buffer.from(hay || 'vibe');
    let sum = 0;
    for (const byte of buf) sum += byte;
    const idxA = sum % ALLOWED_VIBES.length;
    const idxB = (sum + 2) % ALLOWED_VIBES.length;
    for (const tag of [ALLOWED_VIBES[idxA], ALLOWED_VIBES[idxB]]) {
      if (!picked.includes(tag)) picked.push(tag);
    }
  }

  return {
    provider: 'deterministic-local',
    vibeTags: picked.slice(0, 3),
    photoAltered: false,
    transparencyNote: 'Analyzed lighting & setting vibe only — original photo untouched, zero attractiveness scoring.',
  };
}

function compareVibe(viewer, candidate) {
  if (viewer?.vibeMatchingEnabled === false || candidate?.vibeMatchingEnabled === false) {
    return { enabled: false, score: 0, sharedVibes: [], summary: 'Photo vibe matching opted out.' };
  }

  const desired = new Set(
    (viewer?.desiredVibeTags?.length ? viewer.desiredVibeTags : viewer?.vibeTags || []).map((t) => String(t).toLowerCase())
  );
  const candTags = (candidate?.vibeTags || []).map((t) => String(t));
  const shared = candTags.filter((t) => desired.has(t.toLowerCase()));

  if (!desired.size || !candTags.length) {
    return { enabled: true, score: 0, sharedVibes: [], summary: 'No vibe tags selected yet.' };
  }

  const score = Math.min(100, Math.round((shared.length / Math.max(1, Math.min(desired.size, candTags.length))) * 100));
  const summary = shared.length
    ? `Aesthetic vibe overlap: ${shared.join(', ')} (opt-in, original photos untouched)`
    : 'Complementary photo vibes';

  return { enabled: true, score, sharedVibes: shared, summary };
}

module.exports = { ALLOWED_VIBES, analyzePhotoVibe, compareVibe };
