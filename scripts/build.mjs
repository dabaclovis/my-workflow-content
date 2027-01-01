// Static build for Netlify: pre-renders every page + one page per product, and writes
// sitemap.xml and robots.txt into dist/. Netlify runs this on every deploy (see netlify.toml),
// so each n8n push of data/products.json automatically refreshes product pages and the sitemap.
//
//   node scripts/build.mjs                       → dist/ for http://127.0.0.1:5500
//   SITE_URL=https://example.com node scripts/build.mjs
//
// On Netlify the site URL comes from the built-in URL environment variable.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE_URL = (process.env.SITE_URL || process.env.URL || 'http://127.0.0.1:5500').replace(/\/+$/, '');
const BUILD_DATE = new Date().toISOString().slice(0, 10);

// Same templates the browser uses → static HTML and live page can't drift apart.
vm.runInThisContext(readFileSync(join(ROOT, 'assets/js/catalog.js'), 'utf8'), { filename: 'catalog.js' });
const C = globalThis.Catalog;
const { SITE, esc } = C;

const abs = (path) => (/^https?:\/\//.test(path) ? path : SITE_URL + path);
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
let pagesWritten = 0;
const write = (path, content) => {
  if (path.endsWith('.html')) pagesWritten++;
  const file = join(DIST, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

/* ---------------- Products ---------------- */
// amazon-affiliate.json decides which products exist; data/products.json (n8n) adds images + copy.
function loadProducts() {
  const listOf = (f) => {
    if (!existsSync(join(ROOT, f))) return null;
    const doc = JSON.parse(read(f));
    const list = Array.isArray(doc) ? doc : doc.products;
    return Array.isArray(list) && list.length ? list : null;
  };
  const source = listOf('amazon-affiliate.json');
  const enriched = listOf('data/products.json');
  if (!source && !enriched) throw new Error('No products found in amazon-affiliate.json or data/products.json');

  const enrichedIds = new Set((enriched || []).map((e) => String(e.id)));
  const seen = new Set();
  const products = [];
  C.mergeCatalog(source, enriched).forEach((p) => {
    if (!p.link) return console.warn(`  ! skipped "${p.title}": no valid Amazon link`);
    if (seen.has(p.id)) return console.warn(`  ! skipped duplicate product id ${p.id}`);
    seen.add(p.id);
    products.push(p);
  });
  const done = products.filter((p) => enrichedIds.has(p.id)).length;
  return { source: `amazon-affiliate.json + data/products.json (${done}/${products.length} enriched)`, products };
}

/* ---------------- Head / SEO ---------------- */
const ORG_ID = `${SITE_URL}/#organization`;
const organization = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: SITE.name,
  url: `${SITE_URL}/`,
  logo: { '@type': 'ImageObject', url: abs('/assets/img/logo-512.png'), width: 512, height: 512 },
};

function seoHead({ path, title, description, image, imageAlt, type = 'website', noindex = false, jsonLd = [] }) {
  const img = abs(image || '/assets/img/og-image.png');
  const tags = [
    noindex ? '<meta name="robots" content="noindex, follow">'
      : '<meta name="robots" content="index, follow, max-image-preview:large">',
    path && !noindex ? `<link rel="canonical" href="${esc(abs(path))}">` : '',
    `<meta property="og:site_name" content="${esc(SITE.name)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    path ? `<meta property="og:url" content="${esc(abs(path))}">` : '',
    `<meta property="og:image" content="${esc(img)}">`,
    `<meta property="og:image:alt" content="${esc(imageAlt || title)}">`,
    '<meta property="og:locale" content="en_US">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${esc(img)}">`,
    '<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">',
    '<link rel="sitemap" type="application/xml" href="/sitemap.xml">',
    jsonLd.length ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': jsonLd }).replace(/</g, '\\u003c')}</script>` : '',
  ].filter(Boolean);
  return tags.map((t) => `  ${t}`).join('\n');
}

const breadcrumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({
    '@type': 'ListItem', position: i + 1, name, ...(path ? { item: abs(path) } : {}),
  })),
});

/**
 * Turn a source page into a finished static page: SEO head, pre-rendered header/footer,
 * optional title/description/body overrides and content replacements.
 */
function renderPage(html, { page, path, title, description, image, imageAlt, type, noindex, jsonLd, bodyAttrs = '', replace = [] }) {
  let out = html;
  const currentTitle = (out.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || SITE.name;
  const currentDesc = (out.match(/<meta name="description" content="([^"]*)">/) || [])[1] || SITE.description;
  const t = title || currentTitle;
  const d = description || currentDesc;

  out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(t)}</title>`);
  out = out.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(d)}">`);
  out = out.replace(/\s*<meta name="robots"[^>]*>/, ''); // the SEO block decides indexing
  out = out.replace('</head>', `${seoHead({ path, title: t, description: d, image, imageAlt, type, noindex, jsonLd })}\n</head>`);
  out = out.replace(/<body([^>]*)>/, (m, attrs) => `<body${attrs}${bodyAttrs}>\n${C.headerHtml(page)}`);
  out = out.replace('</body>', `${C.footerHtml()}\n</body>`);
  for (const [pattern, value] of replace) out = out.replace(pattern, value);
  return out;
}

