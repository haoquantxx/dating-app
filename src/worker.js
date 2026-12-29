'use strict';

const storage = require('./storage/local-files');
const { QUEUE_FILE } = require('./services/jobs');
const { handleModerationOrVibeJob } = require('./jobs/handlers/vibe-analysis');

async function runOnce() {
  const list = storage.readJsonFile(QUEUE_FILE, []);
  const queued = list.find((j) => j.status === 'queued');
  if (!queued) return { processed: false };

  queued.status = 'running';
  queued.updated_at = new Date().toISOString();
  storage.writeJsonFile(QUEUE_FILE, list);
  try {
    queued.result = await handleModerationOrVibeJob(queued);
    queued.status = 'completed';
    queued.updated_at = new Date().toISOString();
  } catch (error) {
    queued.error = error.message;
    queued.status = 'failed';
    queued.updated_at = new Date().toISOString();
  }
  storage.writeJsonFile(QUEUE_FILE, list);
  return { processed: true, jobId: queued.id, status: queued.status, result: queued.result, error: queued.error };
}

async function startWorker({ intervalMs = 3000 } = {}) {
  console.log('[dating-app worker] started; polling for vibe & safety jobs...');
  const tick = async () => {
    try {
      const outcome = await runOnce();
      if (outcome.processed) console.log(`[dating-app worker] finished job ${outcome.jobId} (${outcome.status})`);
    } catch (error) {
      console.error('[dating-app worker] error:', error.message);
    }
  };
  await tick();
  return setInterval(tick, intervalMs);
}

if (require.main === module) void startWorker();
module.exports = { runOnce, startWorker };
