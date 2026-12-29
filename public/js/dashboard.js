(() => {
  let state = null;
  let activeTab = 'grid';
  let activeRequestTarget = null;
  let activeBlockTarget = null;

  const compatGrid = document.getElementById('compat-grid');
  const auditBar = document.getElementById('audit-bar');
  const quietBanner = document.getElementById('quiet-banner');
  const likesList = document.getElementById('likes-list');
  const requestsList = document.getElementById('requests-list');
  const chatsList = document.getElementById('chats-list');

  const countGrid = document.getElementById('count-grid');
  const countLikes = document.getElementById('count-likes');
  const countRequests = document.getElementById('count-requests');
  const countChats = document.getElementById('count-chats');

  const availCard = document.getElementById('avail-card');
  const availStatusText = document.getElementById('avail-status-text');
  const quietToggle = document.getElementById('quiet-mode-toggle');
  const prefsForm = document.getElementById('prefs-form');
  const myAgeInput = document.getElementById('my-age');
  const minAgeInput = document.getElementById('min-age');
  const maxAgeInput = document.getElementById('max-age');
  const maxDistInput = document.getElementById('max-dist');
  const musicTracksInput = document.getElementById('music-tracks');
  const vibeEnabledInput = document.getElementById('vibe-enabled');
  const vibeChips = document.getElementById('vibe-chips');
  const vibeStatus = document.getElementById('vibe-status');

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getCheckedValues(containerSelector) {
    return [...document.querySelectorAll(`${containerSelector} input[type="checkbox"]:checked`)].map((el) => el.value);
  }

  function setCheckedValues(containerSelector, values) {
    const set = new Set(values || []);
    document.querySelectorAll(`${containerSelector} input[type="checkbox"]`).forEach((el) => {
      el.checked = set.has(el.value);
    });
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
    ['grid', 'likes', 'requests', 'chats'].forEach((id) => {
      const el = document.getElementById(`tab-${id}`);
      if (el) el.hidden = id !== tab;
    });
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  function hydrateControls(data) {
    const v = data.viewer;
    myAgeInput.value = v.age;
    minAgeInput.value = v.prefs?.minAge ?? 21;
    maxAgeInput.value = v.prefs?.maxAge ?? 38;
    maxDistInput.value = v.prefs?.maxDistanceKm ?? 25;
    musicTracksInput.value = (v.musicTracks || []).join('\n');
    vibeEnabledInput.checked = v.vibeMatchingEnabled !== false;
    quietToggle.checked = Boolean(v.quietMode);
    quietBanner.hidden = !v.quietMode;

    setCheckedValues('#looking-for-chips', v.prefs?.lookingFor || v.lookingFor || []);
    setCheckedValues('#body-type-chips', v.prefs?.bodyTypes || []);

    // Render Vibe tag chips
    const selectedVibes = new Set(v.desiredVibeTags?.length ? v.desiredVibeTags : v.vibeTags || []);
    vibeChips.innerHTML = (data.availableVibes || [])
      .map(
        (tag) =>
          `<label class="chip-toggle"><input type="checkbox" value="${escapeHtml(tag)}" ${selectedVibes.has(tag) ? 'checked' : ''}> ${escapeHtml(tag)}</label>`
      )
      .join('');

    // Consent-gated pools
    const optSet = new Set(v.optInTags || []);
    document.getElementById('pool-sober').checked = optSet.has('sober-only');
    document.getElementById('pool-poly').checked = optSet.has('poly-open');

    // Available Now status
    const availActive = Boolean(data.viewerStatus?.availableNowActive && data.viewerStatus?.availableNowFilter);
    availCard.classList.toggle('active-pool', availActive);
    availStatusText.textContent = availActive
      ? `${data.viewerStatus.availableSignal} — reciprocally showing only mutually-eligible people also available right now.`
      : 'Off by default — no online dot, no FOMO pressure. Turn on to reciprocally see & join people available right now.';

    document.querySelectorAll('.avail-btn').forEach((btn) => {
      const mins = Number(btn.dataset.avail);
      if (!availActive && mins === 0) btn.classList.add('is-on');
      else btn.classList.remove('is-on');
    });
  }

  function renderGrid(data) {
    const grid = data.grid || [];
    const audit = data.hiddenAudit || {};
    countGrid.textContent = String(grid.length);

    const parts = [];
    if (audit.ageOrDistance) parts.push(`${audit.ageOrDistance} mutual age/distance`);
    if (audit.lookingForOrBody) parts.push(`${audit.lookingForOrBody} intent/body`);
    if (audit.availableNowPool) parts.push(`${audit.availableNowPool} not in Available Now`);
    if (audit.consentGatedPool) parts.push(`${audit.consentGatedPool} consent-gated pools`);
    if (audit.blockedOrQuiet) parts.push(`${audit.blockedOrQuiet} blocked/quiet`);

    auditBar.innerHTML = `
      <div>
        <strong>${grid.length} mutually eligible</strong> sorted by compatibility (not online presence)
      </div>
      <div class="muted">
        <strong>${audit.totalHidden || 0} hidden symmetrically</strong> — they cannot see you either${parts.length ? ` (${escapeHtml(parts.join(' · '))})` : ''}
      </div>
    `;

    compatGrid.innerHTML = '';
    if (!grid.length) {
      compatGrid.innerHTML =
        '<div class="empty-state" style="grid-column:1/-1;">No profiles pass both your filters and theirs right now. Try widening distance/age, turning off Available Now, or resetting the demo.</div>';
      return;
    }

    for (const p of grid) {
      const card = document.createElement('article');
      card.className = 'profile-card';

      const likeBadge = p.isMutualLike
        ? '<span class="like-flag">♥ Mutual Like</span>'
        : p.theyLikedYou
          ? '<span class="like-flag">Liked You (Free)</span>'
          : '<span></span>';

      const availChip = p.availabilitySignal
        ? `<span class="avail-chip">⚡ ${escapeHtml(p.availabilitySignal)}</span>`
        : '';

      const whyItems = (p.whyYouSeeThem || [])
        .map((reason) => `<li>${escapeHtml(reason)}</li>`)
        .join('');

      const intentPills = (p.lookingFor || [])
        .map((tag) => `<span class="mini-pill">${escapeHtml(tag)}</span>`)
        .join('');

      const optInPills = (p.sharedOptInTags || [])
        .map((tag) => `<span class="mini-pill accent">Mutual pool: ${escapeHtml(tag)}</span>`)
        .join('');

      card.innerHTML = `
        <div class="card-cover ${escapeHtml(p.avatarTone || 'tone-chill')}">
          <div class="cover-top">
            ${likeBadge}
            <span class="score-pill">${Number(p.compatibilityScore)}% match</span>
          </div>
          <div class="cover-bottom">
            <span class="avatar-initials">${escapeHtml(p.initials)}</span>
            ${availChip}
          </div>
        </div>
        <div class="card-body">
          <div class="card-title-row">
            <h3>${escapeHtml(p.displayName)}, ${Number(p.age)}</h3>
            <span class="muted">${escapeHtml(p.city)} · ${Number(p.distanceKm)} km</span>
          </div>
          <p class="card-bio">${escapeHtml(p.bio)}</p>
          <div class="pill-row">
            ${intentPills}
            <span class="mini-pill good">🎵 ${Number(p.musicMatch?.score || 0)}% music</span>
            ${p.vibeMatch?.enabled ? `<span class="mini-pill accent">✨ ${Number(p.vibeMatch?.score || 0)}% vibe</span>` : ''}
            ${optInPills}
          </div>
          <div class="why-box">
            <strong>Why you’re seeing ${escapeHtml(p.displayName)}</strong>
            <ul>${whyItems}</ul>
          </div>
          <div class="card-actions"></div>
        </div>
      `;

      const actions = card.querySelector('.card-actions');

      const likeBtn = document.createElement('button');
      likeBtn.type = 'button';
      likeBtn.className = p.youLikedThem ? 'secondary-btn' : 'primary-btn';
      likeBtn.textContent = p.isMutualLike ? 'Mutual Match ♥' : p.youLikedThem ? 'Liked ✓' : 'Like (Free)';
      likeBtn.disabled = Boolean(p.youLikedThem);
      likeBtn.addEventListener('click', () => sendLike(p.id));

      const reqBtn = document.createElement('button');
      reqBtn.type = 'button';
      reqBtn.className = 'secondary-btn';
      reqBtn.textContent = 'Message Request';
      reqBtn.addEventListener('click', () => openRequestDialog(p));

      const blkBtn = document.createElement('button');
      blkBtn.type = 'button';
      blkBtn.className = 'danger-btn';
      blkBtn.textContent = 'Block / Report';
      blkBtn.addEventListener('click', () => openBlockDialog(p));

      actions.append(likeBtn, reqBtn, blkBtn);
      compatGrid.appendChild(card);
    }
  }

  function renderInbox(inbox) {
    const likes = inbox?.likesYou || [];
    const requests = inbox?.requests || [];
    const chats = inbox?.chats || [];

    countLikes.textContent = String(likes.length);
    countRequests.textContent = String(requests.length);
    countChats.textContent = String(chats.length);

    // 1. Free Likes
    likesList.innerHTML = '';
    if (!likes.length) {
      likesList.innerHTML = '<div class="empty-state">No incoming likes right now. When someone who passes your reciprocal filters likes you, they show up here for free.</div>';
    } else {
      for (const item of likes) {
        const card = document.createElement('div');
        card.className = 'inbox-card';
        card.innerHTML = `
          <div class="card-title-row">
            <strong>${escapeHtml(item.displayName)}, ${Number(item.age)} · ${escapeHtml(item.city)} (${Number(item.distanceKm)} km)</strong>
            <span class="mini-pill good">${item.youLikedBack ? 'Mutual Like ♥' : 'Liked You · Free'}</span>
          </div>
          <p class="muted">${escapeHtml(item.bio)}</p>
          <p class="muted"><strong>Music:</strong> ${escapeHtml(item.musicSummary)} · ${escapeHtml(item.whyEligible)}</p>
          <div class="card-actions"></div>
        `;
        const actions = card.querySelector('.card-actions');
        const likeBackBtn = document.createElement('button');
        likeBackBtn.type = 'button';
        likeBackBtn.className = item.youLikedBack ? 'secondary-btn' : 'primary-btn';
        likeBackBtn.textContent = item.youLikedBack ? 'Liked Back ✓' : 'Like Back (Free)';
        likeBackBtn.disabled = Boolean(item.youLikedBack);
        likeBackBtn.addEventListener('click', () => sendLike(item.profileId));

        const reqBtn = document.createElement('button');
        reqBtn.type = 'button';
        reqBtn.className = 'secondary-btn';
        reqBtn.textContent = 'Send Message Request';
        reqBtn.addEventListener('click', () => openRequestDialog({ id: item.profileId, displayName: item.displayName }));

        actions.append(likeBackBtn, reqBtn);
        likesList.appendChild(card);
      }
    }

    // 2. Message Requests
    requestsList.innerHTML = '';
    if (!requests.length) {
      requestsList.innerHTML = '<div class="empty-state">No pending message requests. Your inbox stays calm — nobody outside your filters can ever send a request.</div>';
    } else {
      for (const req of requests) {
        const card = document.createElement('div');
        card.className = 'inbox-card';
        card.innerHTML = `
          <div class="card-title-row">
            <strong>${escapeHtml(req.otherProfile.displayName)}, ${Number(req.otherProfile.age)} · ${escapeHtml(req.otherProfile.city)}</strong>
            <span class="mini-pill accent">${req.direction === 'incoming' ? 'Incoming Request' : 'Sent Request (Pending)'}</span>
          </div>
          <p style="margin:4px 0;">“${escapeHtml(req.openerMessage)}”</p>
          <div class="card-actions"></div>
        `;
        const actions = card.querySelector('.card-actions');
        if (req.direction === 'incoming') {
          const acceptBtn = document.createElement('button');
          acceptBtn.type = 'button';
          acceptBtn.className = 'primary-btn';
          acceptBtn.textContent = 'Accept & Open Chat';
          acceptBtn.addEventListener('click', () => respondRequest(req.id, 'accept'));

          const declineBtn = document.createElement('button');
          declineBtn.type = 'button';
          declineBtn.className = 'secondary-btn';
          declineBtn.textContent = 'Decline & Hide';
          declineBtn.addEventListener('click', () => respondRequest(req.id, 'decline'));

          const blockBtn = document.createElement('button');
          blockBtn.type = 'button';
          blockBtn.className = 'danger-btn';
          blockBtn.textContent = 'Block Permanently';
          blockBtn.addEventListener('click', () => openBlockDialog(req.otherProfile));

          actions.append(acceptBtn, declineBtn, blockBtn);
        } else {
          const note = document.createElement('span');
          note.className = 'muted';
          note.textContent = 'Waiting for them to accept your request.';
          actions.appendChild(note);
        }
        requestsList.appendChild(card);
      }
    }

    // 3. Active Chats
    chatsList.innerHTML = '';
    if (!chats.length) {
      chatsList.innerHTML = '<div class="empty-state">No active chats yet. Accept an incoming Message Request to start talking!</div>';
    } else {
      for (const chat of chats) {
        const card = document.createElement('div');
        card.className = 'inbox-card';
        const bubbles = (chat.messages || [])
          .map(
            (m) =>
              `<p class="chat-bubble ${m.senderId === 'me' ? 'me' : 'them'}">${escapeHtml(m.body)}</p>`
          )
          .join('');

        card.innerHTML = `
          <div class="card-title-row">
            <strong>${escapeHtml(chat.otherProfile.displayName)}, ${Number(chat.otherProfile.age)} · ${escapeHtml(chat.otherProfile.city)}</strong>
            <button type="button" class="danger-btn chat-block-btn">Block Permanently</button>
          </div>
          <div class="chat-messages">${bubbles}</div>
          <form class="chat-send-form">
            <input type="text" maxlength="1000" required placeholder="Write a message to ${escapeHtml(chat.otherProfile.displayName)}…">
            <button type="submit" class="primary-btn">Send</button>
          </form>
        `;

        card.querySelector('.chat-block-btn').addEventListener('click', () => openBlockDialog(chat.otherProfile));
        const sendForm = card.querySelector('.chat-send-form');
        sendForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const input = sendForm.querySelector('input');
          const text = input.value.trim();
          if (!text) return;
          const res = await fetch('/api/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requestId: chat.id, body: text }),
          });
          const data = await res.json();
          if (!res.ok) return alert(data.error || 'Message blocked.');
          input.value = '';
          await refreshAll();
        });
        chatsList.appendChild(card);
      }
    }
  }

  function renderAll(data) {
    state = data;
    hydrateControls(data);
    renderGrid(data);
    renderInbox(data.inbox);
  }

  async function refreshAll() {
    const res = await fetch('/api/grid');
    const data = await res.json();
    if (res.ok) renderAll(data);
  }

  async function savePreferences(extraPatch = {}) {
    const optInTags = [];
    if (document.getElementById('pool-sober').checked) optInTags.push('sober-only');
    if (document.getElementById('pool-poly').checked) optInTags.push('poly-open');

    const lookingFor = getCheckedValues('#looking-for-chips');
    const bodyTypes = getCheckedValues('#body-type-chips');
    const desiredVibeTags = getCheckedValues('#vibe-chips');

    const payload = {
      age: Number(myAgeInput.value || 27),
      lookingFor: lookingFor.length ? lookingFor : ['Dating'],
      prefs: {
        minAge: Number(minAgeInput.value || 21),
        maxAge: Number(maxAgeInput.value || 38),
        maxDistanceKm: Number(maxDistInput.value || 25),
        lookingFor: lookingFor.length ? lookingFor : ['Dating'],
        bodyTypes,
      },
      musicTracks: musicTracksInput.value,
      vibeMatchingEnabled: vibeEnabledInput.checked,
      desiredVibeTags,
      quietMode: quietToggle.checked,
      optInTags,
      ...extraPatch,
    };

    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Could not save preferences.');
      await refreshAll();
      return;
    }
    renderAll(data);
  }

  if (prefsForm) {
    prefsForm.addEventListener('submit', (e) => {
      e.preventDefault();
      void savePreferences();
    });
  }

  if (quietToggle) {
    quietToggle.addEventListener('change', () => void savePreferences({ quietMode: quietToggle.checked }));
  }

  // Time-boxed reciprocal "Available Now" buttons
  document.querySelectorAll('.avail-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mins = Number(btn.dataset.avail);
      const res = await fetch('/api/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: mins > 0, durationMinutes: mins }),
      });
      const data = await res.json();
      if (!res.ok) return alert(data.error || 'Could not toggle Available Now.');
      renderAll(data);
      document.querySelectorAll('.avail-btn').forEach((b) => {
        b.classList.toggle('is-on', Number(b.dataset.avail) === mins);
      });
    });
  });

  // Photo Vibe Dropzone (identity-preserving, never edits photos!)
  const vibeZone = document.getElementById('vibe-dropzone');
  const vibeFileInput = document.getElementById('vibe-photo-file');
  function handleVibeFile(file) {
    if (!file) return;
    vibeStatus.textContent = `Analyzing setting vibe of ${file.name} (original photo untouched)…`;
    const reader = new FileReader();
    reader.onload = async () => {
      const str = String(reader.result || '');
      const base64Data = str.includes(',') ? str.slice(str.indexOf(',') + 1) : str;
      const res = await fetch('/api/vibe/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, mimeType: file.type || 'image/jpeg', base64Data }),
      });
      const data = await res.json();
      if (!res.ok) {
        vibeStatus.textContent = data.error || 'Could not analyze vibe.';
        return;
      }
      vibeStatus.textContent = `✓ Vibes: ${(data.analysis?.vibeTags || []).join(', ')} (${data.analysis?.provider})`;
      renderAll({ ...data.workspace, inbox: data.inbox });
    };
    reader.readAsDataURL(file);
  }
  if (vibeZone && vibeFileInput) {
    ['dragenter', 'dragover'].forEach((evt) => vibeZone.addEventListener(evt, (e) => { e.preventDefault(); vibeZone.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach((evt) => vibeZone.addEventListener(evt, (e) => { e.preventDefault(); vibeZone.classList.remove('dragover'); }));
    vibeZone.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f) handleVibeFile(f); });
    vibeFileInput.addEventListener('change', () => { const f = vibeFileInput.files?.[0]; if (f) handleVibeFile(f); });
  }

  // Likes, Requests, and Block/Report Actions
  async function sendLike(targetId) {
    const res = await fetch('/api/likes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || 'Could not send like.');
    await refreshAll();
  }

  async function respondRequest(requestId, action) {
    const res = await fetch('/api/requests/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, action }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || 'Could not update request.');
    await refreshAll();
    if (action === 'accept') switchTab('chats');
  }

  const requestDialog = document.getElementById('request-dialog');
  const requestForm = document.getElementById('request-form');
  const requestTargetDesc = document.getElementById('request-target-desc');
  const requestMessageInput = document.getElementById('request-message-input');
  const requestStatus = document.getElementById('request-status');
  function openRequestDialog(profile) {
    activeRequestTarget = profile;
    requestTargetDesc.textContent = `Sending a gated opening request to ${profile.displayName}. Both of you already passed each other’s reciprocal filters.`;
    requestMessageInput.value = '';
    requestStatus.textContent = '';
    requestDialog.showModal();
  }
  document.getElementById('request-cancel')?.addEventListener('click', () => requestDialog.close());
  requestForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeRequestTarget) return;
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: activeRequestTarget.id, openerMessage: requestMessageInput.value.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      requestStatus.textContent = data.error || 'Request blocked.';
      return;
    }
    requestDialog.close();
    await refreshAll();
    switchTab('requests');
  });

  const blockDialog = document.getElementById('block-dialog');
  const blockForm = document.getElementById('block-form');
  const blockTargetDesc = document.getElementById('block-target-desc');
  const blockReasonInput = document.getElementById('block-reason-input');
  const blockReportCheck = document.getElementById('block-report-check');
  function openBlockDialog(profile) {
    activeBlockTarget = profile;
    blockTargetDesc.textContent = `Permanently block ${profile.displayName}? They will disappear from your grid and you will become completely invisible to them too.`;
    blockReasonInput.value = '';
    blockReportCheck.checked = false;
    blockDialog.showModal();
  }
  document.getElementById('block-cancel')?.addEventListener('click', () => blockDialog.close());
  blockForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeBlockTarget) return;
    const res = await fetch('/api/blocks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: activeBlockTarget.id,
        reason: blockReasonInput.value.trim() || 'Blocked by user',
        report: blockReportCheck.checked,
      }),
    });
    if (res.ok) {
      blockDialog.close();
      await refreshAll();
    }
  });

  document.getElementById('reset-demo-btn')?.addEventListener('click', async () => {
    const res = await fetch('/api/demo/reset', { method: 'POST' });
    const data = await res.json();
    if (res.ok) renderAll(data);
  });

  // Initial load
  void refreshAll();

  // Standard Portfolio Controls: Billing, Bug Modal, Floating AI Support Chat
  const planPill = document.getElementById('plan-status-pill');
  const upgradeBtn = document.getElementById('upgrade-pro-btn');
  fetch('/api/public-config')
    .then((r) => (r.ok ? r.json() : { billingEnabled: false }))
    .then((cfg) => {
      if (!cfg.billingEnabled) {
        if (planPill) planPill.hidden = true;
        if (upgradeBtn) upgradeBtn.hidden = true;
        return;
      }
      if (planPill) planPill.hidden = false;
      if (upgradeBtn) upgradeBtn.hidden = false;
    })
    .catch(() => {});
  if (planPill) {
    fetch('/api/billing/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        planPill.textContent = data.paid ? `Plan: Pro (${data.status})` : 'Plan: Free';
        if (data.paid && upgradeBtn) upgradeBtn.hidden = true;
      })
      .catch(() => {});
  }
  if (upgradeBtn) {
    upgradeBtn.addEventListener('click', async () => {
      upgradeBtn.disabled = true;
      const res = await fetch('/api/billing/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      upgradeBtn.disabled = false;
      if (res.ok && data.url) window.location.href = data.url;
      else alert(data.error || 'Stripe checkout is not configured yet.');
    });
  }

  const bugBtn = document.getElementById('open-bug-modal');
  const bugDialog = document.getElementById('bug-dialog');
  const bugForm = document.getElementById('bug-form');
  const bugCancel = document.getElementById('bug-cancel');
  const bugStatus = document.getElementById('bug-status');
  if (bugBtn && bugDialog) {
    bugBtn.addEventListener('click', () => { if (bugStatus) bugStatus.textContent = ''; bugDialog.showModal(); });
    if (bugCancel) bugCancel.addEventListener('click', () => bugDialog.close());
    if (bugForm) {
      bugForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await fetch('/api/bugs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: document.getElementById('bug-subject').value.trim(),
            description: document.getElementById('bug-description').value.trim(),
            page: window.location.pathname,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          if (bugStatus) bugStatus.textContent = 'Bug report saved. Thank you!';
          bugForm.reset();
          setTimeout(() => bugDialog.close(), 900);
        } else if (bugStatus) bugStatus.textContent = data.error || 'Failed to save report.';
      });
    }
  }

  const chatToggle = document.getElementById('support-chat-toggle');
  const chatClose = document.getElementById('support-chat-close');
  const chatPanel = document.getElementById('support-chat-panel');
  const chatForm = document.getElementById('support-chat-form');
  const chatInput = document.getElementById('support-chat-input');
  const chatMessages = document.getElementById('support-messages');
  if (chatToggle && chatPanel) {
    const toggle = (open) => { chatPanel.hidden = !open; chatToggle.setAttribute('aria-expanded', String(open)); };
    chatToggle.addEventListener('click', () => toggle(chatPanel.hidden));
    if (chatClose) chatClose.addEventListener('click', () => toggle(false));
    if (chatForm && chatInput && chatMessages) {
      chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = chatInput.value.trim();
        if (!text) return;
        const userP = document.createElement('p'); userP.className = 'support-msg user'; userP.textContent = text;
        chatMessages.appendChild(userP); chatInput.value = '';
        const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
        const data = await res.json().catch(() => ({}));
        const botP = document.createElement('p'); botP.className = 'support-msg bot'; botP.textContent = data.reply || data.error || 'No response.';
        chatMessages.appendChild(botP);
        chatMessages.scrollTop = chatMessages.scrollHeight;
      });
    }
  }
})();
