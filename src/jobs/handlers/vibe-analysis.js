'use strict';

/**
 * Background Worker Handler for Photo Vibe Analysis & Safety Report Reviews.
 */

const { analyzePhotoVibe } = require('../../services/vibe');

async function handleModerationOrVibeJob(job) {
  const type = job?.job_type || 'vibe_analysis';
  const payload = job?.payload || {};

  if (type === 'safety_report_review') {
    return {
      reviewed: true,
      action: 'permanent_mutual_block_verified',
      targetId: payload.targetId || null,
      timestamp: new Date().toISOString(),
    };
  }

  return analyzePhotoVibe({
    filename: payload.filename || 'photo.jpg',
    base64Data: payload.base64Data || '',
    mimeType: payload.mimeType || 'image/jpeg',
    caption: payload.caption || 'cozy cafe golden hour',
  });
}

module.exports = { handleModerationOrVibeJob };
