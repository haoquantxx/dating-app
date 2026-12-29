(async function () {
  const alertBox = document.querySelector('[data-form-alert]');
  const session = await fetch('/auth/session').then((r) => r.json()).catch(() => ({ user: null }));
  if (!session.user) {
    window.location.href = '/signin?product=dating-app&intent=waitlist';
    return;
  }
  const emailEl = document.querySelector('[data-user-email]');
  if (emailEl) emailEl.textContent = session.user.email;

  const headers = await window.datingAppCsrf.headers();
  const body = await window.datingAppCsrf.body({ product: 'dating-app' });
  const res = await fetch('/waitlist', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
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
  const already = data.status === 'already_on_list';
  document.querySelector('[data-wl-new]').hidden = already;
  document.querySelector('[data-wl-already]').hidden = !already;

  document.querySelector('[data-sign-out]')?.addEventListener('click', async () => {
    const outHeaders = await window.datingAppCsrf.headers();
    const outBody = await window.datingAppCsrf.body({});
    await fetch('/auth/signout', { method: 'POST', headers: outHeaders, body: JSON.stringify(outBody) });
    window.location.href = '/';
  });
})();
