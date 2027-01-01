// Generates the two n8n workflows (import in n8n: Workflows → Import from file):
//   n8n/amazon-affiliate-workflow.json  — runs on push of amazon-affiliate.json + daily 9:00 retry
//                                          (Image Agent + Detail Agent → data/products.json on GitHub)
//   n8n/error-alert-workflow.json       — Telegram alert if the main workflow crashes
// Edit the Code-node sources below, then run:  node n8n/build-workflow.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODEL = 'gpt-4o-mini'; // any OpenAI vision-capable "mini" model works; switch in the node if a newer one is listed

const GITHUB_CRED = { githubApi: { id: 'REPLACE_WITH_YOUR_CREDENTIAL', name: 'GitHub account' } };
const OPENAI_CRED = { openAiApi: { id: 'REPLACE_WITH_YOUR_CREDENTIAL', name: 'OpenAI account' } };
const TELEGRAM_CRED = { telegramApi: { id: 'REPLACE_WITH_YOUR_CREDENTIAL', name: 'Telegram bot' } };

/* =============================== Code-node sources =============================== */
// Plain JavaScript that runs inside n8n Code nodes. No template literals (${}) inside these
// strings — String.raw keeps backslashes in regexes intact.

const SETTINGS_CODE = String.raw`
// ✏️ Edit these values in n8n (no need to regenerate the workflow).
const owner = 'dabaclovis';
const repo = 'my-workflow-content';
const branch = 'main';
const sourceFile = 'amazon-affiliate.json';   // the file you edit by hand
const outputFile = 'data/products.json';      // written by this workflow, read by the website
const telegramChatId = 'YOUR_TELEGRAM_CHAT_ID';
const maxVisionImages = 6;                     // photos the Image Agent looks at per product

const api = 'https://api.github.com/repos/' + owner + '/' + repo + '/contents/';
return [{ json: {
  owner, repo, branch, sourceFile, outputFile, telegramChatId, maxVisionImages,
  api,
  outputUrl: api + outputFile + '?ref=' + branch,
  outputPutUrl: api + outputFile,
} }];
`;

const SHOULD_RUN_CODE = String.raw`
// Decide whether this execution should do any work.
// • Daily run → always continue (retries products Amazon blocked earlier).
// • Push → continue only for pushes to the main branch that change the product file,
//   and never for this workflow's own commits (tagged [n8n]) — otherwise it would trigger itself forever.
const s = $('Settings').first().json;
if (!$('On push to GitHub').isExecuted) return [{ json: { trigger: 'daily', ref: s.branch } }];

const raw = $('On push to GitHub').first().json || {};
const e = raw.body || raw;                       // GitHub Trigger wraps the payload in "body"
const commits = Array.isArray(e.commits) ? e.commits : [];
const onBranch = e.ref === 'refs/heads/' + s.branch;
const human = commits.filter((c) => !/\[n8n\]/.test(c.message || ''));
const touched = human.some((c) => [].concat(c.added || [], c.modified || []).includes(s.sourceFile));
if (!onBranch || !touched) return [];            // ping events, other branches, other files, our own commits

return [{ json: {
  trigger: 'push',
  ref: e.after || s.branch,                      // read the file exactly as pushed
  pusher: (e.pusher && e.pusher.name) || (e.sender && e.sender.login) || '',
  commit: (human[human.length - 1] || {}).message || '',
} }];
`;

// Shared helpers, inlined into the Code nodes that need them.
const HELPERS = String.raw`
const asinFrom = (u) => { const m = String(u || '').match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?=[\/?#]|$)/i); return m ? m[1].toUpperCase() : null; };
const productId = (p, index) => String(p.id || asinFrom(p.affiliate_link) || asinFrom(p.url) || ('item-' + (index + 1)));
const fingerprint = (p) => {
  const s = JSON.stringify([p.name, p.url, p.image_url, p.description, p.category, p.affiliate_link]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
};
const readPrevious = () => {
  const existing = $('Get existing products.json').first().json || {};
  if (!existing.content) return { products: [], sha: existing.sha || null };
  try {
    const doc = JSON.parse(Buffer.from(existing.content, 'base64').toString('utf8'));
    return { products: Array.isArray(doc.products) ? doc.products : [], sha: existing.sha || null };
  } catch (e) { return { products: [], sha: existing.sha || null }; }
};
`;

