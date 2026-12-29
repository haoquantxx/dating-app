'use strict';

/**
 * Thin HTTP routes for the dating app (src/api/routes.js).
 * Architecture Rule #2: Never touches src/db/ directly — delegates exclusively to src/services/*.
 */

const profileService = require('../services/profile');
const messaging = require('../services/messaging');
const billing = require('../services/billing');
const support = require('../services/support');
const jobs = require('../services/jobs');
const { readBody, readJson, sendJson } = require('../lib/http');

async function handle(req, res, url) {
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/health') {
    return sendJson(res, 200, {
      ok: true,
      app: 'dating-app',
      supabaseConfigured: billing.isSupabaseConfigured(),
      billingConfigured: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID),
      aiConfigured: support.isAiConfigured(),
    });
  }

  // Workspace state: viewer profile, compatibility-sorted grid, and reciprocal visibility audit
  if (route === 'GET /api/grid') {
    const workspace = profileService.getWorkspaceState({ viewerId: 'me' });
    const inbox = messaging.listInbox({ viewerId: 'me' });
    return sendJson(res, 200, { ok: true, ...workspace, inbox });
  }

  if (route === 'POST /api/profile') {
    const body = await readJson(req, 512_000);
    const workspace = profileService.updateProfileAndPrefs({ viewerId: 'me', patch: body });
    const inbox = messaging.listInbox({ viewerId: 'me' });
    return sendJson(res, 200, { ok: true, ...workspace, inbox });
  }

  if (route === 'POST /api/availability') {
    const body = await readJson(req);
    const result = profileService.setAvailableNow({
      viewerId: 'me',
      enabled: Boolean(body.enabled),
      durationMinutes: Number(body.durationMinutes || 60),
    });
    const inbox = messaging.listInbox({ viewerId: 'me' });
    return sendJson(res, 200, { ok: true, ...result, inbox });
  }

  if (route === 'POST /api/vibe/analyze') {
    const body = await readJson(req, 8 * 1024 * 1024);
    const result = await profileService.analyzeAndSavePhotoVibe({
      viewerId: 'me',
      filename: body.filename,
      base64Data: body.base64Data,
      mimeType: body.mimeType,
      caption: body.caption,
    });
    const inbox = messaging.listInbox({ viewerId: 'me' });
    return sendJson(res, 200, { ok: true, ...result, inbox });
  }

  if (route === 'POST /api/demo/reset') {
    const workspace = profileService.resetDemoWorkspace();
    const inbox = messaging.listInbox({ viewerId: 'me' });
    return sendJson(res, 200, { ok: true, ...workspace, inbox });
  }

  // Free Likes & Gated Messaging (server-enforced reciprocal visibility!)
  if (route === 'GET /api/inbox') {
    return sendJson(res, 200, { ok: true, ...messaging.listInbox({ viewerId: 'me' }) });
  }

  if (route === 'POST /api/likes') {
    const body = await readJson(req);
    const result = messaging.sendLike({ viewerId: 'me', targetId: body.targetId });
    return sendJson(res, 200, result);
  }

  if (route === 'POST /api/requests') {
    const body = await readJson(req);
    const result = messaging.sendMessageRequest({
      viewerId: 'me',
      targetId: body.targetId,
      openerMessage: body.openerMessage,
    });
    return sendJson(res, 201, result);
  }

  if (route === 'POST /api/requests/respond') {
    const body = await readJson(req);
    const result = messaging.respondToRequest({
      viewerId: 'me',
      requestId: body.requestId,
      action: body.action,
    });
    return sendJson(res, 200, result);
  }

  if (route === 'POST /api/messages') {
    const body = await readJson(req);
    const result = messaging.sendMessage({
      viewerId: 'me',
      requestId: body.requestId,
      body: body.body,
    });
    return sendJson(res, 201, result);
  }

  if (route === 'POST /api/blocks') {
    const body = await readJson(req);
    const result = await messaging.blockOrReportUser({
      viewerId: 'me',
      targetId: body.targetId,
      reason: body.reason,
      report: Boolean(body.report),
    });
    return sendJson(res, 200, result);
  }

  // Background Jobs
  if (route === 'GET /api/jobs') {
    return sendJson(res, 200, { ok: true, jobs: await jobs.listJobs(null) });
  }

  if (route === 'POST /api/jobs') {
    const body = await readJson(req, 1_000_000);
    const queued = await jobs.enqueueJob(null, { jobType: body.jobType || 'vibe_analysis', payload: body.payload || body });
    return sendJson(res, 202, { ok: true, job: queued });
  }

  // Portfolio Standard: Bugs, Support Chat, Stripe Billing
  if (route === 'POST /api/bugs') {
    const report = await support.submitBug(null, await readJson(req));
    return sendJson(res, 201, { ok: true, report });
  }

  if (route === 'POST /api/chat') {
    const body = await readJson(req);
    const reply = await support.askSupport({ message: body.message, provider: body.provider });
    return sendJson(res, 200, { ok: true, ...reply });
  }

  if (route === 'GET /api/billing/status') {
    if (String(process.env.BILLING_ENABLED || '0') !== '1') {
      return sendJson(res, 404, { error: 'Billing is not enabled.' });
    }
    return sendJson(res, 200, await billing.getBillingStatus(null));
  }

  if (route === 'POST /api/billing/checkout') {
    if (String(process.env.BILLING_ENABLED || '0') !== '1') {
      return sendJson(res, 404, { error: 'Billing is not enabled.' });
    }
    const body = await readJson(req);
    const origin = process.env.APP_BASE_URL || `http://${req.headers.host || '127.0.0.1:8791'}`;
    const result = await billing.startCheckout(null, { priceId: body.priceId, origin });
    if (!result.configured) return sendJson(res, 503, { error: result.error, configured: false });
    if (result.error) return sendJson(res, 502, { error: result.error });
    return sendJson(res, 200, { ok: true, id: result.id, url: result.url });
  }

  if (route === 'POST /api/billing/webhook') {
    if (String(process.env.BILLING_ENABLED || '0') !== '1') {
      return sendJson(res, 404, { error: 'Billing is not enabled.' });
    }
    const raw = (await readBody(req, 1_000_000)).toString('utf8');
    return sendJson(res, 200, await billing.handleWebhook(raw, req.headers['stripe-signature']));
  }

  return sendJson(res, 404, { error: 'Route not found.' });
}

module.exports = { handle };
