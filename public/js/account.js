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
    const headers = await window.datingAppCsrf.headers();
    const body = await window.datingAppCsrf.body({ confirm, password });
    const res = await fetch('/account/delete', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (alertBox) {
        alertBox.hidden = false;
        alertBox.textContent = data.error || 'Account deletion is not available yet.';
      }
      return;
    }
    const outHeaders = await window.datingAppCsrf.headers();
    const outBody = await window.datingAppCsrf.body({});
    await fetch('/auth/signout', { method: 'POST', headers: outHeaders, body: JSON.stringify(outBody) });
    window.location.href = '/';
  });

  document.querySelector('[data-sign-out]')?.addEventListener('click', async () => {
    const headers = await window.datingAppCsrf.headers();
    const body = await window.datingAppCsrf.body({});
    await fetch('/auth/signout', { method: 'POST', headers, body: JSON.stringify(body) });
    window.location.href = '/';
  });
})();