const PLAN_CODE = HELPERS + String.raw`
// Only new, changed, or previously-blocked products go to the agents.
// Everything else is reused from yesterday's data/products.json (no Amazon requests, no OpenAI cost).
const source = $('Fetch source JSON').first().json;
const prevById = new Map(readPrevious().products.map((p) => [p.id, p]));

const todo = [];
(source.products || []).forEach((p, index) => {
  const id = productId(p, index);
  const fp = fingerprint(p);
  const prev = prevById.get(id);
  let reason = null;
  if (!prev) reason = 'new';
  else if (prev.source_fingerprint !== fp) reason = 'changed';
  else if (prev.image_status !== 'ok') reason = 'retry';
  if (!reason) return;
  const pageUrl = /^[A-Z0-9]{10}$/.test(id) ? 'https://www.amazon.com/dp/' + id : (p.affiliate_link || p.url);
  todo.push({ json: { index, id, fingerprint: fp, reason, pageUrl, product: p } });
});

return todo.length ? todo : [{ json: { skip: true } }];
`;

const EXTRACT_CODE = String.raw`
// Shrink the ~2 MB Amazon page down to the facts the agents need.
const ctx = $('Loop Over Items').first().json;
const settings = $('Settings').first().json;
const res = $input.first().json || {};
const html = typeof res.html === 'string' ? res.html : '';
const blocked = html.length < 5000 || /captcha|Robot Check|api-services-support@amazon\.com/i.test(html);

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const strip = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const imageId = (u) => { const m = String(u).match(/\/images\/I\/([A-Za-z0-9+%-]+)\./); return m ? m[1] : null; };

// Collect photo URLs in priority order (hiRes first); keep one URL per photo ID.
const byId = new Map();
const add = (u) => {
  if (!u || !/^https:\/\/m\.media-amazon\.com\/images\/I\//.test(u)) return;
  const id = imageId(u);
  if (id && !byId.has(id)) byId.set(id, u);
};
let pageTitle = '';
let bullets = [];
if (!blocked) {
  for (const m of html.matchAll(/"hiRes":"(https:[^"]+)"/g)) add(m[1]);
  for (const m of html.matchAll(/data-old-hires="(https:[^"]+)"/g)) add(m[1]);
  const dyn = html.match(/data-a-dynamic-image="([^"]+)"/);
  if (dyn) { try { Object.keys(JSON.parse(decode(dyn[1]))).forEach(add); } catch (e) {} }
  for (const m of html.matchAll(/"large":"(https:[^"]+)"/g)) add(m[1]);
  const og = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
  if (og) add(og[1]);

  const t = html.match(/id="productTitle"[^>]*>([\s\S]*?)<\/span>/);
  pageTitle = t ? strip(t[1]) : '';
  const block = (html.match(/id="feature-bullets"[\s\S]*?<\/ul>/) || [''])[0];
  bullets = [...block.matchAll(/<span class="a-list-item">([\s\S]*?)<\/span>/g)]
    .map((m) => strip(m[1])).filter((b) => b.length > 3).slice(0, 8);
}

const imageCandidates = [...byId.values()].slice(0, 20);
// Small previews for the vision model (cheap); the website uses the full-size URL.
const visionCandidates = [...byId.entries()].slice(0, settings.maxVisionImages)
  .map(([id, full]) => ({ full, preview: 'https://m.media-amazon.com/images/I/' + id + '._SL400_.jpg' }));

return [{ json: { ...ctx, blocked, pageTitle, bullets, imageCandidates, visionCandidates } }];
`;

