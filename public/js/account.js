(async function () {
  const alertBox = document.querySelector('[data-form-alert]');
  const session = await fetch('/auth/session').then((r) => r.json()).catch(() => ({ user: null }));
  if (!session.user) {
    window.location.href = '/signin?product=dating-app&intent=waitlist';
    return;
  }
  const emailEl = document.querySelector('[data-user-email]');
  if (emailEl) emailEl.textContent = session.user.email;

  document.getElementById('delete-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const confirm = document.getElementById('delete-confirm').value;
    const password = document.getElementById('delete-password').value;
    const res = await fetch('/account/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (alertBox) {
        alertBox.hidden = false;
        alertBox.textContent = data.error || 'Account deletion is not available yet.';
      }
      return;
    }
    await fetch('/auth/signout', { method: 'POST' });
    window.location.href = '/';
  });

  document.querySelector('[data-sign-out]')?.addEventListener('click', async () => {
    await fetch('/auth/signout', { method: 'POST' });
    window.location.href = '/';
  });
})();