/* ---------------- Build ---------------- */
const { source, products } = loadProducts();
console.log(`Building ${SITE_URL} from ${source} (${products.length} products)`);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
cpSync(join(ROOT, 'assets'), join(DIST, 'assets'), { recursive: true });
cpSync(join(ROOT, 'amazon-affiliate.json'), join(DIST, 'amazon-affiliate.json'));
if (existsSync(join(ROOT, 'data'))) cpSync(join(ROOT, 'data'), join(DIST, 'data'), { recursive: true });

// Home: pre-render category chips, count and the full product list.
const categories = [...new Set(products.map((p) => p.category))].sort();
write('index.html', renderPage(read('index.html'), {
  page: 'home',
  path: '/',
  title: `${SITE.name} · ${SITE.tagline.replace(/\.$/, '')}`,
  description: SITE.description,
  jsonLd: [
    organization,
    { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: SITE.name, description: SITE.description, publisher: { '@id': ORG_ID }, inLanguage: 'en-US' },
  ],
  replace: [
    [/(<div class="chips" id="category-chips"[^>]*>)(<\/div>)/, `$1${C.chipsHtml(categories)}$2`],
    [/(<span class="result-count" id="result-count"[^>]*>)(<\/span>)/, `$1${C.countText(products.length)}$2`],
    [/<ul class="product-list" id="product-list" role="list"><\/ul>/,
      `<ul class="product-list" id="product-list" role="list" data-prerendered="true">${products.map(C.rowHtml).join('')}\n      </ul>`],
  ],
}));

// Legal details ({{operator}}, {{jurisdiction}}, {{email}}, {{effective}}) come from LEGAL in catalog.js.
// Values still in [brackets] are highlighted on the page and reported here so they can't ship unnoticed.
const { LEGAL } = C;
const unset = Object.entries(LEGAL).filter(([, v]) => String(v).startsWith('[')).map(([k]) => k);
if (unset.length) console.warn(`  ! legal details not set yet in assets/js/catalog.js → LEGAL: ${unset.join(', ')}`);
const fillLegal = (html) => html
  .replace(/(href="[^"]*?)\{\{(\w+)\}\}/g, (m, pre, key) => pre + encodeURI(String(LEGAL[key] ?? ''))) // inside links: raw value
  .replace(/\{\{(\w+)\}\}/g, (m, key) => {
    if (!(key in LEGAL)) throw new Error(`Unknown legal token {{${key}}}`);
    const v = esc(LEGAL[key]);
    return String(LEGAL[key]).startsWith('[') ? `<span class="todo">${v}</span>` : v;
  });

// Content + legal pages.
const pages = [
  ['about.html', 'about', 'About'],
  ['contact.html', 'contact', 'Contact'],
  ['privacy.html', 'privacy', 'Privacy policy'],
  ['terms.html', 'terms', 'Terms of use'],
  ['cookies.html', 'cookies', 'Cookie policy'],
  ['disclosure.html', 'disclosure', 'Affiliate disclosure'],
  ['copyright.html', 'copyright', 'Copyright & DMCA'],
  ['accessibility.html', 'accessibility', 'Accessibility statement'],
];
for (const [file, page, name] of pages) {
  write(file, renderPage(fillLegal(read(file)), {
    page,
    path: `/${file}`,
    jsonLd: [breadcrumbs([['Home', '/'], [name]])],
  }));
}

// Utility pages: never indexed.
write('404.html', renderPage(read('404.html'), { page: '404', noindex: true }));
write('product.html', renderPage(read('product.html'), { page: 'product', noindex: true }));

// One static page per product at /products/<slug>/.
const productTemplate = read('product.html');
for (const p of products) {
  write(`products/${p.slug}/index.html`, renderPage(productTemplate, {
    page: 'product',
    path: p.url,
    title: `${C.clip(p.title, 60)} · ${SITE.name}`,
    description: p.seoDescription,
    image: p.images[0],
    imageAlt: p.title,
    type: 'product',
    bodyAttrs: ` data-id="${esc(p.id)}"`,
    jsonLd: [breadcrumbs([['Home', '/'], [p.category, `/?category=${encodeURIComponent(p.category)}`], [p.title]])],
    replace: [[/<div id="product-root">[\s\S]*?<\/main>/,
      `<div id="product-root" data-prerendered="true">${C.detailHtml(p, C.relatedFor(products, p))}\n    </div>\n  </main>`]],
  }));
}

// sitemap.xml (with image extension so product photos can appear in Google Images).
const urls = [
  { loc: '/', lastmod: BUILD_DATE },
  ...pages.map(([file]) => ({ loc: `/${file}` })),
  ...products.map((p) => ({ loc: p.url, lastmod: p.updatedAt ? String(p.updatedAt).slice(0, 10) : null, images: p.images.slice(0, 5), title: p.title })),
];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => `  <url>
    <loc>${xml(abs(u.loc))}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}${(u.images || []).map((img) => `
    <image:image><image:loc>${xml(img)}</image:loc></image:image>`).join('')}
  </url>`).join('\n')}
</urlset>
`);

write('robots.txt', `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`);

console.log(`✔ dist/ ready: ${pagesWritten} pages (${products.length} product pages), sitemap.xml (${urls.length} URLs), robots.txt`);