const SPLIT_CODE = String.raw`
// One item per preview photo → the next node downloads each as binary for the vision model.
return $input.first().json.visionCandidates.map((c, i) => ({ json: { candidate: i, url: c.preview } }));
`;

const BUNDLE_CODE = String.raw`
// Put the downloaded photos on ONE item (image_0, image_1, …) so the Image Agent sees them together.
// visionMap[k] = which candidate the k-th attached photo is (failed downloads are skipped).
const ctx = $('Extract page data').first().json;
const binary = {};
const visionMap = [];
$input.all().forEach((item, i) => {
  if (item.binary && item.binary.data) {
    binary['image_' + visionMap.length] = item.binary.data;
    visionMap.push(i);
  }
});
return [{ json: { ...ctx, visionMap, visionCount: visionMap.length }, binary }];
`;

const CLIP = String.raw`
const clip = (s, max) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
};
`;

const COLLECT = CLIP + String.raw`
// Turn this product's agent outputs into one clean result and hand it back to the loop.
const ctx = $('Extract page data').first().json;
const imageOut = ($('Image Agent').first().json || {}).output || {};
const detailOut = ($input.first().json || {}).output || {};

// Map the agent's picks (positions of attached photos) back to full-size URLs.
// "Bundle images" only ran this iteration if there were candidates, so only read it then.
const attached = ctx.visionCandidates.length ? ($('Bundle images').first().json.visionMap || []) : [];
const pick = (k) => (Number.isInteger(k) && k >= 0 && k < attached.length) ? ctx.visionCandidates[attached[k]].full : null;

let images = [...new Set([pick(imageOut.primary_index), ...(Array.isArray(imageOut.gallery_indices) ? imageOut.gallery_indices : []).map(pick)].filter(Boolean))];
let imageSource = 'agent';
if (!images.length && ctx.imageCandidates.length) {          // agent failed or skipped → Amazon's own order
  images = ctx.imageCandidates.slice(0, 5);
  imageSource = 'page-order';
}
const imageStatus = ctx.blocked ? 'blocked' : (images.length ? 'ok' : 'fallback');

const p = ctx.product;
const highlights = (Array.isArray(detailOut.highlights) ? detailOut.highlights : [])
  .map((h) => clip(h, 90)).filter(Boolean).slice(0, 6);

return [{ json: {
  id: ctx.id,
  fingerprint: ctx.fingerprint,
  reason: ctx.reason,
  product: p,
  blocked: ctx.blocked,
  images: images.slice(0, 6),
  imageStatus,
  imageSource: images.length ? imageSource : 'source',
  detail: {
    title: clip(detailOut.title, 70),
    summary: clip(detailOut.summary, 220),
    long_description: String(detailOut.long_description || '').trim().slice(0, 1200),
    highlights,
    // Never leave the meta description empty: fall back to the summary, then your own description.
    seo_description: clip(detailOut.seo_description || detailOut.summary || p.description, 155),
  },
  agentErrors: [($('Image Agent').first().json || {}).error, ($input.first().json || {}).error].filter(Boolean).map(String),
} }];
`;

