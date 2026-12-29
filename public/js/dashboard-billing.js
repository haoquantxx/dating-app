(() => {
  const planPill = document.getElementById('plan-status-pill');
  const upgradeBtn = document.getElementById('upgrade-pro-btn');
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
})();
