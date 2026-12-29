'use strict';

/**
 * Semantic Music-Taste Matching Engine (src/services/music-taste.js).
 * Cross-project synergy with music-migrate:
 * - Normalizes messy track strings (strips "(Remastered)", "(Live...)", "(Remix)", "(feat. ...)")
 * - Maps artists & genres to listening-vibe clusters so people with genuinely similar taste
 *   match even when they don't list the exact same mainstream top artist.
 */

const MUSIC_CLUSTERS = [
  {
    id: 'late-night-rnb',
    label: 'Late-Night R&B / Alt-Soul',
    keywords: ['frank ocean', 'kelela', 'fka twigs', 'sza', 'solange', 'blood orange', 'sampha', 'kali uchis', 'daniel caesar', 'r&b', 'soul', 'neo-soul'],
  },
  {
    id: 'indie-electronic',
    label: 'Indie Electronic / UK Club',
    keywords: ['fred again', 'four tet', 'bicep', 'jamie xx', 'kaytranada', 'peggy gou', 'disclosure', 'caribou', 'flume', 'bonobo', 'electronic', 'house', 'garage', 'ukg'],
  },
  {
    id: 'city-pop-groove',
    label: 'City Pop / Psychedelic Groove',
    keywords: ['tatsuro yamashita', 'anri', 'lamp', 'khruangbin', 'parcels', 'nujabes', 'ryuichi sakamoto', 'city pop', 'funk', 'jazz hop', 'lofi'],
  },
  {
    id: 'indie-alt',
    label: 'Indie / Alt-Rock / Dream Pop',
    keywords: ['radiohead', 'tame impala', 'men i trust', 'phoebe bridgers', 'bon iver', 'beach house', 'clairo', 'arctic monkeys', 'indie', 'shoegaze', 'dream pop'],
  },
  {
    id: 'hiphop-experimental',
    label: 'Experimental Hip-Hop',
    keywords: ['kendrick', 'tyler', 'mf doom', 'earl sweatshirt', 'j dilla', 'little simz', 'hip-hop', 'hip hop', 'rap'],
  },
  {
    id: 'jazz-classical',
    label: 'Jazz & Acoustic',
    keywords: ['miles davis', 'bill evans', 'kamasi', 'chet baker', 'jazz', 'piano', 'acoustic', 'classical'],
  },
];

function normalizeTrackEntry(raw = '') {
  const cleaned = String(raw || '')
    .replace(/\([^)]*(remaster|live|remix|edit|version|deluxe|mono|stereo|feat\.?|ft\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(remaster|live|remix|edit|version|feat\.?|ft\.?)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+[-–—]\s+/);
  const artist = (parts[0] || cleaned).trim();
  const title = parts.slice(1).join(' - ').trim();
  return {
    raw: String(raw || '').trim(),
    cleaned,
    artist,
    artistKey: artist.toLowerCase(),
    title,
    titleKey: title.toLowerCase(),
  };
}

function buildTasteProfile(tracks = []) {
  const normalized = (Array.isArray(tracks) ? tracks : String(tracks || '').split(/\r?\n|,/))
    .map((t) => normalizeTrackEntry(t))
    .filter((t) => t.cleaned.length >= 2);

  const artists = new Set(normalized.map((t) => t.artistKey).filter(Boolean));
  const clusterHits = new Map();

  for (const item of normalized) {
    const hay = `${item.raw} ${item.cleaned}`.toLowerCase();
    for (const cluster of MUSIC_CLUSTERS) {
      if (cluster.keywords.some((kw) => hay.includes(kw))) {
        if (!clusterHits.has(cluster.id)) {
          clusterHits.set(cluster.id, { id: cluster.id, label: cluster.label, artists: new Set() });
        }
        clusterHits.get(cluster.id).artists.add(item.artist);
      }
    }
  }

  return {
    trackCount: normalized.length,
    normalized,
    artists: [...artists],
    clusters: [...clusterHits.values()].map((c) => ({ id: c.id, label: c.label, artists: [...c.artists] })),
  };
}

function compareMusicTaste(tracksA = [], tracksB = []) {
  const a = buildTasteProfile(tracksA);
  const b = buildTasteProfile(tracksB);

  if (!a.trackCount || !b.trackCount) {
    return { score: 0, sharedArtists: [], sharedClusters: [], summary: 'Add tracks to unlock semantic music-taste matching.' };
  }

  const artistSetB = new Set(b.artists);
  const sharedArtists = a.normalized
    .filter((t) => artistSetB.has(t.artistKey))
    .map((t) => t.artist);
  const uniqueSharedArtists = [...new Set(sharedArtists)];

  const clusterMapB = new Map(b.clusters.map((c) => [c.id, c]));
  const sharedClusters = [];
  for (const ca of a.clusters) {
    const cb = clusterMapB.get(ca.id);
    if (cb) {
      sharedClusters.push({
        id: ca.id,
        label: ca.label,
        examples: [...new Set([...ca.artists, ...cb.artists])].slice(0, 4),
      });
    }
  }

  const unionClusters = new Set([...a.clusters.map((c) => c.id), ...b.clusters.map((c) => c.id)]).size;
  const clusterScore = unionClusters > 0 ? (sharedClusters.length / unionClusters) * 70 : 0;
  const artistBonus = Math.min(30, uniqueSharedArtists.length * 18);
  const score = Math.min(100, Math.round(clusterScore + artistBonus));

  let summary = 'Different listening worlds — could be fun to trade playlists.';
  if (uniqueSharedArtists.length && sharedClusters.length) {
    summary = `Shared artists (${uniqueSharedArtists.slice(0, 2).join(', ')}) + ${sharedClusters[0].label}`;
  } else if (sharedClusters.length) {
    summary = `Similar deep-cut listening: ${sharedClusters.map((c) => c.label).slice(0, 2).join(' & ')}`;
  } else if (uniqueSharedArtists.length) {
    summary = `Both listen to ${uniqueSharedArtists.slice(0, 2).join(', ')}`;
  }

  return {
    score,
    sharedArtists: uniqueSharedArtists,
    sharedClusters,
    summary,
  };
}

module.exports = { normalizeTrackEntry, buildTasteProfile, compareMusicTaste, MUSIC_CLUSTERS };
