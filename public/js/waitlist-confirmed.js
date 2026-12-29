(async function () {
  const alertBox = document.querySelector('[data-form-alert]');
  const session = await fetch('/auth/session').then((r) => r.json()).catch(() => ({ user: null }));
  if (!session.user) {
    window.location.href = '/signin?product=dating-app&intent=waitlist';
    return;
  }
  const emailEl = document.querySelector('[data-user-email]');
  if (emailEl) emailEl.textContent = session.user.email;

  const res = await fetch('/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product: 'dating-app' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (alertBox) {
      alertBox.hidden = false;
      alertBox.textContent = data.error || 'Waitlist is not open yet.';
    }
    document.querySelector('[data-wl-new]').hidden = true;
    return;
  }
  const already = data.status === 'already_on_list' || new URLSearchParams(location.search).get('state') === 'already-on-list';
  document.querySelector('[data-wl-new]').hidden = already;
  document.querySelector('[data-wl-already]').hidden = !already;

  document.querySelector('[data-sign-out]')?.addEventListener('click', async () => {
    await fetch('/auth/signout', { method: 'POST' });
    window.location.href = '/';
  });
})();
