(function () {
  const root = document.documentElement;
  const saved = localStorage.getItem('dating-app-theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const initial = saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light');

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      btn.innerHTML = theme === 'dark'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg><span class="theme-toggle-label">Light</span>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span class="theme-toggle-label">Dark</span>';
    });
  }
  applyTheme(initial);

  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  window.datingAppCsrf = {
    token: csrfToken,
    async headers() {
      let token = csrfToken();
      if (!token) {
        const data = await fetch('/auth/csrf').then((r) => r.json()).catch(() => ({}));
        token = data.csrfToken || '';
      }
      return { 'Content-Type': 'application/json', 'X-CSRF-Token': token };
    },
    async body(payload) {
      const headers = await this.headers();
      return { ...payload, csrf: headers['X-CSRF-Token'] };
    },
  };

  const menuBtn = document.querySelector('[data-menu-toggle]');
  const nav = document.getElementById('site-nav');
  const headerActions = document.querySelector('.header-actions');
  const themeToggle = document.querySelector('[data-theme-toggle]');
  const compactHeader = window.matchMedia('(max-width: 768px)');

  function placeThemeToggle() {
    if (!themeToggle || !nav || !headerActions) return;
    if (compactHeader.matches) {
      if (themeToggle.parentElement !== nav) nav.appendChild(themeToggle);
      return;
    }
    if (themeToggle.parentElement !== headerActions) {
      headerActions.insertBefore(themeToggle, menuBtn ? menuBtn.nextSibling : headerActions.firstChild);
    }
  }
  placeThemeToggle();
  if (compactHeader.addEventListener) compactHeader.addEventListener('change', placeThemeToggle);
  else compactHeader.addListener(placeThemeToggle);

  function setMenu(open) {
    if (!menuBtn || !nav) return;
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    nav.classList.toggle('is-open', open);
    if (open) {
      const first = nav.querySelector('a');
      if (first) first.focus();
    }
  }
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', () => {
      setMenu(menuBtn.getAttribute('aria-expanded') !== 'true');
    });
    nav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setMenu(false));
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
        menuBtn.focus();
      }
    });
  }

  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-theme-toggle]');
    if (!toggle) return;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    localStorage.setItem('dating-app-theme', next);
    applyTheme(next);
  });

  document.addEventListener('click', (event) => {
    const pwToggle = event.target.closest('[data-pw-toggle]');
    if (!pwToggle) return;
    const input = document.getElementById(pwToggle.getAttribute('data-pw-toggle'));
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    pwToggle.setAttribute('aria-pressed', showing ? 'false' : 'true');
    pwToggle.textContent = showing ? 'Show' : 'Hide';
  });

  document.addEventListener('click', async (event) => {
    const signOut = event.target.closest('[data-sign-out]');
    if (!signOut) return;
    event.preventDefault();
    const headers = await window.datingAppCsrf.headers();
    const body = await window.datingAppCsrf.body({});
    await fetch('/auth/signout', { method: 'POST', headers, body: JSON.stringify(body) });
    window.location.href = '/';
  });
})();
