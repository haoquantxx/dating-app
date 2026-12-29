(async function () {
  const closed = document.querySelector('[data-auth-closed]');
  const alertBox = document.querySelector('[data-form-alert]');
  const cfg = await fetch('/api/public-config').then((r) => r.json()).catch(() => ({ authConfigured: false }));
  if (!cfg.authConfigured && closed) closed.hidden = false;

  function showError(message) {
    if (!alertBox) return;
    alertBox.hidden = false;
    alertBox.textContent = message;
  }

  function goToWaitlist() {
    window.location.href = '/waitlist/confirmed?product=dating-app';
  }

  const signin = document.getElementById('signin-form');
  if (signin) {
    signin.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const email = document.getElementById('signin-email').value.trim();
      const password = document.getElementById('signin-pw').value;
      const res = await fetch('/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || "Email or password didn't match. Check both and try again, or reset your password.");
      goToWaitlist();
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
      const res = await fetch('/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ageConfirmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || 'Could not create the account.');
      if (data.signedIn) return goToWaitlist();
      window.location.href = '/check-email?flow=signup';
    });
  }

  const forgot = document.getElementById('forgot-form');
  if (forgot) {
    forgot.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const email = document.getElementById('forgot-email').value.trim();
      await fetch('/auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      window.location.href = '/check-email?flow=reset';
    });
  }

  const reset = document.getElementById('reset-form');
  if (reset) {
    reset.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!cfg.authConfigured) return showError("Sign-in isn't open yet.");
      const password = document.getElementById('reset-pw').value;
      const token = new URLSearchParams(window.location.search).get('token') || '';
      const res = await fetch('/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || 'This link has expired.');
      window.location.href = '/signin?product=dating-app&intent=waitlist';
    });
  }
})();
