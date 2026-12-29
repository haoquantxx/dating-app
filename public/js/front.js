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
      btn.textContent = theme === 'dark' ? 'Light' : 'Dark';
    });
  }
  applyTheme(initial);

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
})();
