(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const params = new URLSearchParams(location.search);
  // nur interne Ziele erlauben (kein Weiterleiten auf fremde Seiten)
  const raw = params.get('next') || '/admin/';
  let next = raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/login') ? raw : '/admin/';
  if (next.startsWith('/admin') && /^#\/[\w/%-]*$/.test(location.hash)) next += location.hash; // z. B. #/widgets

  const showError = (form, msg) => {
    const el = $('.error', form);
    el.textContent = msg; el.hidden = !msg;
    if (msg) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); }
  };

  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Fehler ${r.status}`);
    return d;
  }

  document.querySelectorAll('.eye').forEach((b) => b.addEventListener('click', () => {
    const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; i.focus();
  }));

  // Passwortstärke (grob)
  const meter = $('.meter > div');
  $('#setup [name=password]').addEventListener('input', (e) => {
    const v = e.target.value;
    let score = 0;
    if (v.length >= 10) score++; if (v.length >= 14) score++;
    if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++; if (/\d/.test(v)) score++; if (/[^\w]/.test(v)) score++;
    meter.style.width = `${Math.min(100, score * 20)}%`;
    meter.style.background = score < 2 ? '#f2626b' : score < 4 ? '#f5b74d' : '#3ccf8e';
  });

  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const btn = $('button[type=submit]', f);
    btn.disabled = true; showError(f, '');
    try {
      await post('/api/auth/login', { username: f.username.value, password: f.password.value, remember: f.remember.checked });
      location.replace(next);
    } catch (err) {
      showError(f, err.message);
      f.password.value = ''; f.password.focus();
      btn.disabled = false;
    }
  });

  $('#setup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const btn = $('button[type=submit]', f);
    if (f.password.value !== f.password2.value) return showError(f, 'Die Passwörter stimmen nicht überein.');
    btn.disabled = true; showError(f, '');
    try {
      await post('/api/auth/setup', { code: f.code.value, username: f.username.value, password: f.password.value });
      location.replace('/admin/');
    } catch (err) { showError(f, err.message); btn.disabled = false; }
  });

  (async () => {
    try {
      const s = await fetch('/api/auth/state', { cache: 'no-store' }).then((r) => r.json());
      if (s.role === 'admin') return location.replace(next);
      if (s.setupRequired) { $('#setup').hidden = false; $('#setup [name=code]').focus(); }
      else { $('#login').hidden = false; $('#login [name=username]').focus(); }
      if (next === '/' || next.startsWith('/?')) $('#foot').textContent = 'Diese Anzeige ist geschützt. Bilderrahmen-Geräte lassen sich auch über den Geräte-Link aus der Verwaltung freischalten.';
      if (location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(location.hostname) && !/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(location.hostname)) {
        $('#foot').textContent = '⚠ Unverschlüsselte Verbindung – bitte über https:// aufrufen.';
      }
    } catch {
      $('#login').hidden = false;
    }
  })();
})();
