(async function () {
  const closed = document.querySelector('[data-auth-closed]');
  const alertBox = document.querySelector('[data-form-alert]');
  const cfg = await fetch('/api/public-config').then((r) => r.json()).catch(() => ({ authConfigured: false }));
  if (!cfg.authConfigured && closed) closed.hidden = false;
  const params = new URLSearchParams(window.location.search);
  const waitlistIntent = params.get('intent') === 'waitlist';

  function showError(message) {
    if (!alertBox) return;
    alertBox.hidden = false;
    alertBox.textContent = message;
  }

  function afterSignIn() {
    window.location.href = waitlistIntent
      ? '/waitlist/confirmed?product=dating-app&intent=waitlist'
      : '/account';
  }

  function afterSignUp(signedIn) {
    if (!signedIn) {
      window.location.href = '/check-email?flow=signup';
      return;
    }
    window.location.href = waitlistIntent
      ? '/waitlist/confirmed?product=dating-app&intent=waitlist'
      : '/account';
  }

  async function postJson(url, payload) {
    const headers = await window.datingAppCsrf.headers();
    const body = await window.datingAppCsrf.body(payload);
    return fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  const signin = document.getElementById('signin-form');
  if (signin) {
    signin.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const email = document.getElementById('signin-email').value.trim();
      const password = document.getElementById('signin-pw').value;
      const res = await postJson('/auth/signin', { email, password });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || "Email or password didn't match. Check both and try again, or reset your password.");
      afterSignIn();
    });
  }

  const signup = document.getElementById('signup-form');
  if (signup) {
    signup.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const email = document.getElementById('signup-email').value.trim();
      const password = document.getElementById('signup-pw').value;
      const ageConfirmed = document.getElementById('signup-age').checked;
      if (!ageConfirmed) return showError('Confirm that you are 18 or older.');
      const res = await postJson('/signup', { email, password, ageConfirmed, intent: waitlistIntent ? 'waitlist' : '' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || 'Could not create the account.');
      afterSignUp(Boolean(data.signedIn));
    });
  }

  const forgot = document.getElementById('forgot-form');
  if (forgot) {
    forgot.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const email = document.getElementById('forgot-email').value.trim();
      await postJson('/auth/forgot', { email });
      window.location.href = '/check-email?flow=reset';
    });
  }

  const reset = document.getElementById('reset-form');
  if (reset) {
    reset.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const password = document.getElementById('reset-pw').value;
      const res = await postJson('/auth/reset', { password });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || 'This link has expired.');
      window.location.href = '/signin?product=dating-app&intent=waitlist';
    });
  }
})();
