'use strict';

const crypto = require('node:crypto');
const storage = require('../storage/local-files');

const QUEUE_FILE = 'moderation-jobs.json';

async function listJobs(user) {
  const all = storage.readJsonFile(QUEUE_FILE, []);
  return user?.id ? all.filter((j) => j.user_id === user.id) : all;
}

async function enqueueJob(user, { jobType = 'vibe_analysis', payload = {} } = {}) {
  const job = {
    id: crypto.randomUUID(),
    user_id: user?.id || null,
    job_type: jobType,
    status: 'queued',
    payload,
    result: null,
    error: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const all = storage.readJsonFile(QUEUE_FILE, []);
  all.unshift(job);
  storage.writeJsonFile(QUEUE_FILE, all.slice(0, 200));
  return job;
}

module.exports = { QUEUE_FILE, listJobs, enqueueJob };
