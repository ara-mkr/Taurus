// Taurus website motion. No libraries, no build step. Everything here is an extra: with JavaScript off, or with Reduce
// Motion on, the page reads top to bottom as the finished version of every scene.
//
// The contract with index.html and site.css (the plan's "Scene contract"):
// - <html> gets "live" (scroll scenes on) or "still" (Reduce Motion).
// - <section class="scene" data-scene="KIND"><div class="pin">…</div></section> gets "--p": 0 when the pin sticks,
//   1 when it lets go. Kinds: hero, words, zoom, list, ring, drift. A drift section has no pin; its progress runs from
//   its top entering the bottom of the window to its bottom leaving the top.
// - [data-at] inside a scene is "on" from --p >= data-at up to data-until; the latest one that is on is also "now".
// - .words: every word becomes <span class="w">, lit in reading order between data-from and data-to.
// - [data-list] [data-item]: one item is "now"; it and the ones before it are "on".
// - ring: "--r" (eased) and "full" on the section. drift: the wall rows move sideways.
// - .bar gets "lined" once the page has scrolled 8 px.
// - Extra hook: a scene within half a window of the screen has "near" (live only), for scoped will-change.
// A scene whose pin isn't sticky, or has no room to scroll, rests in its finished state, the same as under "still".
(() => {
  'use strict';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const span = (p, a, b) => (b > a ? clamp((p - a) / (b - a)) : Number(p >= b));
  const inOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
  const isLive = () => root.classList.contains('live');
  const jump = y => scrollTo({ top: y, behavior: 'instant' });
  const onMedia = (mq, fn) => (mq.addEventListener ? mq.addEventListener('change', fn) : mq.addListener?.(fn));
  // Independent parts (the wall, the search) never take the scenes down with them.
  const part = fn => { try { fn(); } catch (error) { console.error(error); } };

  const bar = $('.bar');
  const view = { w: 0, h: 0, bar: 0, max: 0 };

  // ---------- Words that light up ----------
  // Each word becomes a span. The text and its reading order stay exactly as written.
  function wrapWords(node) {
    const done = $$('.w', node);
    if (done.length) return done;
    const spans = [];
    const walk = el => {
      for (const child of [...el.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) {
          if (!/\S/.test(child.nodeValue)) continue;
          const frag = document.createDocumentFragment();
          for (const piece of child.nodeValue.split(/(\s+)/)) {
            if (!piece) continue;
            if (!/\S/.test(piece)) { frag.append(piece); continue; }
            const w = document.createElement('span');
            w.className = 'w';
            w.textContent = piece;
            spans.push(w);
            frag.append(w);
          }
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && !/^(script|style|template|svg)$/i.test(child.nodeName)) walk(child);
      }
    };
    walk(node);
    return spans;
  }

  // ---------- The wall of app names ----------
  const connections = Array.isArray(window.TAURUS_CONNECTIONS) ? window.TAURUS_CONNECTIONS : [];
  const wallRows = [...new Set($$('.wall .row, .wall [data-row]'))];
  part(() => {
    // The apps from the sample day lead, in ink; the rest follow in grey.
    const sample = ['Gmail', 'Slack', 'Google Calendar', 'Linear', 'WHOOP', 'Stripe', 'Strava', 'Outlook Mail'];
    const direct = connections.filter(r => r[3] === 'Direct').map(r => r[0]);
    const names = [...new Set([...sample.filter(n => direct.includes(n)), ...direct])];
    const viaComposio = connections.filter(r => r[3] === 'Composio').map(r => r[0]);
    const lines = [names.filter((_, i) => i % 2 === 0), [...viaComposio, ...names.filter((_, i) => i % 4 === 1)], names.filter((_, i) => i % 2 === 1)];
    wallRows.forEach((row, i) => {
      if (row.childElementCount) return;
      const list = lines[i % lines.length];
      // Repeat the list so a row is always wider than any screen it drifts across.
      for (let k = 0; k < 3; k++) for (const name of list) {
        const s = document.createElement('span');
        s.textContent = name;
        if (sample.includes(name)) s.className = 'hi';
        row.append(s);
      }
    });
  });

  // ---------- Scenes ----------
  const scenes = $$('[data-scene]').map(el => ({
    el,
    kind: el.dataset.scene,
    pin: $(':scope > .pin', el) || $('.pin', el),
    mode: '', start: 0, len: 1, near: false, settle: false,
    pStr: null, rStr: null, full: null,
    steps: $$('[data-at]', el).map(node => ({ node, at: num(node.dataset.at, 0), until: num(node.dataset.until, Infinity), on: null, now: null })),
    words: $$('.words', el).map(node => ({ node, from: num(node.dataset.from, 0.06), to: num(node.dataset.to, 0.8), spans: wrapWords(node), lit: -1 })),
    lists: $$('[data-list]', el).map(node => ({
      node, from: num(node.dataset.from, 0.05), to: num(node.dataset.to, 0.95), now: -2,
      items: $$('[data-item]', node).filter(item => item.closest('[data-list]') === node),
    })),
    rows: el.dataset.scene === 'drift' ? wallRows.filter(row => el.contains(row)) : [],
    rowW: [], rowX: [], wallW: 0,
  }));
  const sceneOf = node => { const el = node?.closest?.('[data-scene]'); return el ? scenes.find(s => s.el === el) : null; };

  // Reads only: every measurement of the page happens here, never in the scroll path.
  function measure() {
    const y = scrollY;
    view.w = root.clientWidth;
    view.h = innerHeight;
    view.bar = bar ? bar.getBoundingClientRect().height : 0;
    view.max = Math.max(0, root.scrollHeight - view.h);
    const woken = [];
    for (const s of scenes) {
      const r = s.el.getBoundingClientRect();
      const top = r.top + y;
      let mode = 'rest', start = top, len = 1;
      if (s.kind === 'drift') { mode = 'pass'; start = top - view.h; len = Math.max(1, r.height + view.h); }
      else if (s.pin) {
        const css = getComputedStyle(s.pin);
        const room = r.height - s.pin.offsetHeight;
        if (css.position === 'sticky' && room >= 2) { mode = 'pin'; start = top - num(css.top, 0); len = room; }
      }
      if (s.mode === 'rest' && mode !== 'rest') woken.push(s);
      s.mode = mode; s.start = start; s.len = len;
      if (s.rows.length) { s.wallW = s.rows[0].parentElement.clientWidth || view.w; s.rowW = s.rows.map(row => row.scrollWidth); }
      if (s.kind === 'hero') s.rise = heroRise(s);
    }
    // Writes after every read.
    for (const s of scenes) if (s.kind === 'hero') {
      const v = s.rise == null ? '' : `${s.rise}px`;
      if (v !== s.riseStr) { s.riseStr = v; if (v) s.el.style.setProperty('--rise', v); else s.el.style.removeProperty('--rise'); }
    }
    if (isLive()) woken.forEach(wake);
  }

  // How far below its resting place the hero picture starts: just under the words and buttons, whatever their height
  // at this width, so it never covers them before the reader scrolls. Layout boxes only (offsets ignore transforms).
  function heroRise(s) {
    const copy = $('.hero-copy', s.el), shot = $('.hero-shot', s.el);
    if (!s.pin || !copy || !shot || s.mode !== 'pin') return null;
    const pinH = s.pin.clientHeight;
    const rest = pinH / 2 - shot.offsetHeight / 2; // the picture's top when it has settled (top 50%, translate -50%)
    const copyBottom = copy.offsetParent === s.pin ? copy.offsetTop + copy.offsetHeight
      : copy.getBoundingClientRect().bottom - s.pin.getBoundingClientRect().top;
    return Math.round(Math.max(0, copyBottom + Math.min(40, pinH * 0.04) - rest));
  }

  // The finished state: what "still" shows, and where a scene without a working pin rests.
  function finish(s) {
    s.el.style.setProperty('--p', '1');
    s.el.style.setProperty('--r', '1');
    s.el.classList.add('full');
    s.pStr = '1'; s.rStr = '1'; s.full = true;
    for (const t of s.steps) { t.on = true; t.now = false; t.node.classList.add('on'); t.node.classList.remove('now'); }
    for (const w of s.words) { w.lit = w.spans.length; for (const sp of w.spans) sp.classList.add('lit'); }
    for (const l of s.lists) { l.now = -1; for (const item of l.items) { item.classList.add('on'); item.classList.remove('now'); } }
    for (const row of s.rows) row.style.transform = '';
    s.rowX = [];
  }

  // Forget the finished state, so the next update writes every value fresh.
  function wake(s) {
    if (s.kind !== 'ring') { s.el.style.removeProperty('--r'); s.el.classList.remove('full'); }
    s.pStr = s.rStr = s.full = null;
    for (const t of s.steps) t.on = t.now = null;
    for (const w of s.words) w.lit = -1;
    for (const l of s.lists) l.now = -2;
  }

  function apply(s, y, force) {
    if (s.mode === 'rest') { if (s.pStr !== '1') finish(s); return; }
    const str = clamp((y - s.start) / s.len).toFixed(4);
    if (str === s.pStr && !force) return;
    if (str !== s.pStr) { s.pStr = str; s.el.style.setProperty('--p', str); }
    const p = Number(str);

    let latest = -Infinity;
    for (const t of s.steps) { t.next = p >= t.at && p <= t.until; if (t.next && t.at > latest) latest = t.at; }
    for (const t of s.steps) {
      const now = t.next && t.at === latest;
      if (t.next !== t.on) { t.on = t.next; t.node.classList.toggle('on', t.on); }
      if (now !== t.now) { t.now = now; t.node.classList.toggle('now', now); }
    }

    for (const w of s.words) {
      const lit = Math.round(span(p, w.from, w.to) * w.spans.length);
      if (lit === w.lit) continue;
      const [a, b] = w.lit < 0 ? [0, w.spans.length] : [Math.min(lit, w.lit), Math.max(lit, w.lit)];
      for (let i = a; i < b; i++) w.spans[i].classList.toggle('lit', i < lit);
      w.lit = lit;
    }

    for (const l of s.lists) {
      const n = l.items.length;
      if (!n) continue;
      const now = Math.min(n - 1, Math.floor(span(p, l.from, l.to) * n));
      if (now === l.now) continue;
      l.items.forEach((item, i) => { item.classList.toggle('on', i <= now); item.classList.toggle('now', i === now); });
      l.now = now;
    }

    if (s.kind === 'ring') {
      const r = inOut(span(p, 0.08, 0.45));
      const rStr = r.toFixed(4);
      if (rStr !== s.rStr) { s.rStr = rStr; s.el.style.setProperty('--r', rStr); }
      const full = r >= 0.98;
      if (full !== s.full) { s.full = full; s.el.classList.toggle('full', full); }
    } else if (s.kind === 'drift') {
      // Rows start centred and drift in turns left and right, 0.7 of a window over the whole pass.
      s.rows.forEach((row, i) => {
        const x = Math.round((((s.wallW - (s.rowW[i] || 0)) / 2) + (p - 0.5) * (i % 2 ? 1 : -1) * s.wallW * 0.7) * 10) / 10;
        if (x !== s.rowX[i]) { s.rowX[i] = x; row.style.transform = `translate3d(${x}px, 0, 0)`; }
      });
    }
  }

  // One pass over the scenes near the screen. Reads scrollY first, then only writes.
  let raf = 0, stale = false, lined = null;
  function update(all) {
    if (stale) { stale = false; measure(); all = true; }
    const y = scrollY;
    const l = y >= 8;
    if (bar && l !== lined) { lined = l; bar.classList.toggle('lined', l); }
    if (!isLive()) return;
    // "near" comes from the IntersectionObserver; the range check also covers a jump (Home, End, find in page)
    // in the frame before the observer reports it.
    const margin = view.h / 2;
    for (const s of scenes) {
      if (all || s.near || s.settle || (y > s.start - margin && y < s.start + s.len + margin)) { s.settle = false; apply(s, y, all); }
    }
  }
  const tick = () => { raf = 0; update(false); };
  const queue = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(tick); };
  const remeasure = () => { stale = true; queue(); };

  // ---------- Weighted scrolling ----------
  // The wheel moves a target and the page follows it with some mass. Keyboard, scrollbar, find in page and touch
  // scrolling stay native, and so does every wheel under Reduce Motion, with Ctrl or another modifier, or sideways.
  // A notched mouse wheel gets the full weight (11% of the remaining distance per 60 Hz frame, about 140 ms to
  // settle most of the way). A trackpad already arrives smoothed and with momentum from macOS, so it gets a light
  // touch (30% per frame, about 45 ms): enough to even out uneven events, not enough to feel like lag.
  const scroller = (() => {
    const MOUSE = 0.11, PAD = 0.3, MAC_TICK = 4.000244140625;
    let mode = 0; // 0 idle, 1 following the wheel, 2 travelling to a link
    let current = 0, target = 0, written = 0, last = 0, k = MOUSE, goal = MOUSE, id = 0;
    let from = 0, to = 0, t0 = 0, dur = 1;
    let quietAt = 0, sideways = false, pad = false;

    const stop = () => { mode = 0; last = 0; if (id) { cancelAnimationFrame(id); id = 0; } };
    const run = () => { if (!id) id = requestAnimationFrame(frame); };

    function frame(now) {
      id = 0;
      if (!mode) return;
      // Something else moved the page (a key, the scrollbar, find in page): it wins.
      if (Math.abs(scrollY - written) > 2) { stop(); queue(); return; }
      const f = (last ? Math.min(64, now - last) : 16.67) / 16.67;
      last = now;
      let done;
      if (mode === 1) {
        k += (goal - k) * (1 - Math.pow(0.75, f));
        current += (target - current) * (1 - Math.pow(1 - k, f));
        done = Math.abs(target - current) < 0.5;
        if (done) current = target;
      } else {
        if (!t0) t0 = now - 16.67;
        const t = clamp((now - t0) / dur);
        current = from + (to - from) * inOut(t);
        done = t >= 1;
      }
      jump(current);
      written = scrollY;
      update(false); // the scenes follow in the same frame
      if (done) stop(); else run();
    }

    // A notched wheel reports lines, or whole ticks of 120 in the old wheelDelta, or on a Mac multiples of
    // 4.000244140625 px (0.1 line in fixed point). A trackpad reports small, often fractional pixels, often on both
    // axes at once. A gesture that looked like a trackpad once stays one until it ends.
    function trackpadLike(e, deltaMode) {
      if (deltaMode !== 0) return false;
      const ticks = Math.abs(e.wheelDeltaY || 0);
      if (ticks && ticks % 120 === 0) return false;
      const dy = Math.abs(e.deltaY);
      if (dy % MAC_TICK === 0) return false;
      return e.deltaX !== 0 || !Number.isInteger(dy) || dy < 50;
    }

    // Inner areas that can still scroll that way keep their own wheel.
    function inner(node, dy) {
      for (let el = node instanceof Element ? node : node?.parentElement; el && el !== document.body && el !== root; el = el.parentElement) {
        if (el.scrollHeight <= el.clientHeight + 1) continue;
        if (!/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
        if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
      }
      return false;
    }

    addEventListener('wheel', e => {
      const deltaMode = e.deltaMode; // read first: Firefox then keeps reporting lines for a mouse wheel
      if (reduce.matches || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const dx = e.deltaX, dy = e.deltaY, t = e.timeStamp;
      const fresh = t > quietAt;
      quietAt = t + 180;
      // A mostly sideways gesture stays native for its whole length, so the two never fight mid-swipe.
      if (fresh) sideways = Math.abs(dx) > Math.abs(dy);
      else if (Math.abs(dx) > 2 * Math.abs(dy)) sideways = true;
      if (sideways || !dy || inner(e.target, dy)) return;
      const smooth = trackpadLike(e, deltaMode);
      pad = fresh ? smooth : pad || smooth;
      goal = pad ? PAD : MOUSE;
      e.preventDefault();
      if (mode !== 1) { mode = 1; k = goal; last = 0; current = target = written = scrollY; }
      const unit = deltaMode === 1 ? 40 : deltaMode === 2 ? view.h : 1;
      const max = view.max || Math.max(0, root.scrollHeight - innerHeight);
      target = clamp(target + dy * unit, 0, max);
      run();
    }, { passive: false });
    addEventListener('keydown', () => { if (mode) stop(); });
    addEventListener('pointerdown', () => { if (mode) stop(); });
    addEventListener('touchstart', () => { if (mode) stop(); }, { passive: true });

    return {
      stop,
      busy: () => mode !== 0,
      // In-page travel: the same engine, but timed and eased in and out, so a long trip starts gently instead of
      // leaping a tenth of the page in its first frame. 360 ms for a short hop, at most 1.1 s across the page.
      travel(y) {
        y = clamp(y, 0, view.max || Math.max(0, root.scrollHeight - innerHeight));
        if (reduce.matches) { stop(); jump(y); update(false); return; }
        const d = Math.abs(y - scrollY);
        if (d < 1) { stop(); return; }
        from = current = written = scrollY; to = y; t0 = 0; last = 0;
        dur = clamp(360 + Math.sqrt(d) * 8, 360, 1100);
        mode = 2;
        run();
      },
    };
  })();
  // Scroll events arrive in the frame's rendering step, just before animation frames, so native scrolling updates
  // the scenes straight from the event and needs no requestAnimationFrame. The wheel's own frames update them itself.
  addEventListener('scroll', () => { if (!scroller.busy()) update(false); }, { passive: true });

  // ---------- Links within the page, and keyboard focus ----------
  const focusable = 'a[href], button, input, select, textarea, summary, [tabindex]';
  const focusTarget = el => (el.matches(`h1, h2, h3, main, ${focusable}`) ? el : $('h1, h2, h3', el) || el);

  // The part of a scene where a node shows: its [data-at] steps, nested ones narrowing the window.
  function windowOf(node, s) {
    let at = -Infinity, until = Infinity, found = false;
    for (let n = node; n && n !== s.el.parentElement; n = n.parentElement) {
      if (!n.hasAttribute('data-at')) continue;
      found = true;
      at = Math.max(at, num(n.dataset.at, 0));
      until = Math.min(until, num(n.dataset.until, Infinity));
    }
    return found ? { at, until } : null;
  }

  // Where a link to el should land: a pinned scene at the point where its heading shows, anything else under the bar.
  function destination(el) {
    const s = sceneOf(el);
    if (s && isLive() && s.mode === 'pin') {
      const w = windowOf(focusTarget(el), s) || windowOf(el, s);
      const p = w ? clamp(w.at) : 0;
      return s.start + p * s.len + (p > 0 ? 1 : 0);
    }
    const offset = Math.max(view.bar, num(getComputedStyle(root).scrollPaddingTop, 0)) + num(getComputedStyle(el).scrollMarginTop, 0);
    return el.getBoundingClientRect().top + scrollY - offset;
  }

  let quiet = false;
  function focusQuietly(el) {
    if (!el.matches(focusable)) el.setAttribute('tabindex', '-1');
    quiet = true;
    try { el.focus({ preventScroll: true }); } finally { quiet = false; }
  }

  // In-page links travel with the same weight. Focus moves to the heading at once (without scrolling), so keyboard
  // and screen reader users are there even if the trip is interrupted.
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest?.('a[href^="#"]');
    if (!link) return;
    let id = link.getAttribute('href').slice(1);
    try { id = decodeURIComponent(id); } catch { /* keep it as written */ }
    const el = id && document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    if (stale) { stale = false; measure(); }
    scroller.travel(destination(el));
    history.replaceState(null, '', `#${id}`);
    focusQuietly(focusTarget(el));
  });

  // Keyboard focus never sits on something hidden inside a pinned scene: if Tab lands on one, the page moves to the
  // part of the scene where it shows (its data-at step, or the scene's opening).
  function shows(el, s) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= view.bar || r.top >= view.h || r.right <= 0 || r.left >= view.w) return false;
    let opacity = 1;
    for (let n = el; n && n !== s.el.parentElement; n = n.parentElement) {
      const css = getComputedStyle(n);
      if (css.visibility === 'hidden') return false;
      opacity *= num(css.opacity, 1);
    }
    return opacity >= 0.5;
  }
  document.addEventListener('focusin', e => {
    if (quiet || !isLive()) return;
    const el = e.target, s = sceneOf(el);
    if (!s || s.mode !== 'pin') return;
    // Wait a frame, so the browser's own scroll into view has happened.
    requestAnimationFrame(() => {
      if (document.activeElement !== el || !isLive() || s.mode !== 'pin') return;
      const p = clamp((scrollY - s.start) / s.len);
      const w = windowOf(el, s);
      if (w ? p >= w.at && p <= w.until : shows(el, s)) return;
      const at = w ? clamp(w.at) : 0;
      scroller.travel(s.start + at * s.len + (at > 0 ? 1 : 0));
    });
  });
  // A pin clips its content; if the browser scrolls one to reveal something focused, put it back.
  document.addEventListener('scroll', e => {
    const t = e.target;
    if (t instanceof Element && t.classList.contains('pin') && (t.scrollTop || t.scrollLeft)) { t.scrollTop = 0; t.scrollLeft = 0; }
  }, { capture: true, passive: true });

  // ---------- Live and still ----------
  // Keep the reader's place when Reduce Motion changes under them: the block at the top of the window stays there.
  function place() {
    if (scrollY < 1) return null;
    for (const el of $$('main > *, body > footer')) {
      const r = el.getBoundingClientRect();
      if (r.bottom > view.bar + 1) return { el, top: r.top, scene: el.hasAttribute('data-scene') };
    }
    return null;
  }

  function setMode(change) {
    const still = reduce.matches;
    const keep = change ? place() : null;
    root.classList.toggle('still', still);
    root.classList.toggle('live', !still);
    if (still) {
      scroller.stop();
      for (const s of scenes) { finish(s); s.el.classList.remove('near'); }
    } else {
      for (const s of scenes) { wake(s); s.el.classList.toggle('near', s.near); }
    }
    stale = false;
    measure();
    if (keep) {
      const top = keep.el.getBoundingClientRect().top + scrollY;
      jump(Math.max(0, keep.scene ? top - view.bar : top - keep.top));
    }
    update(true);
  }
  setMode(false);
  onMedia(reduce, () => setMode(true));

  // Scenes near the screen, from an IntersectionObserver. A scene that leaves gets one last update, so a fast trip
  // past it always leaves it exactly at 0 or 1.
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const s = scenes.find(x => x.el === entry.target);
        if (!s || s.near === entry.isIntersecting) continue;
        s.near = entry.isIntersecting;
        if (!s.near) s.settle = true;
        s.el.classList.toggle('near', s.near && isLive());
      }
      if (isLive()) queue();
    }, { rootMargin: '50% 0px 50% 0px' });
    for (const s of scenes) io.observe(s.el);
  } else for (const s of scenes) s.near = true;

  // Anything that changes the page's size moves the scenes: fonts arriving, pictures, the search, a new breakpoint.
  // The ResizeObserver reports after layout and before paint, so the new numbers are on screen in the same frame.
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => { stale = true; update(false); });
    ro.observe(document.body);
    for (const s of scenes) ro.observe(s.el);
  }
  addEventListener('resize', remeasure);
  addEventListener('load', remeasure);
  document.fonts?.ready?.then(remeasure);
  document.fonts?.addEventListener?.('loadingdone', remeasure);
  // Nothing runs in a hidden tab.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { scroller.stop(); if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    else remeasure();
  });

  // ---------- Connections ----------
  part(() => {
    const tbody = $('#ledger-rows');
    const input = $('#find');
    const status = $('#find-status');
    const listWrap = $('#ledger-wrap');
    const counts = {
      direct: connections.filter(r => r[3] === 'Direct').length,
      composio: connections.filter(r => r[3] === 'Composio').length,
      total: connections.length,
      catalog: window.TAURUS_COMPOSIO_COUNT ?? 0,
    };
    for (const el of $$('[data-count]')) if (counts[el.dataset.count]) el.textContent = counts[el.dataset.count].toLocaleString('en-US');
    if (!tbody || !input) return;

    let catalog = null;
    const loadCatalog = async () => {
      if (catalog) return catalog;
      try { catalog = await (await fetch('composio-catalog.json')).json(); } catch { catalog = []; }
      if (!Array.isArray(catalog)) catalog = [];
      return catalog;
    };
    const cell = text => { const td = document.createElement('td'); td.textContent = text; return td; };
    const row = (name, reads, how) => { const tr = document.createElement('tr'); tr.append(cell(name), cell(reads), cell(how)); return tr; };
    const howOf = r => (r[3] === 'Composio' ? 'Through Composio' : 'Direct');

    async function render() {
      const raw = input.value.trim();
      const q = raw.toLowerCase();
      let list = [];
      let extra = [];
      if (q) {
        list = connections.filter(r => `${r[0]} ${r[1]} ${r[2]}`.toLowerCase().includes(q))
          .sort((a, b) => Number(!a[0].toLowerCase().startsWith(q)) - Number(!b[0].toLowerCase().startsWith(q)));
        const known = new Set(connections.map(r => r[0].toLowerCase()));
        extra = (await loadCatalog()).filter(entry => {
          const name = Array.isArray(entry) ? entry[0] : entry;
          return typeof name === 'string' && name.toLowerCase().includes(q) && !known.has(name.toLowerCase());
        }).slice(0, 8);
        if (input.value.trim().toLowerCase() !== q) return; // the reader kept typing
      }
      if (listWrap) listWrap.hidden = !q;
      tbody.replaceChildren(
        ...list.map(r => row(r[0], r[1], howOf(r))),
        ...extra.map(entry => row(Array.isArray(entry) ? entry[0] : entry, 'Nothing yet. Connect it in Composio and Taurus can use it, with your OK.', 'In Composio')),
      );
      if (status) {
        status.textContent = !q ? ''
          : list.length + extra.length === 0 ? `Nothing matches “${raw}”, and Composio doesn’t list it either.`
            : `Taurus reads ${list.length}${extra.length ? `; ${extra.length} more ${extra.length === 1 ? 'is' : 'are'} in Composio` : ''}.`;
      }
      // The page got taller or shorter, so every scene below it moved.
      remeasure();
    }
    let timer;
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 90); });
    if (input.value.trim()) render();
  });
})();
