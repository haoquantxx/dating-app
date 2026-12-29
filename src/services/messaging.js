'use strict';

/**
 * Free Likes, Gated Message Requests, Active Chats, and Permanent Block/Report (src/services/messaging.js).
 * Guarantees:
 * - Likes are ALWAYS shown free (no paywall to discover mutual interest).
 * - Every message request & chat message enforces canMutuallySee() server-side (403 if outside reciprocal filters).
 * - Permanent block/report removes visibility in BOTH directions and closes all threads.
 */

const datingStore = require('../db/dating-store');
const { canMutuallySee } = require('./visibility');
const { compareMusicTaste } = require('./music-taste');
const jobs = require('./jobs');

function assertMutuallyEligible(state, senderId, targetId, nowMs = Date.now()) {
  const sender = state.profiles.find((p) => p.id === senderId);
  const target = state.profiles.find((p) => p.id === targetId);
  if (!sender || !target) {
    throw Object.assign(new Error('Profile not found.'), { status: 404 });
  }
  const vis = canMutuallySee(sender, target, { blocks: state.blocks, nowMs, requireAvailableNow: false });
  if (!vis.visible) {
    throw Object.assign(
      new Error(`Contact blocked by reciprocal visibility rules (${vis.hiddenBy.join(', ')}). Neither of you can see or message each other.`),
      { status: 403, hiddenBy: vis.hiddenBy }
    );
  }
  return { sender, target, vis };
}

function listLikesYou({ viewerId = 'me', nowMs = Date.now() } = {}) {
  const state = datingStore.loadState();
  const viewer = state.profiles.find((p) => p.id === viewerId);
  if (!viewer) return [];

  const myLikes = new Set(state.likes.filter((l) => l.fromUserId === viewerId).map((l) => l.toUserId));

  return state.likes
    .filter((l) => l.toUserId === viewerId)
    .map((like) => {
      const from = state.profiles.find((p) => p.id === like.fromUserId);
      if (!from) return null;
      // Under reciprocal filtering, only mutually eligible likes appear — never paywalled!
      const vis = canMutuallySee(viewer, from, { blocks: state.blocks, nowMs, requireAvailableNow: false });
      if (!vis.visible) return null;
      const music = compareMusicTaste(viewer.musicTracks, from.musicTracks);
      return {
        likeId: like.id,
        createdAt: like.createdAt,
        profileId: from.id,
        displayName: from.displayName,
        age: from.age,
        city: from.city,
        distanceKm: vis.distanceKm,
        avatarTone: from.avatarTone,
        initials: from.initials,
        bio: from.bio,
        youLikedBack: myLikes.has(from.id),
        musicSummary: music.summary,
        whyEligible: vis.reasons[0],
      };
    })
    .filter(Boolean);
}

function sendLike({ viewerId = 'me', targetId, nowMs = Date.now() } = {}) {
  const state = datingStore.loadState();
  const { target } = assertMutuallyEligible(state, viewerId, targetId, nowMs);

  const existing = state.likes.find((l) => l.fromUserId === viewerId && l.toUserId === targetId);
  if (!existing) {
    state.likes.push({
      id: datingStore.newId('like'),
      fromUserId: viewerId,
      toUserId: targetId,
      createdAt: new Date(nowMs).toISOString(),
    });
    datingStore.saveState(state);
  }
  const mutual = state.likes.some((l) => l.fromUserId === targetId && l.toUserId === viewerId);
  return { ok: true, targetId, targetName: target.displayName, mutual };
}

function listInbox({ viewerId = 'me', nowMs = Date.now() } = {}) {
  const state = datingStore.loadState();
  const viewer = state.profiles.find((p) => p.id === viewerId);
  if (!viewer) return { likesYou: [], requests: [], chats: [], blocked: [] };

  const requests = [];
  const chats = [];

  for (const req of state.messageRequests) {
    if (req.fromUserId !== viewerId && req.toUserId !== viewerId) continue;
    if (req.status === 'declined') continue;
    const otherId = req.fromUserId === viewerId ? req.toUserId : req.fromUserId;
    const other = state.profiles.find((p) => p.id === otherId);
    if (!other) continue;
    const vis = canMutuallySee(viewer, other, { blocks: state.blocks, nowMs, requireAvailableNow: false });
    if (!vis.visible) continue;

    const threadMessages = state.messages
      .filter((m) => m.requestId === req.id)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    const item = {
      id: req.id,
      direction: req.fromUserId === viewerId ? 'outgoing' : 'incoming',
      status: req.status,
      openerMessage: req.openerMessage,
      createdAt: req.createdAt,
      otherProfile: {
        id: other.id,
        displayName: other.displayName,
        age: other.age,
        city: other.city,
        distanceKm: vis.distanceKm,
        avatarTone: other.avatarTone,
        initials: other.initials,
      },
      messages: threadMessages,
    };

    if (req.status === 'pending') requests.push(item);
    else if (req.status === 'accepted') chats.push(item);
  }

  const blocked = state.blocks
    .filter((b) => b.blockerId === viewerId)
    .map((b) => {
      const p = state.profiles.find((x) => x.id === b.blockedId);
      return {
        id: b.id,
        blockedId: b.blockedId,
        displayName: p?.displayName || 'Hidden user',
        reason: b.reason || 'Blocked',
        createdAt: b.createdAt,
      };
    });

  return {
    likesYou: listLikesYou({ viewerId, nowMs }),
    requests,
    chats,
    blocked,
  };
}

