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