const BUILD_CODE = HELPERS + String.raw`
// Merge today's results with yesterday's file and your source file → the new data/products.json.
const source = $('Fetch source JSON').first().json;
const prevById = new Map(readPrevious().products.map((p) => [p.id, p]));
const results = new Map($input.all().map((i) => i.json).filter((r) => r && r.id && !r.skip).map((r) => [r.id, r]));
const now = new Date().toISOString();

const products = (source.products || []).map((p, index) => {
  const id = productId(p, index);
  const fp = fingerprint(p);
  const prev = prevById.get(id);
  const r = results.get(id);

  if (r) {
    // Amazon blocked us but we already have good data for this exact product → keep it, retry tomorrow.
    if (r.blocked && prev && prev.source_fingerprint === fp) return Object.assign({}, prev, { image_status: 'blocked' });
    const d = r.detail || {};
    const images = r.images.length ? r.images : (p.image_url ? [p.image_url] : []);
    return {
      id,
      name: p.name,
      title: d.title || p.name,
      category: p.category || 'General',
      description: d.summary || p.description || '',
      long_description: d.long_description || '',
      highlights: d.highlights || [],
      seo_description: d.seo_description || '',
      image_url: images[0] || '',
      images,
      affiliate_link: p.affiliate_link,   // copied verbatim — the AI never touches tracking links
      image_status: r.imageStatus,
      image_source: r.imageSource,
      source_fingerprint: fp,
      enriched_at: now,
    };
  }
  if (prev && prev.source_fingerprint === fp) return prev;
  return {
    id, name: p.name, title: p.name, category: p.category || 'General',
    description: p.description || '', long_description: '', highlights: [], seo_description: '',
    image_url: p.image_url || '', images: p.image_url ? [p.image_url] : [],
    affiliate_link: p.affiliate_link,
    image_status: 'pending', image_source: 'source', source_fingerprint: fp, enriched_at: null,
  };
});

return [{ json: {
  doc: { generated_at: now, source: $('Settings').first().json.sourceFile, products },
  results: [...results.values()].map((r) => ({ id: r.id, name: r.product.name, reason: r.reason, imageStatus: r.imageStatus, agentErrors: r.agentErrors })),
} }];
`;

const COMMIT_CODE = HELPERS + String.raw`
// Decide whether to commit, and write the Telegram summary for both outcomes.
const settings = $('Settings').first().json;
const built = $input.first().json;
const next = built.doc;
const prev = readPrevious();
const changed = JSON.stringify(prev.products) !== JSON.stringify(next.products);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const results = built.results || [];
const count = (f) => results.filter(f).length;
const blocked = results.filter((r) => r.imageStatus === 'blocked');
const errors = results.filter((r) => r.agentErrors && r.agentErrors.length);

const t = $('Should run?').first().json;
const lines = [
  t.trigger === 'push'
    ? '<b>🛍️ ProductsBroth · catalog update</b>\nTriggered by push' + (t.pusher ? ' from ' + esc(t.pusher) : '') + (t.commit ? ': <i>' + esc(t.commit.split('\n')[0].slice(0, 80)) + '</i>' : '')
    : '<b>🛍️ ProductsBroth · daily retry</b>',
  'Products in catalog: ' + next.products.length,
  results.length
    ? 'Enriched today: ' + results.length + ' (' + count((r) => r.reason === 'new') + ' new, ' + count((r) => r.reason === 'changed') + ' changed, ' + count((r) => r.reason === 'retry') + ' retried)'
    : 'Enriched today: 0 (nothing new or changed)',
];
if (results.length) lines.push('Images: ' + count((r) => r.imageStatus === 'ok') + ' ✅ picked · ' + blocked.length + ' ⚠️ blocked by Amazon');
if (blocked.length) lines.push('Kept current image, will retry tomorrow:\n' + blocked.map((r) => '• ' + esc(r.name)).join('\n'));
if (errors.length) lines.push('Agent errors (used fallback text):\n' + errors.map((r) => '• ' + esc(r.name)).join('\n'));
lines.push(changed ? '✅ Site updated: committed ' + esc(settings.outputFile) + ', Netlify is deploying.' : '➖ No changes to publish.');

const out = { changed, summary: lines.join('\n') };
if (changed) {
  const body = {
    message: 'chore(data): refresh products.json (' + next.products.length + ' products) [n8n]',
    content: Buffer.from(JSON.stringify(next, null, 2) + '\n', 'utf8').toString('base64'),
    branch: settings.branch,
  };
  if (prev.sha) body.sha = prev.sha;
  out.body = body;
}
return [{ json: out }];
`;

/* =============================== Agent prompts =============================== */

