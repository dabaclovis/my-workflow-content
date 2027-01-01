/* ==========================================================================
   ProductsBroth — shared catalog + templates
   Used in the browser (window.Catalog) AND by scripts/build.mjs (pre-rendering),
   so the static HTML and the live page are always produced by the same code.
   Keep this file dependency-free and DOM-free.
   ========================================================================== */
(function (root) {
  'use strict';

  const SITE = {
    name: 'ProductsBroth',
    tagline: 'Curated Amazon finds worth your cart.',
    description: 'Hand-picked Amazon products across fashion, tech and more, curated so you can shop with confidence.',
    disclosure: 'As an Amazon Associate, we earn from qualifying purchases.',
    contactEmail: 'hello@productsbroth.com', // TODO: replace with your inbox
  };

  // One place for the legal details used across the policy pages ({{operator}}, {{jurisdiction}}, …).
  // scripts/build.mjs fills these into every legal page and warns while any still start with "[".
  const LEGAL = {
    operator: '[Your full legal name or business name]', // who runs the site (the "data controller")
    jurisdiction: '[Your state/province, country]',       // governing law + where disputes are heard
    email: SITE.contactEmail,                              // privacy, DMCA and accessibility requests
    effective: 'January 1, 2027',                          // "last updated" date on all legal pages
  };

  /* ---------- Utilities ---------- */
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  const asinFrom = (url) => {
    const m = String(url || '').match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?=[/?#]|$)/i);
    return m ? m[1].toUpperCase() : null;
  };

  const AMAZON_HOST = /(^|\.)(amazon\.[a-z.]{2,6}|amzn\.to|amzn\.com|a\.co)$/i;

  /** Only allow https URLs; optionally restrict to Amazon hosts. */
  const safeUrl = (raw, { amazonOnly = false } = {}) => {
    try {
      const u = new URL(String(raw || '').trim());
      if (u.protocol !== 'https:') return null;
      if (amazonOnly && !AMAZON_HOST.test(u.hostname)) return null;
      return u.href;
    } catch (e) { return null; }
  };

  const toList = (v) => (Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter(Boolean);

  const clip = (s, max) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    return t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  };

  /* ---------- Data ---------- */
  function normalize(p, i) {
    const id = String(p.id || asinFrom(p.affiliate_link) || asinFrom(p.url) || `item-${i + 1}`);
    const title = String(p.title || p.name || 'Untitled product').trim();
    const description = String(p.description || '').trim();
    const words = slugify(title);
    const short = words.length <= 60 ? words : words.slice(0, 61).replace(/-[^-]*$/, ''); // cut on a word boundary
    const slug = `${short}-${slugify(id)}`;
    return {
      id,
      slug,
      url: `/products/${slug}/`,
      title,
      category: String(p.category || 'General').trim(),
      description,
      longDescription: String(p.long_description || '').trim(),
      highlights: toList(p.highlights).slice(0, 8),
      seoDescription: clip(p.seo_description || description || title, 155),
      images: [...new Set([p.image_url, ...toList(p.images)].map((u) => safeUrl(u)).filter(Boolean))],
      link: safeUrl(p.affiliate_link, { amazonOnly: true }) || safeUrl(p.url, { amazonOnly: true }),
      updatedAt: p.enriched_at || p.updated_at || null,
    };
  }

  /**
   * amazon-affiliate.json decides WHICH products exist (new ones appear immediately, removed ones disappear);
   * data/products.json (written by n8n) adds images + AI copy on top, matched by product id.
   * The affiliate link always comes from your source file.
   */
  function mergeCatalog(source, enriched) {
    const src = Array.isArray(source) ? source : [];
    const extra = Array.isArray(enriched) ? enriched : [];
    if (!src.length) return extra.map(normalize);
    const byId = new Map(extra.map((e) => [String(e.id), e]));
    return src.map((p, i) => {
      const e = byId.get(normalize(p, i).id);
      if (!e) return normalize(p, i);
      return normalize(Object.assign({}, e, {
        name: p.name || e.name,
        category: p.category || e.category,
        affiliate_link: p.affiliate_link || e.affiliate_link,
      }), i);
    });
  }

  /** Same-category products first; if there are none, other products under a different heading. */
  function relatedFor(products, p, limit = 4) {
    const others = products.filter((x) => x.id !== p.id);
    const same = others.filter((x) => x.category === p.category);
    return { items: (same.length ? same : others).slice(0, limit), heading: same.length ? 'Similar products' : 'More to explore' };
  }

  /* ---------- Icons ---------- */
  // Sunset logo mark. `id` keeps gradient IDs unique when the mark appears twice (header + footer).
  const logoMark = (id) => `<svg class="brand-mark" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="${id}-sky" x1="0" y1="0" x2=".35" y2="1">
          <stop offset="0" stop-color="#FFD66B"/><stop offset=".35" stop-color="#FF8A4C"/>
          <stop offset=".68" stop-color="#F0497A"/><stop offset="1" stop-color="#6E3AA7"/>
        </linearGradient>
        <radialGradient id="${id}-glow" cx=".5" cy=".58" r=".55">
          <stop offset="0" stop-color="#FFF4D6" stop-opacity=".55"/><stop offset="1" stop-color="#FFF4D6" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill="url(#${id}-sky)"/>
      <rect width="48" height="48" rx="13" fill="url(#${id}-glow)"/>
      <path d="M17 12.5c-2 2.4 2 4.2 0 6.8M24 10.5c-2 2.4 2 4.2 0 6.8M31 12.5c-2 2.4 2 4.2 0 6.8" fill="none" stroke="#FFFFFF" stroke-opacity=".9" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M9.5 24h29c0 8-6.5 14.5-14.5 14.5S9.5 32 9.5 24z" fill="#FFFFFF"/>
      <path d="M17 29.5c3.8 3 10.2 3 14 0" fill="none" stroke="#F0497A" stroke-width="2.4" stroke-linecap="round"/>
    </svg>`;

  const icon = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>',
  };

  const fallbackMedia = () => `<div class="media-fallback">${icon.bag}<span>Image available on Amazon</span></div>`;

  // eager: hero image (high priority); lazy: false loads immediately without priority (above-the-fold thumbnails).
  const imgTag = (src, alt, { eager = false, lazy = true } = {}) => src
    ? `<img src="${esc(src)}" alt="${esc(alt)}" data-fallback ${eager ? 'fetchpriority="high"' : lazy ? 'loading="lazy" decoding="async"' : ''} referrerpolicy="no-referrer">`
    : fallbackMedia();

  /* ---------- Layout ---------- */
  const NAV = [{ href: '/', label: 'Home', page: 'home' }];

  const headerHtml = (page, q = '') => `
    <a class="skip-link" href="#main">Skip to content</a>
    <div class="disclosure-bar">${esc(SITE.disclosure)} <a href="/disclosure.html">Learn more</a></div>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="/" aria-label="${esc(SITE.name)} home">${logoMark('hdr')}</a>
        <nav id="primary-nav" class="nav" aria-label="Primary">
          ${NAV.map((n) => `<a href="${n.href}"${n.page === page ? ' aria-current="page"' : ''}>${n.label}</a>`).join('')}
        </nav>
        <form class="search" action="/" method="get" role="search">
          ${icon.search}
          <label class="visually-hidden" for="site-search">Search products</label>
          <input id="site-search" type="search" name="q" placeholder="Search products…" value="${esc(q)}" autocomplete="off">
          <button type="submit">Search</button>
        </form>
      </div>
    </header>`;

  const footerHtml = (year = new Date().getFullYear()) => `
    <footer class="site-footer">
      <div class="container">
        <div class="footer-grid">
          <div class="footer-about">
            <a class="brand" href="/" aria-label="${esc(SITE.name)} home">${logoMark('ftr')}</a>
            <p>${esc(SITE.tagline)} We research products so you can shop with confidence.</p>
          </div>
          <div>
            <h3>Explore</h3>
            <ul><li><a href="/">All products</a></li><li><a href="/about.html">About us</a></li></ul>
          </div>
          <div>
            <h3>Support</h3>
            <ul><li><a href="/contact.html">Contact</a></li><li><a href="mailto:${esc(SITE.contactEmail)}">Email us</a></li></ul>
          </div>
          <div>
            <h3>Legal</h3>
            <ul>
              <li><a href="/privacy.html">Privacy policy</a></li>
              <li><a href="/terms.html">Terms of use</a></li>
              <li><a href="/cookies.html">Cookie policy</a></li>
              <li><a href="/disclosure.html">Affiliate disclosure</a></li>
              <li><a href="/copyright.html">Copyright &amp; DMCA</a></li>
              <li><a href="/accessibility.html">Accessibility</a></li>
              <li><button class="link-button" type="button" data-cookie-settings>Cookie settings</button></li>
            </ul>
          </div>
        </div>
        <p class="footer-disclosure"><strong>Amazon Associates disclosure:</strong> ${esc(SITE.name)} is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com. ${esc(SITE.disclosure)} Amazon and the Amazon logo are trademarks of Amazon.com, Inc. or its affiliates.</p>
        <div class="footer-bottom">
          <span>© <span data-year>${year}</span> ${esc(SITE.name)}. All rights reserved.</span>
          <span>Prices and availability are subject to change. See Amazon for current details.</span>
        </div>
      </div>
    </footer>`;

  /* ---------- Landing page ---------- */
  const chipsHtml = (categories, active = '') => ['', ...categories].map((c) =>
    `<button class="chip" type="button" data-cat="${esc(c)}" aria-pressed="${c === active}">${esc(c || 'All')}</button>`).join('');

  const countText = (n, q = '') => `${n} ${n === 1 ? 'product' : 'products'}${q ? ` for “${q}”` : ''}`;

  const rowHtml = (p, i) => `
    <li class="product-row reveal" style="animation-delay:${Math.min(i, 8) * 50}ms">
      <a class="media" href="${p.url}" tabindex="-1" aria-hidden="true">${imgTag(p.images[0], p.title, { eager: i === 0, lazy: i >= 3 })}</a>
      <div class="row-body">
        <span class="tag">${esc(p.category)}</span>
        <h2><a href="${p.url}">${esc(p.title)}</a></h2>
        <p class="desc">${esc(p.description)}</p>
        <a class="btn btn-primary btn-sm" href="${p.url}">View product details ${icon.arrow}</a>
      </div>
    </li>`;

  /* ---------- Product detail page ---------- */
  function detailHtml(p, related) {
    return `
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li><a href="/">Home</a></li>
            <li><a href="/?category=${encodeURIComponent(p.category)}">${esc(p.category)}</a></li>
            <li aria-current="page">${esc(p.title)}</li>
          </ol>
        </nav>

        <section class="detail">
          <div class="gallery reveal">
            <div class="media" id="main-media">${imgTag(p.images[0], p.title, { eager: true })}</div>
            ${p.images.length > 1 ? `<div class="thumbs" role="list">
              ${p.images.map((src, i) => `<button class="thumb" type="button" role="listitem" data-src="${esc(src)}" aria-current="${i === 0}" aria-label="Show image ${i + 1}">${imgTag(src, '')}</button>`).join('')}
            </div>` : ''}
          </div>

          <div class="detail-info reveal" style="animation-delay:80ms">
            <span class="tag">${esc(p.category)}</span>
            <h1>${esc(p.title)}</h1>
            <p class="lead">${esc(p.description)}</p>
            ${p.longDescription ? p.longDescription.split(/\n{2,}/).map((para) => `<p class="long">${esc(para)}</p>`).join('') : ''}
            ${p.highlights.length ? `<ul class="highlights">${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}

            <div class="buy-box">
              <a class="btn btn-amazon" href="${esc(p.link)}" target="_blank" rel="sponsored nofollow noopener noreferrer">
                Buy now<span class="visually-hidden"> on Amazon (opens in a new tab)</span> ${icon.external}
              </a>
              <p class="note">${icon.info}<span>You'll continue to Amazon.com to see the current price, sizes and availability. ${esc(SITE.disclosure)}</span></p>
              ${related.items.length ? `
              <section class="similar" aria-labelledby="similar-heading">
                <h2 id="similar-heading">${related.heading}</h2>
                <ul class="similar-list" role="list">
                  ${related.items.map((r) => `
                  <li>
                    <a class="similar-item" href="${r.url}">
                      <span class="media">${imgTag(r.images[0], '', { lazy: false })}</span>
                      <span class="similar-text">
                        <span class="similar-cat">${esc(r.category)}</span>
                        <span class="similar-title">${esc(r.title)}</span>
                      </span>
                      ${icon.arrow}
                    </a>
                  </li>`).join('')}
                </ul>
              </section>` : ''}
            </div>
          </div>
        </section>
      </div>`;
  }

  root.Catalog = {
    SITE, LEGAL, esc, slugify, asinFrom, safeUrl, toList, clip, normalize, mergeCatalog, relatedFor,
    icon, logoMark, fallbackMedia, imgTag, headerHtml, footerHtml, chipsHtml, countText, rowHtml, detailHtml,
  };
})(typeof window !== 'undefined' ? window : globalThis);
