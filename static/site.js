{
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Menu
  const nav = $('#menu'), burger = $('.burger'), sub = $('.has-sub'), subBtn = $('.sub-toggle');
  const setSub = on => { sub?.classList.toggle('open', on); subBtn?.setAttribute('aria-expanded', on); };
  const setMenu = on => { nav.classList.toggle('open', on); burger.setAttribute('aria-expanded', on); document.body.style.overflow = on ? 'hidden' : ''; if (!on) setSub(false); };
  burger.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
  subBtn?.addEventListener('click', () => setSub(!sub.classList.contains('open')));
  document.addEventListener('click', e => { if (sub && !sub.contains(e.target)) setSub(false); if (e.target.closest('#menu a')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const back = sub?.classList.contains('open') ? subBtn : nav.classList.contains('open') ? burger : null; setMenu(false); back?.focus(); } });
  matchMedia('(min-width: 961px)').addEventListener('change', () => setMenu(false));

  // Services list: pointing at a name shows its picture
  $$('[data-index]').forEach(list => {
    const pick = e => { const li = e.target.closest('a')?.parentElement; if (li) $$('li', list).forEach(x => x.classList.toggle('on', x === li)); };
    list.addEventListener('mouseover', pick);
    list.addEventListener('focusin', pick);
  });

  // Back to top
  const up = $('.to-top');
  addEventListener('scroll', () => up.classList.toggle('on', scrollY > 700), { passive: true });
  up.addEventListener('click', () => scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }));

  // Contact form
  $$('[data-contact]').forEach(form => form.addEventListener('submit', async e => {
    e.preventDefault();
    const out = $('.status', form), btn = $('button', form);
    const say = (t, bad) => { out.textContent = t; out.classList.toggle('bad', !!bad); };
    if (window.previewOnly || location.hostname.endsWith('.github.io')) return say('This is a preview, so nothing was sent. The form sends once the site is live.');
    btn.disabled = true; say('Sending…');
    try {
      const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
      const j = await res.json();
      if (j.ok) form.reset();
      say(j.message, !j.ok);
    } catch { say('The message was not sent. Check your connection and try again.', true); }
    btn.disabled = false;
  }));
}
