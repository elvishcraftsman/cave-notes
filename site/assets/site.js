// The Cave Notes website: light/dark switch, the page drawer on narrow screens, the page tree, copy buttons, the outline
// that follows the reading, and search (MiniSearch over search-index.json, loaded the first time search opens).
(function () {
  'use strict';
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // ---- light and dark
  function toggleTheme() {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('cn-theme', root.dataset.theme); } catch (e) { /* private mode */ }
  }

  // ---- buttons with data-toggle
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    if (!t) return;
    const what = t.dataset.toggle;
    if (what === 'theme') toggleTheme();
    else if (what === 'drawer') document.body.classList.toggle('drawer-open');
    else if (what === 'search') openSearch();
  });

  // ---- the page tree: chevrons open and close branches
  for (const b of $$('.tree-toggle')) {
    b.addEventListener('click', () => {
      const li = b.closest('li');
      const open = li.classList.toggle('open');
      b.setAttribute('aria-expanded', String(open));
    });
  }
  const current = $('.tree-row.current');
  if (current) current.scrollIntoView({ block: 'center' });

  // ---- headings: a # to link to them
  for (const h of $$('.page :is(h2, h3, h4)[id]')) {
    const a = document.createElement('a');
    a.className = 'anchor';
    a.href = `#${h.id}`;
    a.textContent = '#';
    a.setAttribute('aria-label', 'Link to this section');
    h.prepend(a);
  }

  // ---- copy buttons on code
  for (const b of $$('.code .copy')) {
    b.addEventListener('click', async () => {
      const code = b.parentElement.querySelector('code').innerText;
      try {
        await navigator.clipboard.writeText(code);
        b.classList.add('done');
        setTimeout(() => b.classList.remove('done'), 1200);
      } catch (e) { /* no clipboard */ }
    });
  }

  // ---- the outline follows the reading
  const links = $$('.outline a');
  if (links.length && 'IntersectionObserver' in window) {
    const byId = new Map(links.map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
    const heads = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const mark = () => {
      let here = heads[0];
      for (const h of heads) if (h.getBoundingClientRect().top < 120) here = h;
      for (const a of links) a.classList.toggle('here', byId.get(here.id) === a);
    };
    addEventListener('scroll', mark, { passive: true });
    mark();
  }

  // ---- search
  const overlay = $('.search-overlay');
  const input = overlay && $('input', overlay);
  const list = overlay && $('.search-results', overlay);
  const base = overlay ? overlay.dataset.root : './';
  let engine = null;
  let loading = null;
  let sel = 0;

  function load() {
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${base}assets/minisearch.js`;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    })
      .then(() => fetch(`${base}search-index.json`))
      .then((r) => r.json())
      .then((docs) => {
        engine = new MiniSearch({ fields: ['t', 'h', 'x'], storeFields: ['t', 'h', 'u', 'x'], searchOptions: { boost: { t: 4, h: 2.5 }, prefix: true, fuzzy: 0.15, combineWith: 'AND' } });
        engine.addAll(docs);
      });
    return loading;
  }

  const escHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function snippet(text, terms) {
    const lower = text.toLowerCase();
    let at = -1;
    for (const t of terms) {
      at = lower.indexOf(t.toLowerCase());
      if (at >= 0) break;
    }
    const from = Math.max(0, at - 40);
    let s = escHtml((from > 0 ? '…' : '') + text.slice(from, from + 160));
    for (const t of terms) if (t.length > 1) s = s.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
    return s;
  }

  function render() {
    const q = input.value.trim();
    if (!q || !engine) {
      list.innerHTML = '';
      return;
    }
    let hits = engine.search(q);
    if (hits.length === 0) hits = engine.search(q, { combineWith: 'OR' });
    hits = hits.slice(0, 12);
    sel = 0;
    if (hits.length === 0) {
      list.innerHTML = '<li class="none">Nothing found.</li>';
      return;
    }
    list.innerHTML = hits
      .map((h, i) => `<li><a href="${base}${h.u}"${i === 0 ? ' class="sel"' : ''}><span class="r-title">${escHtml(h.t)}</span>${h.h ? ` <span class="r-head">› ${escHtml(h.h)}</span>` : ''}<span class="r-text">${snippet(h.x, h.terms)}</span></a></li>`)
      .join('');
  }

  function openSearch() {
    if (!overlay) return;
    document.body.classList.remove('drawer-open');
    overlay.hidden = false;
    input.focus();
    input.select();
    load().then(render).catch(() => { list.innerHTML = '<li class="none">Search could not be loaded.</li>'; });
  }
  function closeSearch() {
    if (overlay) overlay.hidden = true;
  }
  if (overlay) {
    input.addEventListener('input', render);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSearch(); });
    input.addEventListener('keydown', (e) => {
      const items = $$('a', list);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!items.length) return;
        items[sel]?.classList.remove('sel');
        sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
        items[sel].classList.add('sel');
        items[sel].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && items[sel]) {
        e.preventDefault();
        location.href = items[sel].href;
        closeSearch();
      }
    });
  }
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '') || document.activeElement?.isContentEditable;
    if (e.key === 'Escape') {
      closeSearch();
      document.body.classList.remove('drawer-open');
    } else if (!typing && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) {
      e.preventDefault();
      openSearch();
    }
  });
})();
