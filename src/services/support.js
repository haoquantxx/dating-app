'use strict';

const ai = require('../ai');
const storage = require('../storage/local-files');
const { defaultStore: supabase } = require('../db/supabase-store');

const BUGS_FILE = 'bug-reports.json';

async function submitBug(user, { title, description, page = '/dashboard.html' } = {}) {
  const cleanTitle = String(title || '').trim().slice(0, 140);
  const cleanDesc = String(description || '').trim().slice(0, 4000);
  if (!cleanTitle || !cleanDesc) {
    throw Object.assign(new Error('Please enter both a title and description.'), { status: 400 });
  }
  const record = {
    id: `bug-${Date.now()}`,
    userId: user?.id || null,
    title: cleanTitle,
    description: cleanDesc,
    page: String(page || '/dashboard.html').slice(0, 120),
    createdAt: new Date().toISOString(),
  };
  if (supabase.configured()) {
    await supabase.addBugReport(user, { title: cleanTitle, description: cleanDesc, page: record.page }).catch(() => {});
  }
  const list = storage.readJsonFile(BUGS_FILE, []);
  list.unshift(record);
  storage.writeJsonFile(BUGS_FILE, list.slice(0, 200));
  return record;
}

async function askSupport({ message, provider } = {}) {
  const clean = String(message || '').trim().slice(0, 2000);
  if (!clean) throw Object.assign(new Error('Please enter a message.'), { status: 400 });

  const system = [
    'You are the MutualGrid Dating App Support Assistant.',
    'Explain clearly in 2-4 sentences how reciprocal visibility works (if you exclude someone, they cannot see or message you either),',
    'how the default grid sorts by compatibility instead of online-now, how time-boxed Available Now works reciprocally,',
    'why Likes are always shown free, how semantic music-taste matching and opt-in non-altering photo vibe matching work, and how permanent blocking protects safety.',
  ].join(' ');

  const result = await ai.complete({ system, prompt: clean, provider });
  if (result.text) return { reply: result.text, provider: result.provider };

  return {
    provider: 'fallback',
    reply:
      'MutualGrid enforces two-way reciprocal visibility: anyone outside your age, distance, or intent filters cannot see or message you either. The grid sorts by compatibility (including semantic music taste and optional non-altering photo vibes), Likes are always free, and "Available now" is an opt-in, auto-expiring filter rather than mandatory pressure.',
  };
}

function isAiConfigured() {
  return ai.settings().configured;
}

module.exports = { submitBug, askSupport, isAiConfigured };
