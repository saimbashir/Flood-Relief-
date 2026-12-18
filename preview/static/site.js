/* FloodRelief360 — page behaviour for the Riverline theme.
   Scroll story (river gauge, draining headline, 3D step coverflow, tilting workspace deck),
   hero step tabs, mobile menu, motion control, counters and pointer tilt.
   app.js keeps all data and API logic; this file only presents it. */
(() => {
  const $ = s => document.querySelector(s), all = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const body = document.body, root = document.documentElement;
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => body.classList.contains('motion-paused') || reducedQuery.matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------- motion control ---------- */
  const toggles = all('.motion-toggle');
  function paintToggles() {
    const paused = body.classList.contains('motion-paused');
    toggles.forEach(b => { b.setAttribute('aria-label', paused ? 'Resume animations' : 'Pause animations'); b.setAttribute('aria-pressed', String(paused)); b.querySelector('use')?.setAttribute('href', paused ? '#play' : '#pause'); const t = b.querySelector('span'); if (t) t.textContent = paused ? 'Resume motion' : 'Pause motion'; });
  }
  if (reducedQuery.matches) body.classList.add('motion-paused');
  toggles.forEach(b => b.addEventListener('click', () => { body.classList.toggle('motion-paused'); paintToggles(); stopAuto(); onScroll(); }));
  paintToggles();

  /* ---------- mobile menu ---------- */
  const menuToggle = $('#publicMenuToggle'), mobileMenu = $('#publicMobileMenu');
  const closeMenu = () => { menuToggle.setAttribute('aria-expanded', 'false'); mobileMenu.classList.add('hidden'); };
  menuToggle.addEventListener('click', () => { const open = menuToggle.getAttribute('aria-expanded') !== 'true'; menuToggle.setAttribute('aria-expanded', String(open)); mobileMenu.classList.toggle('hidden', !open); });
  mobileMenu.addEventListener('click', e => { if (e.target.closest('a,button')) closeMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  document.addEventListener('click', e => { if (!e.target.closest('.public-header')) closeMenu(); });
  addEventListener('resize', () => { if (innerWidth > 1260) closeMenu(); });

  /* ---------- hero: Receive / Allocate / Deliver ---------- */
  const steps = [
    { title: 'Donated supplies, checked at the dock.', copy: 'Donors offer food, water and shelter. The receiving organization inspects every line before it enters camp stock.' },
    { title: 'Verified needs. Reserved stock.', copy: 'Approved household requests are matched with camp stock. Each allocation reserves its crates inside one protected database transaction.' },
    { title: 'A handover, recorded at the door.', copy: 'The assigned volunteer records who received the supplies. Families follow the delivery and donors can trace it back to their offer.' }
  ];
  const tabs = all('[data-hero-step]'), tabList = $('.hero-step-tabs'), panel = $('#heroStepContent');
  let current = 0, autoTimer = null, userChose = false;
  function selectStep(i, focus = false) {
    current = i;
    tabs.forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1; if (k === i && focus) b.focus(); });
    panel.innerHTML = `<h2>${steps[i].title}</h2><p>${steps[i].copy}</p>`; panel.setAttribute('aria-labelledby', 'hero-tab-' + i);
    if (!still()) panel.animate([{ opacity: 0, transform: 'perspective(600px) rotateX(-25deg) translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.75,.2,1)' });
    window.FloodReliefVisuals?.selectStep(i);
  }
  function stopAuto() { clearTimeout(autoTimer); autoTimer = null; tabList.classList.remove('is-auto'); }
  function scheduleAuto() {
    stopAuto(); if (userChose || still()) return;
    tabList.classList.add('is-auto');
    autoTimer = setTimeout(() => { if (!$('#publicSite').classList.contains('hidden')) selectStep((current + 1) % 3); scheduleAuto(); }, 6500);
  }
  const choose = (i, focus) => { userChose = true; stopAuto(); selectStep(i, focus); };
  tabs.forEach(b => {
    b.addEventListener('click', () => choose(Number(b.dataset.heroStep)));
    b.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; e.preventDefault();
      let n = Number(b.dataset.heroStep); n = e.key === 'Home' ? 0 : e.key === 'End' ? 2 : (n + (e.key === 'ArrowLeft' ? 2 : 1)) % 3; choose(n, true);
    });
  });
  $('.hero-model-panel').addEventListener('pointerdown', () => { userChose = true; stopAuto(); });

  /* ---------- scroll story ---------- */
  const title = $('.hero-title'), hero = $('.landing-hero'), gauge = $('.river-gauge'), story = $('.story-steps'), track = $('.story-track'), cards = all('.approach-card'), deck = $('.portal-grid'), portals = $('#portals');
  let intro = 0; // 0→1 on load: the headline's water drops from fully submerged to the waterline
  function waterline(p) {
    const heroProgress = clamp(scrollY / Math.max(1, hero.offsetHeight * .75));
    const base = 100 - 48 * ease(intro); // % of the headline that is dry
    const dry = base + (100 - base) * heroProgress;
    root.style.setProperty('--wl', dry.toFixed(2) + '%');
    title.style.setProperty('--dry', dry > 99 ? 1 : 0);
  }
  function gaugeReading(p) {
    const V = window.FloodReliefVisuals, drained = V && V.drain ? V.drain() : ease((p - .06) / .62);
    const metres = 8.3 - 7.1 * drained, state = metres > 6 ? 'danger' : metres > 3.5 ? 'warning' : 'normal';
    root.style.setProperty('--level', (metres / 10).toFixed(3));
    gauge.dataset.state = state; gauge.querySelector('.gauge-reading').textContent = metres.toFixed(1) + ' m';
    gauge.querySelector('.gauge-state').textContent = { danger: 'Danger level', warning: 'Warning level', normal: 'Normal level' }[state];
    title.dataset.depth = 'River at ' + metres.toFixed(1) + ' m';
  }
  let coverflowTarget = 0, coverflowPos = null, coverflowFrame = 0, coverflowTime = 0;
  function drawCoverflow(now) {
    coverflowFrame = 0;
    const dt = coverflowTime ? Math.min(.05, (now - coverflowTime) / 1000) : 0;
    coverflowTime = now;
    if (coverflowPos == null) coverflowPos = coverflowTarget;
    coverflowPos += (coverflowTarget - coverflowPos) * (1 - Math.exp(-dt * 11));
    if (Math.abs(coverflowTarget - coverflowPos) < .001) coverflowPos = coverflowTarget;
    const sp = coverflowPos, w = cards[0].offsetWidth + parseFloat(getComputedStyle(track).columnGap || 32), pos = sp * (cards.length - 1);
    story.style.setProperty('--sp', sp.toFixed(3));
    track.style.transform = `translate3d(${(-pos * w).toFixed(1)}px,0,0)`;
    cards.forEach((c, i) => {
      const off = i - pos, a = Math.abs(off);
      c.style.transform = `rotateY(${clamp(-off * 38, -55, 55).toFixed(1)}deg) translateZ(${(-a * 160).toFixed(0)}px) scale(${(1 - Math.min(a, 1.4) * .08).toFixed(3)})`;
      c.style.opacity = (1 - Math.min(a, 1.6) * .38).toFixed(2);
      c.inert = a > .7;
    });
    if (coverflowPos !== coverflowTarget) coverflowFrame = requestAnimationFrame(drawCoverflow);
  }
  function coverflow() {
    const staticMode = still() || innerWidth < 820 || innerHeight < 560;
    story.classList.toggle('is-static', staticMode);
    if (staticMode) { if (coverflowFrame) cancelAnimationFrame(coverflowFrame); coverflowFrame = 0; coverflowPos = null; coverflowTime = 0; track.style.transform = ''; cards.forEach(c => { c.style.transform = ''; c.style.opacity = ''; c.inert = false; }); return; }
    coverflowTarget = clamp((scrollY - story.offsetTop) / Math.max(1, story.offsetHeight - innerHeight));
    if (!coverflowFrame) coverflowFrame = requestAnimationFrame(drawCoverflow);
  }
  function tiltDeck() {
    if (still() || innerWidth < 820) { deck.style.removeProperty('--px'); deck.style.removeProperty('--pz'); deck.style.removeProperty('--ps'); return; }
    const r = portals.getBoundingClientRect(), q = ease(clamp((innerHeight - r.top) / (innerHeight * .85)));
    deck.style.setProperty('--px', ((1 - q) * 50).toFixed(2) + 'deg'); deck.style.setProperty('--pz', ((1 - q) * -14).toFixed(2) + 'deg'); deck.style.setProperty('--ps', (.88 + q * .12).toFixed(3));
  }
  /* ---------- the valley tour: captions, fact cards and stop markers follow the camera ----------
     riverline3d.js flies the camera to eleven stops as the page scrolls. Everything here is timed
     from the same stop windows and the same eased story position, so the words always match the
     picture: one 3D label per stop, then its fact card, both leaving before the next stop. */
  const rescue = $('#rescue'), caps = all('.rescue-captions li'), rescueCount = $('#rescueCount'), bannerEls = all('.fact-banner');
  const storyAt = () => { const V = window.FloodReliefVisuals; return V ? (V.shownP ? V.shownP() : V.storyP ? V.storyP() : 0) : 0; };
  let tour = null, lastCap = -2, lastBanner = -2, lastStop = -2, stopDots = [];
  function tourPlan() {
    if (tour) return tour;
    const V = window.FloodReliefVisuals, list = V && V.tour ? V.tour() : null;
    if (!list || !list.length) return null;
    tour = list;
    // each fact card belongs to one stop; each chapter caption covers a run of stops
    bannerEls.forEach((b, i) => { const w = tour[Math.min(i, tour.length - 1)]; b.dataset.p0 = w.banner[0].toFixed(4); b.dataset.p1 = w.banner[1].toFixed(4); });
    const groups = [0, 3, 7, tour.length];
    caps.forEach((li, i) => { const a = tour[groups[i]] || tour[0], z = tour[groups[i + 1] - 1] || tour[tour.length - 1]; li.dataset.p0 = (i === 0 ? .086 : a.s).toFixed(4); li.dataset.p1 = (i === caps.length - 1 ? z.e + .012 : z.e).toFixed(4); });
    // one marker per stop on the progress line
    const bar = $('.rescue-progress');
    if (bar && !bar.querySelector('.tour-stops')) {
      const box = document.createElement('div'); box.className = 'tour-stops';
      tour.forEach((w, i) => { const d = document.createElement('span'); d.style.left = ((((w.s + w.e) / 2) - .07) / .67 * 100).toFixed(2) + '%'; d.title = w.tag || 'Stop ' + (i + 1); box.appendChild(d); });
      bar.appendChild(box); stopDots = [...box.children];
    }
    return tour;
  }
  // a panel that is switched off plays its exit (lift and fold away), then quietly resets for next time
  function swap(el, on, cls = 'is-on') {
    if (on) { clearTimeout(el._off); el.classList.remove('is-off'); el.classList.add(cls); }
    else if (el.classList.contains(cls)) { el.classList.remove(cls); el.classList.add('is-off'); clearTimeout(el._off); el._off = setTimeout(() => el.classList.remove('is-off'), 1000); }
  }
  function rescueStory() {
    if (!rescue) return;
    tourPlan();
    const V = window.FloodReliefVisuals, sp = storyAt(), r = rescue.getBoundingClientRect();
    body.classList.toggle('in-rescue', r.top < innerHeight * .35 && r.bottom > innerHeight * .65);
    const local = clamp(-r.top / Math.max(1, r.height - innerHeight));
    rescue.style.setProperty('--rp', local.toFixed(4));
    rescue.classList.toggle('past-intro', sp > .085); rescue.classList.toggle('near-end', local > .96);
    let active = -1; caps.forEach((li, i) => { if (sp >= Number(li.dataset.p0) && sp < Number(li.dataset.p1) && sp > .085) active = i; });
    if (active !== lastCap) { caps.forEach((li, i) => { swap(li, i === active, 'is-active'); li.toggleAttribute('aria-current', i === active); }); lastCap = active; }
    if (tour) {
      let stop = -1; tour.forEach((w, i) => { if (sp >= w.s && sp < w.e) stop = i; });
      if (stop !== lastStop) { stopDots.forEach((d, i) => { d.classList.toggle('is-now', i === stop); d.classList.toggle('is-done', i < stop); }); lastStop = stop; }
    }
    const sc = V && V.rescued ? V.rescued() : null;
    if (sc && rescueCount && rescueCount.textContent !== String(sc[0])) { rescueCount.textContent = sc[0]; if (!still()) rescueCount.animate([{ transform: 'scale(1.25)', color: '#FFE27A' }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.75,.2,1)' }); }
  }
  /* ---------- fact cards: one at a time, each with its own stop ---------- */
  function banners() {
    if (!bannerEls.length) return;
    const sp = storyAt(), live = body.classList.contains('in-rescue');
    let on = -1;
    bannerEls.forEach((b, i) => { const a = Number(b.dataset.p0), z = Number(b.dataset.p1); if (live && sp >= a && sp < z) { on = i; b.style.setProperty('--bt', ((sp - a) / (z - a)).toFixed(3)); } });
    if (on !== lastBanner) { bannerEls.forEach((b, i) => { swap(b, i === on); b.setAttribute('aria-hidden', String(i !== on)); }); lastBanner = on; }
  }
  // the camera eases after the scroll, so the timed panels are refreshed with it while it settles
  (function follow() {
    if (!$('#publicSite').classList.contains('hidden') && body.classList.contains('in-rescue')) { rescueStory(); banners(); }
    requestAnimationFrame(follow);
  })();

  let ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false; if ($('#publicSite').classList.contains('hidden')) return;
      const p = clamp(scrollY / Math.max(1, root.scrollHeight - innerHeight));
      waterline(p); gaugeReading(p); rescueStory(); banners(); coverflow(); tiltDeck();
    });
  }
  addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll);
  // the one orchestrated load moment: scene fades in while the headline drains to its waterline
  function playIntro() {
    if (still()) { intro = 1; onScroll(); return; }
    const t0 = performance.now();
    const tick = now => { intro = clamp((now - t0) / 1900); onScroll(); if (intro < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  setTimeout(() => body.classList.add('scene-ready'), 120);

  /* ---------- "how it works" details on each step card ---------- */
  all('.detail-toggle').forEach(b => b.addEventListener('click', () => {
    const open = b.getAttribute('aria-expanded') !== 'true', panel = document.getElementById(b.getAttribute('aria-controls'));
    b.setAttribute('aria-expanded', String(open)); panel.hidden = !open; b.querySelector('span').textContent = open ? '−' : '+';
    b.closest('.approach-card').classList.toggle('is-expanded', open);
  }));

  /* ---------- active section in the header ---------- */
  const sectionObserver = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) all('.public-links a').forEach(a => a.classList.toggle('is-current', a.hash === '#' + e.target.id)); }), { rootMargin: '-35% 0px -55% 0px' });
  all('#how,#numbers,#portals,#campSection').forEach(s => sectionObserver.observe(s));

  /* ---------- reveal + counters + tilt for content that app.js renders later ---------- */
  const reveal = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-visible'); reveal.unobserve(e.target); } }), { threshold: .12 });
  function countUp(el) {
    if (el.dataset.counting) return;
    const finalText = el.textContent.trim(), target = Number(finalText.replace(/,/g, ''));
    if (!Number.isFinite(target) || el.dataset.counted === finalText) return;
    el.dataset.counted = finalText;
    if (still() || target === 0) return;
    const dec = (finalText.split('.')[1] || '').length, t0 = performance.now(); el.dataset.counting = '1';
    const tick = now => { const k = ease((now - t0) / 1300); if (k < 1) { el.textContent = (target * k).toFixed(dec); requestAnimationFrame(tick); } else { el.textContent = finalText; delete el.dataset.counting; } };
    requestAnimationFrame(tick);
  }
  /* the 2022 figures count up gently the first time they come into view */
  const statObs = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; statObs.unobserve(e.target);
    const el = e.target, to = Number(el.dataset.to); if (!to || still()) return;
    const pre = el.dataset.prefix || '', suf = el.dataset.suffix || '', t0 = performance.now();
    const tick = now => { const k = ease((now - t0) / 1800); el.textContent = pre + Math.max(1, Math.round(to * k)) + suf; if (k < 1) requestAnimationFrame(tick); else el.textContent = pre + to + suf; };
    requestAnimationFrame(tick);
  }), { threshold: .6 });
  all('.stat-num[data-to]').forEach(el => statObs.observe(el));
  const metricLinks = ['Register your household', 'View active relief camps', 'Explore relief workspaces', 'Learn how handovers are recorded'];
  function enhance() {
    all('#publicSite .camp-card,#publicSite .section-heading,#publicSite .stat-card,#publicSite .numbers-head,#publicSite .numbers-foot').forEach(el => { if (el.dataset.reveal || still()) return; el.dataset.reveal = '1'; reveal.observe(el); });
    all('#publicSite .stat-card').forEach((c, i) => c.style.setProperty('--i', i));
    all('#publicMetrics>div').forEach((card, i) => {
      if (card.dataset.enhanced) return; card.dataset.enhanced = '1'; card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', metricLinks[i] || 'Learn more');
      const go = () => { if (i === 0) $('[data-signup="Family"]').click(); else $(i === 1 ? '#campSection' : i === 2 ? '#portals' : '#how').scrollIntoView({ behavior: still() ? 'auto' : 'smooth' }); };
      card.addEventListener('click', go); card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    all('#publicMetrics b,#metrics strong').forEach(countUp);
    all('#metrics .metric-card').forEach((c, i) => c.style.setProperty('--i', i));
  }
  let pending = false;
  const mo = new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; enhance(); }); });
  mo.observe($('#publicSite'), { childList: true, subtree: true }); mo.observe($('#workspace'), { childList: true, subtree: true });
  // the workspace is shown/hidden by app.js; re-run the scroll story when the website returns
  new MutationObserver(() => { if (!$('#publicSite').classList.contains('hidden')) { onScroll(); scheduleAuto(); } else stopAuto(); }).observe($('#publicSite'), { attributes: true, attributeFilter: ['class'] });

  /* pointer tilt: cards lean toward the cursor */
  if (fine) {
    let tilted = null;
    document.addEventListener('pointermove', e => {
      if (still()) return;
      const card = e.target.closest('.camp-card,.metric-card');
      if (tilted && tilted !== card) { tilted.style.transform = ''; tilted = null; }
      if (!card || (card.dataset.reveal && !card.classList.contains('is-visible'))) return;
      const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      card.style.transform = `perspective(900px) rotateX(${(-y * 8).toFixed(2)}deg) rotateY(${(x * 10).toFixed(2)}deg) translateZ(8px)`; tilted = card;
    }, { passive: true });
    document.addEventListener('pointerleave', () => { if (tilted) tilted.style.transform = ''; });
  }

  /* Wheel scrolling is left to the browser: its native smooth scrolling runs off the main
     thread, so the page glides even while the 3D valley is drawing behind it. */

  enhance(); selectStep(0); scheduleAuto(); playIntro(); onScroll();
})();
