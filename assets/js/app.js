/* ==========================================================================
   ProductsBroth — storefront behaviour
   Markup comes from catalog.js. On deployed pages, scripts/build.mjs has already
   pre-rendered the header, footer and products into the HTML (fast + crawlable);
   this script adds interactivity and only renders when something is missing.
   ========================================================================== */
(() => {
  'use strict';

  const C = window.Catalog;
  if (!C) return;

  const CONFIG = {
    // Which products exist: your source file (raw GitHub copy as a backup).
    sources: [
      '/amazon-affiliate.json',
      'https://raw.githubusercontent.com/dabaclovis/my-workflow-content/main/amazon-affiliate.json',
    ],
    // Images + AI copy added by the n8n workflow (optional).
    enriched: '/data/products.json',
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const params = new URLSearchParams(location.search);

  /* ---------- Layout (only injected when the page wasn't pre-rendered) ---------- */
  function ensureLayout() {
    if (!$('.site-header')) {
      document.body.insertAdjacentHTML('afterbegin', C.headerHtml(document.body.dataset.page || ''));
      document.body.insertAdjacentHTML('beforeend', C.footerHtml());
    }
    const input = $('#site-search');
    if (input && params.has('q')) input.value = params.get('q');
    $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
  }

  /* ---------- Image fallback (delegated, catches all product images) ---------- */
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-fallback')) return;
    img.insertAdjacentHTML('afterend', C.fallbackMedia());
    img.remove();
  }, true);

  /* ---------- Data ---------- */
  const fetchList = async (url) => {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) return null;
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.products;
      return Array.isArray(list) && list.length ? list : null;
    } catch { return null; }
  };

  let cache;
  async function loadProducts() {
    if (cache) return cache;
    const [enriched, ...sources] = await Promise.all([CONFIG.enriched, ...CONFIG.sources].map(fetchList));
    const source = sources.find(Boolean);
    if (!source && !enriched) throw new Error('No product source could be loaded');
    cache = C.mergeCatalog(source, enriched).filter((p) => p.link); // never render a product we cannot link to
    return cache;
  }

  const matches = (p, query) => {
    const hay = [p.title, p.description, p.longDescription, p.category, ...p.highlights].join(' ').toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
  };

  const errorState = (title, body) => `
    <div class="state reveal">
      <h2>${C.esc(title)}</h2>
      <p>${C.esc(body)}</p>
      <a class="btn btn-ghost" href="/">Back to all products</a>
    </div>`;

  /* ---------- Landing page ---------- */
  async function initHome() {
    const list = $('#product-list');
    const chipsEl = $('#category-chips');
    const countEl = $('#result-count');
    const input = $('#site-search');
    const prerendered = list.dataset.prerendered === 'true';

    if (!prerendered) {
      list.innerHTML = Array.from({ length: 3 }, () => `
        <li class="product-row" aria-hidden="true">
          <div class="media skeleton"></div>
          <div><div class="skeleton sk-line" style="width:20%"></div><div class="skeleton sk-title"></div>
          <div class="skeleton sk-line"></div><div class="skeleton sk-line" style="width:60%"></div></div>
        </li>`).join('');
    }

    let products;
    try { products = await loadProducts(); } catch {
      if (!prerendered) list.innerHTML = `<li>${errorState('Products are taking a break', 'We could not load the catalog right now. Please refresh in a moment.')}</li>`;
      return;
    }

    let query = params.get('q') || '';
    let category = params.get('category') || '';
    const categories = [...new Set(products.map((p) => p.category))].sort();

    const syncUrl = () => {
      const u = new URL(location.href);
      query ? u.searchParams.set('q', query) : u.searchParams.delete('q');
      category ? u.searchParams.set('category', category) : u.searchParams.delete('category');
      history.replaceState(null, '', u);
    };
    const drawChips = () => { chipsEl.innerHTML = C.chipsHtml(categories, category); };
    const draw = () => {
      const shown = products.filter((p) => (!category || p.category === category) && (!query || matches(p, query)));
      countEl.textContent = C.countText(shown.length, query);
      list.innerHTML = shown.length ? shown.map(C.rowHtml).join('')
        : `<li class="state"><h2>No matches yet</h2><p>Try a different keyword or browse all categories.</p>
           <button class="btn btn-ghost" type="button" id="clear-filters">Clear filters</button></li>`;
      syncUrl();
    };

    chipsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      category = btn.dataset.cat;
      drawChips();
      draw();
    });
    list.addEventListener('click', (e) => {
      if (e.target.id !== 'clear-filters') return;
      query = ''; category = ''; input.value = '';
      drawChips(); draw();
    });

    // Live search on the landing page instead of reloading.
    let t;
    input.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => { query = input.value.trim(); draw(); }, 150);
    });
    input.form.addEventListener('submit', (e) => {
      e.preventDefault();
      query = input.value.trim();
      draw();
      list.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Pre-rendered HTML already shows the unfiltered list; only redraw when filtering.
    if (!prerendered || query || category) { drawChips(); draw(); }
  }

  /* ---------- Product detail page ---------- */
  function bindGallery(root) {
    root.addEventListener('click', (e) => {
      const thumb = e.target.closest('.thumb');
      if (!thumb) return;
      const main = $('#main-media');
      const alt = $('h1', root)?.textContent || '';
      main.innerHTML = C.imgTag(thumb.dataset.src, alt, { eager: true });
      $$('.thumb', root).forEach((el) => el.setAttribute('aria-current', String(el === thumb)));
    });
  }

  async function initProduct() {
    const root = $('#product-root');
    bindGallery(root);
    if (root.dataset.prerendered === 'true') return; // static product page: already complete

    // Fallback renderer (product.html?id=…), e.g. a product added after the last deploy.
    const id = document.body.dataset.id || params.get('id') || '';
    let products;
    try { products = await loadProducts(); } catch {
      root.innerHTML = `<div class="container" style="padding:64px 0">${errorState('Something went wrong', 'We could not load this product. Please try again shortly.')}</div>`;
      return;
    }

    const p = products.find((x) => x.id === id || x.slug === id);
    if (!p) {
      document.title = `Product not found · ${C.SITE.name}`;
      root.innerHTML = `<div class="container" style="padding:64px 0">${errorState('Product not found', 'This item may have been removed. Browse our latest picks instead.')}</div>`;
      return;
    }

    document.title = `${p.title} · ${C.SITE.name}`;
    $('meta[name="description"]')?.setAttribute('content', p.seoDescription);
    root.innerHTML = C.detailHtml(p, C.relatedFor(products, p));
  }

  /* ---------- Contact form (mailto, no backend required) ---------- */
  function initContact() {
    const form = $('#contact-form');
    if (!form) return;
    $$('[data-email]').forEach((a) => { a.href = `mailto:${C.SITE.contactEmail}`; a.textContent = C.SITE.contactEmail; });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const d = new FormData(form);
      const subject = `[${C.SITE.name}] ${d.get('subject') || 'Website enquiry'}`;
      const body = `Name: ${d.get('name')}\nEmail: ${d.get('email')}\n\n${d.get('message')}`;
      location.href = `mailto:${C.SITE.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      $('#form-status').textContent = 'Opening your email app… thanks for reaching out!';
    });
  }

  /* ---------- Boot ---------- */
  ensureLayout();
  const routes = { home: initHome, product: initProduct, contact: initContact };
  routes[document.body.dataset.page]?.();
})();
