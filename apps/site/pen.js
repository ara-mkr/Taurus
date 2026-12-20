// Taurus website — progressive enhancement only. No libraries, no external requests.
// Everything reads with JavaScript off. This adds:
// 1. Dynamic --header-h sync.
// 2. Staggered cross-fade app carousel on connections.html (static under prefers-reduced-motion).
// 3. Collapsed-by-default searchable Connections directory on connections.html.
(() => {
  'use strict';

  const root = document.documentElement;
  const header = document.querySelector('.site-header');
  const syncHeaderHeight = () => {
    if (!header) return;
    const h = Math.round(header.getBoundingClientRect().height);
    if (h > 0) root.style.setProperty('--header-h', `${h}px`);
  };
  syncHeaderHeight();
  window.addEventListener('resize', syncHeaderHeight, { passive: true });
  document.fonts?.ready?.then(syncHeaderHeight);

  // A hairline under the header only once the page has scrolled.
  if (header) {
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ---------- Scroll reveal: sections fade and rise about 12px as they enter ----------
  const reveals = Array.from(document.querySelectorAll('.reveal'));
  const showAll = () => reveals.forEach(el => el.classList.add('is-in'));
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    showAll();
  } else {
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(el => io.observe(el));
    // Anything already above the fold (or jumped to by an anchor) shows at once.
    window.addEventListener('load', () => {
      for (const el of reveals) if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add('is-in');
    });
  }

  // ---------- Click-to-zoom screenshots (without JS the link opens the full image) ----------
  const zoomLinks = document.querySelectorAll('a.zoom');
  if (zoomLinks.length && typeof HTMLDialogElement === 'function') {
    const dialog = document.createElement('dialog');
    dialog.className = 'lightbox';
    dialog.setAttribute('aria-label', 'Enlarged screenshot');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'lightbox-close';
    close.textContent = 'Close';
    const big = document.createElement('img');
    big.alt = '';
    const cap = document.createElement('p');
    cap.className = 'lightbox-caption';
    dialog.append(close, big, cap);
    document.body.append(dialog);
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => { if (e.target === dialog || e.target === big) dialog.close(); });
    let opener = null;
    dialog.addEventListener('close', () => { big.removeAttribute('src'); opener?.focus(); });
    for (const link of zoomLinks) {
      link.addEventListener('click', e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        const img = link.querySelector('img');
        opener = link;
        big.src = link.getAttribute('href');
        big.alt = img ? img.alt : '';
        const fig = link.closest('figure');
        const fc = fig ? fig.querySelector('figcaption') : null;
        cap.textContent = fc ? fc.textContent : '';
        cap.hidden = !fc;
        dialog.showModal();
        close.focus();
      });
    }
  }

  // ---------- Waitlist form (waitlist.html) ----------
  const form = document.getElementById('waitlist-form');
  if (form) {
    // OWNER: set WAITLIST_ENDPOINT to a URL that accepts a JSON POST ({ email, plan, note }) once a backend exists.
    // While it is empty, the form opens a prefilled email to the address in the form's data-email instead.
    const WAITLIST_ENDPOINT = '';
    const WAITLIST_EMAIL = form.dataset.email || 'hello@example.com';

    const email = form.querySelector('#wl-email');
    const plan = form.querySelector('#wl-plan');
    const note = form.querySelector('#wl-note');
    const error = form.querySelector('#wl-email-error');
    const success = document.getElementById('waitlist-success');
    const successText = document.getElementById('waitlist-success-text');
    const submit = form.querySelector('button[type="submit"]');

    // Preselect the plan from ?plan= (the pricing buttons link here with it).
    const wanted = new URLSearchParams(location.search).get('plan');
    if (wanted && plan && Array.from(plan.options).some(o => o.value === wanted)) plan.value = wanted;
    if (wanted === 'enterprise') {
      const h = document.getElementById('waitlist-title');
      if (h) h.textContent = 'Talk to us about Enterprise.';
    }

    const valid = value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
    const showError = msg => {
      error.textContent = msg;
      error.hidden = !msg;
      email.setAttribute('aria-invalid', msg ? 'true' : 'false');
    };
    email.addEventListener('input', () => { if (email.getAttribute('aria-invalid') === 'true' && valid(email.value.trim())) showError(''); });

    const done = text => {
      successText.textContent = text;
      form.hidden = true;
      success.hidden = false;
      success.focus();
    };

    const mailto = (addr, chosen, extra) => {
      const subject = chosen === 'enterprise' ? 'Taurus Enterprise enquiry' : 'Join the Taurus waitlist';
      const body = [`Email: ${addr}`, `Plan: ${chosen || 'Not sure yet'}`, extra ? `\n${extra}` : ''].join('\n');
      return `mailto:${WAITLIST_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    };

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const addr = email.value.trim();
      if (!addr) { showError('Enter your email address.'); email.focus(); return; }
      if (!valid(addr)) { showError('That doesn’t look like an email address. Check it and try again.'); email.focus(); return; }
      showError('');
      const payload = { email: addr, plan: plan ? plan.value : '', note: note ? note.value.trim() : '' };

      if (!WAITLIST_ENDPOINT) {
        window.location.href = mailto(payload.email, payload.plan, payload.note);
        done(`Your email app should have opened a message to ${WAITLIST_EMAIL}. Send it and you’re on the list. If nothing opened, write to ${WAITLIST_EMAIL} from ${addr}.`);
        return;
      }

      submit.disabled = true;
      submit.textContent = 'Sending…';
      try {
        const res = await fetch(WAITLIST_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (!res.ok) throw new Error(String(res.status));
        done(`You’re on the list. We’ll write to ${addr} when your invitation is ready.`);
      } catch {
        submit.disabled = false;
        submit.textContent = 'Join the waitlist';
        showError(`That didn’t go through. Try again, or email ${WAITLIST_EMAIL}.`);
      }
    });
  }

  // ---------- Connections page helpers ----------
  const carouselEl = document.getElementById('app-carousel');
  const grid = document.getElementById('conn-grid');
  if (!carouselEl && !grid) return;

  const connections = Array.isArray(window.TAURUS_CONNECTIONS) ? window.TAURUS_CONNECTIONS : [];
  const marks = window.TAURUS_MARKS || {};

  const counts = {
    direct: connections.filter(r => r[3] === 'Direct').length,
    composio: connections.filter(r => r[3] === 'Composio').length,
    catalog: window.TAURUS_COMPOSIO_COUNT || 0,
  };
  for (const el of document.querySelectorAll('[data-count]')) {
    const val = counts[el.dataset.count];
    if (val) el.textContent = val.toLocaleString('en-US');
  }

  // Drawn marks from apps/web/src/components/brandmarks.tsx (minimal shapes, no copied brand assets).
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const elNS = (tag, attrs) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const drawnShapes = {
    outlook: svg => {
      svg.append(
        elNS('rect', { x: 8.5, y: 5, width: 13.5, height: 14, rx: 2, fill: '#28A8EA' }),
        elNS('path', { d: 'M8.5 7.6 15.25 12.4 22 7.6', fill: 'none', stroke: '#0364B8', 'stroke-width': 1.4, 'stroke-linejoin': 'round' }),
        elNS('rect', { x: 2, y: 6.5, width: 11, height: 11, rx: 2.2, fill: '#0078D4' }),
        elNS('circle', { cx: 7.5, cy: 12, r: 2.8, fill: 'none', stroke: '#FFFFFF', 'stroke-width': 1.8 })
      );
    },
    teams: svg => {
      svg.append(
        elNS('circle', { cx: 18.2, cy: 6.8, r: 2.3, fill: '#5059C9' }),
        elNS('rect', { x: 14.6, y: 10.2, width: 7.4, height: 8.2, rx: 2.5, fill: '#5059C9' }),
        elNS('circle', { cx: 12.8, cy: 5.4, r: 2.9, fill: '#7B83EB' }),
        elNS('rect', { x: 8, y: 9.3, width: 10, height: 10.7, rx: 3, fill: '#7B83EB' }),
        elNS('rect', { x: 2, y: 7, width: 11, height: 11, rx: 2.2, fill: '#4B53BC' }),
        elNS('path', { d: 'M5 10.2h5M7.5 10.2v5.4', stroke: '#FFFFFF', 'stroke-width': 1.8, 'stroke-linecap': 'round' })
      );
    },
    onedrive: svg => {
      svg.append(
        elNS('path', { d: 'M6.6 18.5a4.4 4.4 0 0 1-.7-8.8A6 6 0 0 1 17.2 8.8a4.8 4.8 0 0 1 .8 9.7Z', fill: '#0364B8' }),
        elNS('path', { d: 'M10.2 18.5a3.5 3.5 0 0 1 .4-7A5 5 0 0 1 19.5 12a3.3 3.3 0 0 1 .5 6.5Z', fill: '#28A8EA' })
      );
    },
    todo: svg => {
      svg.append(elNS('path', { d: 'M3.8 12.6 9 17.8 20.2 6.6', fill: 'none', stroke: '#2564CF', 'stroke-width': 3.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    },
    slack: svg => {
      svg.append(
        elNS('rect', { x: 8.6, y: 2, width: 3.4, height: 9.2, rx: 1.7, fill: '#36C5F0' }),
        elNS('rect', { x: 12.8, y: 8.6, width: 9.2, height: 3.4, rx: 1.7, fill: '#2EB67D' }),
        elNS('rect', { x: 12, y: 12.8, width: 3.4, height: 9.2, rx: 1.7, fill: '#ECB22E' }),
        elNS('rect', { x: 2, y: 12, width: 9.2, height: 3.4, rx: 1.7, fill: '#E01E5A' })
      );
    },
    weather: svg => {
      svg.append(
        elNS('circle', { cx: 9, cy: 9, r: 4.4, fill: '#FF9F1C' }),
        elNS('path', { d: 'M8 19.5a3.6 3.6 0 0 1 .3-7.2A5 5 0 0 1 17.6 11a4.3 4.3 0 0 1 .6 8.5Z', fill: '#8EC3FF', stroke: '#FFFFFF', 'stroke-width': 1 })
      );
    },
  };

  const makeMark = name => {
    const box = document.createElement('span');
    box.className = 'conn-mark';
    box.setAttribute('aria-hidden', 'true');
    const m = marks[name];
    if (m && m.d && drawnShapes[m.d]) {
      box.classList.add('is-svg');
      const svg = elNS('svg', { viewBox: '0 0 24 24', focusable: 'false' });
      drawnShapes[m.d](svg);
      box.append(svg);
    } else if (m && m.p) {
      box.classList.add('is-svg');
      const svg = elNS('svg', { viewBox: '0 0 24 24', focusable: 'false' });
      svg.append(elNS('path', { d: m.p, fill: `#${(m.h || '55555E').replace('#', '')}` }));
      box.append(svg);
    } else if (m && m.l) {
      box.style.background = `#${m.h || '1B1B1F'}`;
      box.textContent = m.l;
    } else {
      const letter = (name.replace(/[^A-Za-z0-9]/g, '')[0] || '?').toUpperCase();
      box.style.background = '#55555E';
      box.textContent = letter;
    }
    return box;
  };

  // ---------- 12-slot cross-fade carousel ----------
  if (carouselEl) {
    const slots = Array.from(carouselEl.querySelectorAll('.carousel-slot'));
    const poolNames = Array.from(new Set(connections.map(r => r[0]))).filter(name => marks[name]);
    const renderSlot = (slot, name) => {
      const label = document.createElement('span');
      label.className = 'carousel-name';
      label.textContent = name;
      slot.replaceChildren(makeMark(name), label);
      slot.dataset.app = name;
    };

    // Hydrate initial slots with crisp SVG marks while preserving the static names for JS-off.
    const shown = new Set();
    slots.forEach((slot, i) => {
      const name = slot.dataset.app || poolNames[i % poolNames.length];
      if (name) {
        renderSlot(slot, name);
        shown.add(name);
      }
    });

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let cursor = 0;
    let intervalId = 0;

    const pickNext = () => {
      for (let tries = 0; tries < poolNames.length; tries++) {
        const candidate = poolNames[cursor % poolNames.length];
        cursor++;
        if (!shown.has(candidate)) return candidate;
      }
      return null;
    };

    const swapSlot = slot => {
      const next = pickNext();
      if (!next) return;
      const old = slot.dataset.app;
      slot.classList.add('is-fading');
      window.setTimeout(() => {
        if (old) shown.delete(old);
        renderSlot(slot, next);
        shown.add(next);
        slot.classList.remove('is-fading');
      }, 600);
    };

    const startCarousel = () => {
      if (intervalId || reduceMotion.matches || slots.length < 4 || poolNames.length <= slots.length) return;
      let groupStart = 0;
      intervalId = window.setInterval(() => {
        if (document.hidden || reduceMotion.matches) return;
        // Swap 3 slots per 2.5s tick, staggered so they never all change together.
        for (let k = 0; k < 3; k++) {
          const slot = slots[(groupStart + k * 4) % slots.length];
          window.setTimeout(() => swapSlot(slot), k * 280);
        }
        groupStart = (groupStart + 1) % slots.length;
      }, 2500);
    };

    const stopCarousel = () => {
      if (intervalId) {
        window.clearInterval(intervalId);
        intervalId = 0;
      }
    };

    startCarousel();
    if (reduceMotion.addEventListener) {
      reduceMotion.addEventListener('change', () => (reduceMotion.matches ? stopCarousel() : startCarousel()));
    }
    document.addEventListener('visibilitychange', () => (document.hidden ? stopCarousel() : startCarousel()));
  }

  // ---------- Collapsed-by-default searchable directory ----------
  if (!grid) return;

  const input = document.getElementById('find');
  const status = document.getElementById('find-status');
  const filterRow = document.getElementById('filter-row');
  const showAllBtn = document.getElementById('show-all');

  let expanded = false;
  let activeGroup = 'All';
  const groups = ['All', ...Array.from(new Set(connections.map(r => r[2])))];

  const makeSlip = (name, reads, cat, how) => {
    const card = document.createElement('article');
    card.className = 'slip conn-slip';
    const top = document.createElement('div');
    top.className = 'conn-top';
    const title = document.createElement('h3');
    title.className = 'conn-name';
    title.textContent = name;
    top.append(makeMark(name), title);
    const desc = document.createElement('p');
    desc.className = 'conn-desc';
    desc.textContent = reads;
    const meta = document.createElement('p');
    meta.className = 'conn-meta';
    meta.textContent = how === 'Composio' ? 'Through Composio' : how === 'Catalog' ? 'In Composio' : `${cat} · Direct`;
    card.append(top, desc, meta);
    return card;
  };

  if (filterRow) {
    groups.forEach(group => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-btn';
      btn.textContent = group;
      btn.setAttribute('aria-pressed', String(group === activeGroup));
      btn.addEventListener('click', () => {
        activeGroup = group;
        for (const b of filterRow.querySelectorAll('.filter-btn')) {
          b.setAttribute('aria-pressed', String(b === btn));
        }
        expanded = true;
        void render();
      });
      filterRow.append(btn);
    });
  }

  let catalog = null;
  const loadCatalog = async () => {
    if (catalog) return catalog;
    try {
      const res = await fetch('composio-catalog.json');
      catalog = await res.json();
    } catch {
      catalog = [];
    }
    if (!Array.isArray(catalog)) catalog = [];
    return catalog;
  };

  async function render() {
    const raw = input ? input.value.trim() : '';
    const q = raw.toLowerCase();
    const shouldShow = expanded || q.length > 0;
    if (filterRow) filterRow.hidden = !shouldShow;
    if (!shouldShow) {
      grid.hidden = true;
      grid.replaceChildren();
      if (showAllBtn) showAllBtn.hidden = false;
      if (status) status.textContent = `${connections.length} connectors ready to search or browse.`;
      return;
    }

    grid.hidden = false;
    if (showAllBtn) showAllBtn.hidden = expanded && !q;

    let list = connections.filter(r => activeGroup === 'All' || r[2] === activeGroup);
    let extra = [];
    if (q) {
      list = list
        .filter(r => `${r[0]} ${r[1]} ${r[2]}`.toLowerCase().includes(q))
        .sort((a, b) => Number(!a[0].toLowerCase().startsWith(q)) - Number(!b[0].toLowerCase().startsWith(q)));
      if (activeGroup === 'All' || activeGroup === 'Composio') {
        const known = new Set(connections.map(r => r[0].toLowerCase()));
        extra = (await loadCatalog())
          .filter(entry => {
            const name = Array.isArray(entry) ? entry[0] : entry;
            return typeof name === 'string' && name.toLowerCase().includes(q) && !known.has(name.toLowerCase());
          })
          .slice(0, 12);
        if (input && input.value.trim().toLowerCase() !== q) return;
      }
    }

    const nodes = [
      ...list.map(r => makeSlip(r[0], r[1], r[2], r[3])),
      ...extra.map(entry => makeSlip(Array.isArray(entry) ? entry[0] : entry, 'Nothing yet. Connect it in Composio and Taurus can use it, with your OK.', 'Composio', 'Catalog')),
    ];
    grid.replaceChildren(...nodes);
    if (status) {
      if (!q) {
        status.textContent = `Showing ${list.length} app${list.length === 1 ? '' : 's'}${activeGroup === 'All' ? '.' : ` in ${activeGroup}.`}`;
      } else if (list.length + extra.length === 0) {
        status.textContent = `Nothing matches “${raw}”, and Composio doesn’t list it either.`;
      } else {
        status.textContent = `Taurus reads ${list.length}${extra.length ? `; ${extra.length} more ${extra.length === 1 ? 'is' : 'are'} in Composio` : ''}.`;
      }
    }
  }

  if (showAllBtn) {
    showAllBtn.addEventListener('click', () => {
      expanded = true;
      showAllBtn.hidden = true;
      void render();
    });
  }

  let timer;
  if (input) {
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void render(); }, 90);
    });
  }
  void render();
})();