function sendMessageRequest({ viewerId = 'me', targetId, openerMessage, nowMs = Date.now() } = {}) {
  const text = String(openerMessage || '').trim();
  if (!text || text.length > 600) {
    throw Object.assign(new Error('Write a short message request (1–600 characters).'), { status: 400 });
  }
  const state = datingStore.loadState();
  const { sender, target } = assertMutuallyEligible(state, viewerId, targetId, nowMs);
  if (sender.quietMode) {
    throw Object.assign(new Error('Turn off Quiet Mode before sending message requests.'), { status: 400 });
  }

  const existing = state.messageRequests.find(
    (r) =>
      r.status !== 'declined' &&
      ((r.fromUserId === viewerId && r.toUserId === targetId) ||
        (r.fromUserId === targetId && r.toUserId === viewerId))
  );
  if (existing) {
    if (existing.status === 'accepted') {
      return sendMessage({ viewerId, requestId: existing.id, body: text, nowMs });
    }
    throw Object.assign(new Error('A message request with this person is already pending.'), { status: 409 });
  }

  const nowIso = new Date(nowMs).toISOString();
  const reqObj = {
    id: datingStore.newId('req'),
    fromUserId: viewerId,
    toUserId: targetId,
    openerMessage: text,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.messageRequests.push(reqObj);
  datingStore.saveState(state);
  return { ok: true, request: reqObj, targetName: target.displayName };
}

function respondToRequest({ viewerId = 'me', requestId, action, nowMs = Date.now() } = {}) {
  if (!['accept', 'decline'].includes(action)) {
    throw Object.assign(new Error('Action must be "accept" or "decline".'), { status: 400 });
  }
  const state = datingStore.loadState();
  const reqObj = state.messageRequests.find((r) => r.id === requestId);
  if (!reqObj) throw Object.assign(new Error('Message request not found.'), { status: 404 });
  if (reqObj.toUserId !== viewerId) {
    throw Object.assign(new Error('Only the recipient can accept or decline this request.'), { status: 403 });
  }

  const nowIso = new Date(nowMs).toISOString();
  if (action === 'accept') {
    assertMutuallyEligible(state, viewerId, reqObj.fromUserId, nowMs);
    reqObj.status = 'accepted';
    reqObj.updatedAt = nowIso;
    // Seed the opener as the first chat message if not already there
    if (!state.messages.some((m) => m.requestId === reqObj.id)) {
      state.messages.push({
        id: datingStore.newId('msg'),
        requestId: reqObj.id,
        senderId: reqObj.fromUserId,
        recipientId: reqObj.toUserId,
        body: reqObj.openerMessage,
        createdAt: reqObj.createdAt,
      });
    }
  } else {
    reqObj.status = 'declined';
    reqObj.updatedAt = nowIso;
  }

  datingStore.saveState(state);
  return { ok: true, request: reqObj };
}

function sendMessage({ viewerId = 'me', requestId, body, nowMs = Date.now() } = {}) {
  const text = String(body || '').trim();
  if (!text || text.length > 1000) {
    throw Object.assign(new Error('Message must be between 1 and 1000 characters.'), { status: 400 });
  }
  const state = datingStore.loadState();
  const reqObj = state.messageRequests.find((r) => r.id === requestId);
  if (!reqObj || reqObj.status !== 'accepted') {
    throw Object.assign(new Error('Chat is locked until the message request is accepted.'), { status: 403 });
  }
  if (reqObj.fromUserId !== viewerId && reqObj.toUserId !== viewerId) {
    throw Object.assign(new Error('Not a participant in this chat.'), { status: 403 });
  }

  const recipientId = reqObj.fromUserId === viewerId ? reqObj.toUserId : reqObj.fromUserId;
  assertMutuallyEligible(state, viewerId, recipientId, nowMs);

  const msg = {
    id: datingStore.newId('msg'),
    requestId,
    senderId: viewerId,
    recipientId,
    body: text,
    createdAt: new Date(nowMs).toISOString(),
  };
  state.messages.push(msg);
  datingStore.saveState(state);
  return { ok: true, message: msg };
}

async function blockOrReportUser({ viewerId = 'me', targetId, reason = 'Blocked by user', report = false, nowMs = Date.now() } = {}) {
  if (!targetId || targetId === viewerId) {
    throw Object.assign(new Error('Invalid target user.'), { status: 400 });
  }
  const state = datingStore.loadState();
  const cleanReason = String(reason || 'Blocked by user').trim().slice(0, 300);
  const nowIso = new Date(nowMs).toISOString();

  if (!state.blocks.some((b) => b.blockerId === viewerId && b.blockedId === targetId)) {
    state.blocks.push({
      id: datingStore.newId('blk'),
      blockerId: viewerId,
      blockedId: targetId,
      reason: cleanReason,
      createdAt: nowIso,
    });
  }

  // Close any open requests between the two permanently
  for (const req of state.messageRequests) {
    if (
      (req.fromUserId === viewerId && req.toUserId === targetId) ||
      (req.fromUserId === targetId && req.toUserId === viewerId)
    ) {
      req.status = 'declined';
      req.updatedAt = nowIso;
    }
  }

  if (report) {
    state.reports.push({
      id: datingStore.newId('rep'),
      reporterId: viewerId,
      targetId,
      reason: cleanReason,
      createdAt: nowIso,
    });
    await jobs.enqueueJob({ id: viewerId }, {
      jobType: 'safety_report_review',
      payload: { reporterId: viewerId, targetId, reason: cleanReason },
    });
  }

  datingStore.saveState(state);
  return {
    ok: true,
    blockedId: targetId,
    reported: Boolean(report),
    note: 'Blocked permanently. You are also completely invisible to this user.',
  };
}

module.exports = {
  listLikesYou,
  sendLike,
  listInbox,
  sendMessageRequest,
  respondToRequest,
  sendMessage,
  blockOrReportUser,
};