const IMAGE_SYSTEM = `You are the Image Agent for ProductsBroth, an Amazon affiliate storefront.
You are shown the product photos from the product's Amazon page, attached in order. Refer to them by position: the first attached photo is 0, the second is 1, and so on.

Choose:
- primary_index: the best hero photo for a product listing. The whole product is clearly visible, ideally on a plain or white background, with no text overlays. Never a size chart, infographic, packaging-only shot, or extreme close-up.
- gallery_indices: up to 5 distinct, useful photos in the best display order, starting with primary_index. Skip size charts, near-duplicates and text-heavy infographics unless nothing else exists.

If no photos are attached, return primary_index -1 and an empty gallery_indices.
Only use positions of photos that are actually attached. Respond with JSON only.`;

const IMAGE_PROMPT = `=Product: {{ $json.product.name }}
Category: {{ $json.product.category }}
Photos attached: {{ $json.visionCount || 0 }}`;

const DETAIL_SYSTEM = `You are the Detail Page Agent for ProductsBroth, an Amazon affiliate storefront.
Write clear, trustworthy, conversion-focused copy for a product detail page.

Rules:
- title: clean product title, max 70 characters. Keep brand and product type, drop keyword stuffing.
- summary: 1–2 sentences, max 220 characters. Shown under the title on the landing page.
- long_description: two short paragraphs separated by a blank line, max 120 words total.
- highlights: 4–6 benefit-led bullet points, each max 90 characters.
- seo_description: max 155 characters.
- Use ONLY facts present in the inputs. Never invent materials, sizes, specs, ratings or reviews.
- Never mention prices, discounts, deals, shipping promises, "best", or urgency ("buy now", "limited").
- Never mention commissions or affiliate links. American English.
- All five fields are required and must be non-empty; highlights must contain 4–6 items. Respond with JSON only.`;

const DETAIL_PROMPT = `=Write the detail page content for this product.

Source name: {{ $('Extract page data').first().json.product.name }}
Amazon page title: {{ $('Extract page data').first().json.pageTitle || 'n/a' }}
Category: {{ $('Extract page data').first().json.product.category }}
Existing description: {{ $('Extract page data').first().json.product.description }}
Feature bullets from Amazon (may be empty):
{{ JSON.stringify($('Extract page data').first().json.bullets, null, 2) }}`;

/* =============================== Node helpers =============================== */

const github = (url, extra = {}) => ({
  url,
  authentication: 'predefinedCredentialType',
  nodeCredentialType: 'githubApi',
  sendHeaders: true,
  headerParameters: { parameters: [
    { name: 'Accept', value: extra.accept || 'application/vnd.github+json' },
    { name: 'X-GitHub-Api-Version', value: '2022-11-28' },
  ] },
  ...extra.params,
});

