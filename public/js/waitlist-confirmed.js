(async function () {
  const alertBox = document.querySelector('[data-form-alert]');
  const session = await fetch('/auth/session').then((r) => r.json()).catch(() => ({ user: null }));
  if (!session.user) {
    window.location.href = '/signin?product=dating-app&intent=waitlist';
    return;
  }
  const emailEl = document.querySelector('[data-user-email]');
  if (emailEl) emailEl.textContent = session.user.email;

  function showState(data) {
    const onList = data && data.onList === true;
    const already = onList && data.already === true;
    document.querySelector('[data-wl-join]').hidden = onList;
    document.querySelector('[data-wl-new]').hidden = !onList || already;
    document.querySelector('[data-wl-already]').hidden = !already;
  }

  function showError(message) {
    if (!alertBox) return;
    alertBox.hidden = false;
    alertBox.textContent = message;
  }

  const status = await fetch('/waitlist/status').then((r) => r.json()).catch(() => null);
  if (!status || status.ok !== true) {
    showError((status && status.error) || 'Waitlist is not open yet.');
    return;
  }
  showState(status);

  document.querySelector('[data-wl-join-btn]')?.addEventListener('click', async () => {
    const headers = await window.datingAppCsrf.headers();
    const body = await window.datingAppCsrf.body({ product: 'dating-app' });
    const res = await fetch('/waitlist', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError(data.error || 'Waitlist is not open yet.');
      return;
    }
    showState({ ok: true, onList: true, already: data.already === true });
  });
})();