const ifNode = (id, name, position, expression) => ({
  id, name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: `${id}-c`, leftValue: `={{ ${expression} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and',
    },
    options: {},
  },
});

const code = (id, name, position, jsCode) => ({
  id, name, type: 'n8n-nodes-base.code', typeVersion: 2, position, parameters: { jsCode: jsCode.trim() },
});

const model = (id, name, position, temperature) => ({
  id, name, type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', typeVersion: 1.2, position,
  parameters: { model: { __rl: true, mode: 'list', value: MODEL, cachedResultName: MODEL }, options: { temperature } },
  credentials: OPENAI_CRED,
});

// Strict JSON Schema (every field required). A plain example leaves fields optional,
// and the model then sometimes skips highlights / seo_description.
const parser = (id, name, position, schema) => ({
  id, name, type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2, position,
  parameters: { schemaType: 'manual', inputSchema: JSON.stringify(schema, null, 2) },
});

const S = (field) => `={{ $('Settings').first().json.${field} }}`;

/* =============================== Main workflow =============================== */

const Y = 300;      // main row
const LOOP_Y = 80;  // loop row
const nodes = [
  {
    id: 'note-overview', name: 'Overview', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-60, -320],
    parameters: {
      width: 900, height: 330, color: 5,
      content: `## ProductsBroth · catalog update
**Runs when you push a change to amazon-affiliate.json on main** (its own [n8n] commits are ignored), plus a **daily 9:00 retry** for products Amazon blocked.
1. Reads your **amazon-affiliate.json** (exactly as pushed) and the current **data/products.json** from GitHub
2. Only **new / changed / previously blocked** products continue (saves Amazon requests + OpenAI cost)
3. Per product: fetch the Amazon page → **Image Agent** looks at the photos and picks the hero + gallery → **Detail Agent** writes the page copy
4. Commits **data/products.json** only if something changed → Netlify rebuilds pages + sitemap
5. Sends a **Telegram** summary

**Setup:** edit the **Settings** node (Telegram chat ID), attach GitHub / OpenAI / Telegram credentials, set Settings → Timezone, and pick the "Error alert" workflow under Settings → Error workflow.`,
    },
  },
  {
    id: 'push-trigger', name: 'On push to GitHub', type: 'n8n-nodes-base.githubTrigger', typeVersion: 1, position: [-220, Y - 120],
    parameters: {
      authentication: 'accessToken',
      owner: { __rl: true, mode: 'name', value: 'dabaclovis' },
      repository: { __rl: true, mode: 'name', value: 'my-workflow-content' },
      events: ['push'],
      options: {},
    },
    credentials: GITHUB_CRED,
    webhookId: 'c3e9a1b2-4d5f-4a6b-8c7d-9e0f1a2b3c4d',
  },
  {
    id: 'trigger', name: 'Daily 9am (retry)', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [-220, Y + 120],
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 9 * * *' }] } },
  },
  code('settings', 'Settings', [0, Y], SETTINGS_CODE),
  code('should-run', 'Should run?', [220, Y], SHOULD_RUN_CODE),
  {
    id: 'fetch-source', name: 'Fetch source JSON', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [440, Y],
    parameters: github("={{ $('Settings').first().json.api + $('Settings').first().json.sourceFile + '?ref=' + $('Should run?').first().json.ref }}", {
      accept: 'application/vnd.github.raw+json',
      params: { options: { response: { response: { responseFormat: 'json' } } } },
    }),
    credentials: GITHUB_CRED,
  },
  {
    id: 'get-existing', name: 'Get existing products.json', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [660, Y],
    parameters: github(S('outputUrl'), {
      params: { options: { response: { response: { neverError: true, responseFormat: 'json' } } } },
    }),
    credentials: GITHUB_CRED,
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  code('plan', 'Plan enrichment', [880, Y], PLAN_CODE),
  ifNode('if-todo', 'Anything to enrich?', [1100, Y], '$json.skip !== true'),
  {
    id: 'loop', name: 'Loop Over Items', type: 'n8n-nodes-base.splitInBatches', typeVersion: 3, position: [1320, Y],
    parameters: { batchSize: 1, options: {} },
  },
  {
    id: 'fetch-amazon', name: 'Fetch Amazon page', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [1540, LOOP_Y],
    parameters: {
      url: '={{ $json.pageUrl }}',
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'User-Agent', value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
        { name: 'Accept-Language', value: 'en-US,en;q=0.9' },
        { name: 'Accept', value: 'text/html,application/xhtml+xml' },
      ] },
      options: { timeout: 25000, response: { response: { neverError: true, responseFormat: 'text', outputPropertyName: 'html' } } },
    },
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  code('extract', 'Extract page data', [1760, LOOP_Y], EXTRACT_CODE),
  ifNode('if-photos', 'Has photos?', [1980, LOOP_Y], '$json.visionCandidates.length > 0'),
  code('split', 'Split photos', [2200, LOOP_Y - 160], SPLIT_CODE),
  {
    id: 'download', name: 'Download photo', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [2420, LOOP_Y - 160],
    parameters: {
      url: '={{ $json.url }}',
      options: { timeout: 15000, response: { response: { responseFormat: 'file', outputPropertyName: 'data' } } },
    },
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  code('bundle', 'Bundle images', [2640, LOOP_Y - 160], BUNDLE_CODE),
  {
    id: 'image-agent', name: 'Image Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1.7, position: [2860, LOOP_Y],
    parameters: {
      promptType: 'define', text: IMAGE_PROMPT, hasOutputParser: true,
      options: { systemMessage: IMAGE_SYSTEM, passthroughBinaryImages: true },
    },
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  {
    id: 'detail-agent', name: 'Detail Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1.7, position: [3200, LOOP_Y],
    parameters: {
      promptType: 'define', text: DETAIL_PROMPT, hasOutputParser: true,
      options: { systemMessage: DETAIL_SYSTEM, passthroughBinaryImages: false },
    },
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  code('collect', 'Collect result', [3540, LOOP_Y], COLLECT),
  {
    id: 'wait', name: 'Pause 4s', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [3760, LOOP_Y],
    parameters: { amount: 4, unit: 'seconds' },
    webhookId: 'a7f1c2d4-5e6b-4c8d-9f10-2b3c4d5e6f70',
  },
  code('build', 'Build products.json', [1760, Y + 260], BUILD_CODE),
  code('commit', 'Prepare commit', [1980, Y + 260], COMMIT_CODE),
  ifNode('if-changed', 'Data changed?', [2200, Y + 260], '$json.changed'),
  {
    id: 'push', name: 'Push to GitHub', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [2420, Y + 180],
    parameters: github(S('outputPutUrl'), {
      params: { method: 'PUT', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: {} },
    }),
    credentials: GITHUB_CRED,
  },
  {
    id: 'telegram', name: 'Telegram summary', type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: [2640, Y + 260],
    parameters: {
      chatId: S('telegramChatId'),
      text: "={{ $('Prepare commit').first().json.summary }}",
      additionalFields: { parse_mode: 'HTML', appendAttribution: false },
    },
    credentials: TELEGRAM_CRED,
  },
  // AI sub-nodes
  model('image-model', 'OpenAI (vision)', [2800, LOOP_Y + 220], 0),
  parser('image-parser', 'Image picks', [2960, LOOP_Y + 220], {
    type: 'object',
    properties: {
      primary_index: { type: 'integer', description: 'Position of the best hero photo, or -1 if no photos are attached' },
      gallery_indices: { type: 'array', items: { type: 'integer' }, description: 'Up to 5 photo positions in display order, starting with primary_index' },
      notes: { type: 'string', description: 'One short sentence explaining the choice' },
    },
    required: ['primary_index', 'gallery_indices', 'notes'],
  }),
  model('detail-model', 'OpenAI (copy)', [3140, LOOP_Y + 220], 0.4),
  parser('detail-parser', 'Detail copy', [3300, LOOP_Y + 220], {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Clean product title, max 70 characters' },
      summary: { type: 'string', description: '1–2 sentences, max 220 characters' },
      long_description: { type: 'string', description: 'Two short paragraphs separated by a blank line' },
      highlights: { type: 'array', items: { type: 'string' }, description: '4–6 benefit-led bullet points, each max 90 characters' },
      seo_description: { type: 'string', description: 'Meta description, max 155 characters' },
    },
    required: ['title', 'summary', 'long_description', 'highlights', 'seo_description'],
  }),
];

const main = (node, index = 0) => ({ node, type: 'main', index });
const ai = (node, type) => ({ node, type, index: 0 });
const connections = {
  'On push to GitHub': { main: [[main('Settings')]] },
  'Daily 9am (retry)': { main: [[main('Settings')]] },
  'Settings': { main: [[main('Should run?')]] },
  'Should run?': { main: [[main('Fetch source JSON')]] },
  'Fetch source JSON': { main: [[main('Get existing products.json')]] },
  'Get existing products.json': { main: [[main('Plan enrichment')]] },
  'Plan enrichment': { main: [[main('Anything to enrich?')]] },
  'Anything to enrich?': { main: [[main('Loop Over Items')], [main('Build products.json')]] },
  'Loop Over Items': { main: [[main('Build products.json')], [main('Fetch Amazon page')]] }, // 0 = done, 1 = loop
  'Fetch Amazon page': { main: [[main('Extract page data')]] },
  'Extract page data': { main: [[main('Has photos?')]] },
  'Has photos?': { main: [[main('Split photos')], [main('Image Agent')]] },
  'Split photos': { main: [[main('Download photo')]] },
  'Download photo': { main: [[main('Bundle images')]] },
  'Bundle images': { main: [[main('Image Agent')]] },
  'Image Agent': { main: [[main('Detail Agent')]] },
  'Detail Agent': { main: [[main('Collect result')]] },
  'Collect result': { main: [[main('Pause 4s')]] },
  'Pause 4s': { main: [[main('Loop Over Items')]] },
  'Build products.json': { main: [[main('Prepare commit')]] },
  'Prepare commit': { main: [[main('Data changed?')]] },
  'Data changed?': { main: [[main('Push to GitHub')], [main('Telegram summary')]] },
  'Push to GitHub': { main: [[main('Telegram summary')]] },
  'OpenAI (vision)': { ai_languageModel: [[ai('Image Agent', 'ai_languageModel')]] },
  'Image picks': { ai_outputParser: [[ai('Image Agent', 'ai_outputParser')]] },
  'OpenAI (copy)': { ai_languageModel: [[ai('Detail Agent', 'ai_languageModel')]] },
  'Detail copy': { ai_outputParser: [[ai('Detail Agent', 'ai_outputParser')]] },
};

const workflow = {
  name: 'ProductsBroth · Catalog Update',
  nodes,
  connections,
  active: false,
  settings: { executionOrder: 'v1', saveManualExecutions: true, callerPolicy: 'workflowsFromSameOwner' },
  pinData: {},
  meta: { templateCredsSetupCompleted: false },
  tags: [],
};

/* =============================== Error-alert workflow =============================== */

const errorWorkflow = {
  name: 'ProductsBroth · Error alert',
  nodes: [
    {
      id: 'err-note', name: 'About', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-40, -160],
      parameters: { width: 520, height: 140, color: 3, content: '## Error alert\nRuns when the daily refresh crashes. Set your chat ID below, attach the Telegram credential, then select this workflow in the daily workflow under **Settings → Error workflow**.' },
    },
    { id: 'err-trigger', name: 'On workflow error', type: 'n8n-nodes-base.errorTrigger', typeVersion: 1, position: [0, 80], parameters: {} },
    {
      id: 'err-telegram', name: 'Telegram alert', type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: [260, 80],
      parameters: {
        chatId: 'YOUR_TELEGRAM_CHAT_ID',
        text: "=❌ <b>{{ $json.workflow.name }}</b> failed\nNode: {{ $json.execution.lastNodeExecuted || 'unknown' }}\nError: {{ ($json.execution.error && $json.execution.error.message || 'unknown').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }}\n{{ $json.execution.url || '' }}",
        additionalFields: { parse_mode: 'HTML', appendAttribution: false },
      },
      credentials: TELEGRAM_CRED,
    },
  ],
  connections: { 'On workflow error': { main: [[{ node: 'Telegram alert', type: 'main', index: 0 }]] } },
  active: false,
  settings: { executionOrder: 'v1' },
  pinData: {},
  tags: [],
};

const out = (name, data) => {
  const file = fileURLToPath(new URL(`./${name}`, import.meta.url));
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`Wrote n8n/${name} (${data.nodes.length} nodes)`);
};
out('amazon-affiliate-workflow.json', workflow);
out('error-alert-workflow.json', errorWorkflow);
