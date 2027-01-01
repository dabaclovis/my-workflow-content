// Generates n8n/amazon-affiliate-workflow.json (import it in n8n: Workflows → Import from file).
// Edit the Code-node sources below, then run:  node n8n/build-workflow.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OWNER = 'dabaclovis';
const REPO = 'my-workflow-content';
const BRANCH = 'main';
const SOURCE_FILE = 'amazon-affiliate.json';
const OUTPUT_FILE = 'data/products.json';
const MODEL = 'gpt-4o-mini'; // cheapest capable OpenAI model
const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents`;

const GITHUB_CRED = { githubApi: { id: 'REPLACE_WITH_YOUR_CREDENTIAL', name: 'GitHub account' } };
const OPENAI_CRED = { openAiApi: { id: 'REPLACE_WITH_YOUR_CREDENTIAL', name: 'OpenAI account' } };

/* ---------------- Code node sources (plain JS, run inside n8n) ---------------- */

// Shared helpers, inlined into each Code node that needs them.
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
  if (!existing.content) return { products: [], sha: null };
  try {
    const doc = JSON.parse(Buffer.from(existing.content, 'base64').toString('utf8'));
    return { products: Array.isArray(doc.products) ? doc.products : [], sha: existing.sha || null };
  } catch (e) { return { products: [], sha: existing.sha || null }; }
};
`;

const PLAN_CODE = HELPERS + String.raw`
// Decide which products need the agents. Unchanged, already-enriched products are skipped,
// so Amazon is only scraped for new/changed items (or ones whose image lookup failed before).
const source = $('Fetch source JSON').first().json;
const prevById = new Map(readPrevious().products.map((p) => [p.id, p]));

const todo = [];
(source.products || []).forEach((p, index) => {
  const id = productId(p, index);
  const fp = fingerprint(p);
  const prev = prevById.get(id);
  const fresh = prev && prev.source_fingerprint === fp && prev.image_status === 'ok';
  if (fresh) return;
  const pageUrl = /^[A-Z0-9]{10}$/.test(id) ? 'https://www.amazon.com/dp/' + id : p.url;
  todo.push({ json: { index, id, fingerprint: fp, pageUrl, product: p } });
});

return todo.length ? todo : [{ json: { skip: true } }];
`;

const EXTRACT_CODE = String.raw`
// Pull only the useful bits out of the Amazon HTML so the agents get a small, clean input.
const planned = $('Plan enrichment').all();

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const strip = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

return $input.all().map((item, i) => {
  const src = planned[i].json;
  const html = typeof item.json.html === 'string' ? item.json.html : '';
  const blocked = html.length < 5000 || /captcha|Robot Check|api-services-support@amazon\.com/i.test(html);

  const images = new Set();
  const add = (u) => { if (u && /^https:\/\/m\.media-amazon\.com\/images\/I\//.test(u)) images.add(u); };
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

  return { json: { ...src, blocked, pageTitle, bullets, imageCandidates: [...images].slice(0, 20) } };
});
`;

const BUILD_CODE = HELPERS + String.raw`
// Merge agent output with the source file + previous data into the final data/products.json.
const source = $('Fetch source JSON').first().json;
const prevById = new Map(readPrevious().products.map((p) => [p.id, p]));
const isHttps = (u) => typeof u === 'string' && /^https:\/\//.test(u);
const now = new Date().toISOString();

const enriched = new Map();
if ($('Extract page data').isExecuted) {
  const pages = $('Extract page data').all();
  const imageOut = $('Image Agent').all();
  const detailOut = $('Detail Agent').all();

  pages.forEach((pageItem, i) => {
    const pg = pageItem.json;
    const p = pg.product;
    const img = (imageOut[i] && imageOut[i].json && imageOut[i].json.output) || {};
    const d = (detailOut[i] && detailOut[i].json && detailOut[i].json.output) || {};

    // Guardrail: only accept image URLs that were actually scraped (no hallucinated links).
    const allowed = new Set([p.image_url, ...pg.imageCandidates]);
    const gallery = [...new Set([img.primary_image, ...(Array.isArray(img.gallery) ? img.gallery : [])])]
      .filter((u) => isHttps(u) && allowed.has(u));
    const status = pg.blocked ? 'blocked' : (gallery.length && pg.imageCandidates.includes(gallery[0]) ? 'ok' : 'fallback');

    enriched.set(pg.id, {
      id: pg.id,
      name: p.name,
      title: (d.title || p.name || '').trim(),
      category: (d.category || p.category || 'General').trim(),
      description: (d.summary || p.description || '').trim(),
      long_description: (d.long_description || '').trim(),
      highlights: Array.isArray(d.highlights) ? d.highlights.map(String).slice(0, 6) : [],
      seo_description: (d.seo_description || '').trim(),
      image_url: gallery[0] || p.image_url || '',
      images: gallery.slice(0, 6),
      url: p.url,
      affiliate_link: p.affiliate_link, // copied verbatim — the AI never touches tracking links
      image_status: status,
      source_fingerprint: pg.fingerprint,
      enriched_at: now,
    });
  });
}

const products = (source.products || []).map((p, index) => {
  const id = productId(p, index);
  const fp = fingerprint(p);
  if (enriched.has(id)) return enriched.get(id);
  const prev = prevById.get(id);
  if (prev && prev.source_fingerprint === fp) return prev;
  return {
    id, name: p.name, title: p.name, category: p.category || 'General',
    description: p.description || '', long_description: '', highlights: [], seo_description: '',
    image_url: p.image_url || '', images: p.image_url ? [p.image_url] : [],
    url: p.url, affiliate_link: p.affiliate_link,
    image_status: 'pending', source_fingerprint: fp, enriched_at: null,
  };
});

return [{ json: { generated_at: now, source: '${SOURCE_FILE}', products } }];
`;

const COMMIT_CODE = HELPERS + String.raw`
// Only commit when product data actually changed — avoids a noisy commit every morning.
const next = $('Build products.json').first().json;
const prev = readPrevious();
if (JSON.stringify(prev.products) === JSON.stringify(next.products)) return [];

const text = JSON.stringify(next, null, 2) + '\n';
const body = {
  message: 'chore(data): refresh products.json (' + next.products.length + ' products) [n8n]',
  content: Buffer.from(text, 'utf8').toString('base64'),
  branch: '${BRANCH}',
};
if (prev.sha) body.sha = prev.sha;
return [{ json: { body } }];
`;

/* ---------------- Agent prompts ---------------- */

const IMAGE_SYSTEM = `You are the Image Agent for an Amazon affiliate storefront.
Your job: choose the best product photos for the website from URLs scraped off the Amazon product page.

Rules:
- Use ONLY URLs that appear in the candidate list or the current image_url. Never invent or edit URLs.
- The same photo often appears at several sizes (same image ID before the first "."). Keep only the largest version (hiRes / _SL1500_ / _UL1500_ beat smaller ones).
- primary_image: the clearest main product shot (usually the first hiRes image).
- gallery: up to 5 distinct photos, primary_image first.
- If the candidate list is empty (page blocked), return the current image_url as primary_image, an empty gallery and status "fallback".
- Respond with JSON only.`;

const IMAGE_PROMPT = `=Product: {{ $json.product.name }}
Current image_url in the source file: {{ $json.product.image_url }}
Amazon page reachable: {{ !$json.blocked }}
Image candidates scraped from the Amazon product page:
{{ JSON.stringify($json.imageCandidates, null, 2) }}`;

const DETAIL_SYSTEM = `You are the Detail Page Agent for an Amazon affiliate storefront called ProductsBroth.
Write clear, trustworthy, conversion-focused copy for a product detail page.

Rules:
- title: clean product title, max 70 characters. Keep brand and product type, drop keyword stuffing.
- summary: 1–2 sentences, max 220 characters. Shown under the title on the landing page.
- long_description: two short paragraphs separated by a blank line, max 120 words total.
- highlights: 4–6 benefit-led bullet points, each max 90 characters.
- seo_description: max 155 characters.
- category: keep the provided category unless it is empty.
- Use ONLY facts present in the inputs. Never invent materials, sizes, specs, ratings or reviews.
- Never mention prices, discounts, deals, shipping promises, "best", or urgency ("buy now", "limited").
- Never mention commissions or affiliate links. American English. Respond with JSON only.`;

const DETAIL_PROMPT = `=Write the detail page content for this product.

Source name: {{ $('Extract page data').item.json.product.name }}
Amazon page title: {{ $('Extract page data').item.json.pageTitle || 'n/a' }}
Category: {{ $('Extract page data').item.json.product.category }}
Existing description: {{ $('Extract page data').item.json.product.description }}
Feature bullets from Amazon (may be empty):
{{ JSON.stringify($('Extract page data').item.json.bullets, null, 2) }}`;

/* ---------------- Nodes ---------------- */

const githubHeaders = (accept) => ({
  sendHeaders: true,
  headerParameters: { parameters: [
    { name: 'Accept', value: accept },
    { name: 'X-GitHub-Api-Version', value: '2022-11-28' },
  ] },
});

let x = 0;
const at = (y = 300) => [(x += 240), y];

const nodes = [
  {
    id: 'note-overview', name: 'Overview', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [0, -40],
    parameters: {
      width: 760, height: 260, color: 5,
      content: `## Amazon affiliate storefront: daily refresh
**Every day at 9:00** this workflow:
1. Reads \`${SOURCE_FILE}\` from \`${OWNER}/${REPO}\` (${BRANCH})
2. Skips products that are already enriched and unchanged
3. **Image Agent**: picks the best hi-res photos from the Amazon product page
4. **Detail Agent**: writes the detail-page copy (title, summary, highlights)
5. Pushes \`${OUTPUT_FILE}\` to GitHub. Netlify redeploys and the site picks it up.

Setup: attach your **GitHub** (repo scope) and **OpenAI** credentials, then set the workflow timezone in Settings.`,
    },
  },
  {
    id: 'trigger', name: 'Every day at 9am', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: at(),
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 9 * * *' }] } },
  },
  {
    id: 'fetch-source', name: 'Fetch source JSON', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: at(),
    parameters: {
      url: `${API}/${SOURCE_FILE}?ref=${BRANCH}`,
      authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      ...githubHeaders('application/vnd.github.raw+json'),
      options: { response: { response: { responseFormat: 'json' } } },
    },
    credentials: GITHUB_CRED,
  },
  {
    id: 'get-existing', name: 'Get existing products.json', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: at(),
    parameters: {
      url: `${API}/${OUTPUT_FILE}?ref=${BRANCH}`,
      authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      ...githubHeaders('application/vnd.github+json'),
      options: { response: { response: { neverError: true, responseFormat: 'json' } } },
    },
    credentials: GITHUB_CRED,
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  {
    id: 'plan', name: 'Plan enrichment', type: 'n8n-nodes-base.code', typeVersion: 2, position: at(),
    parameters: { jsCode: PLAN_CODE.trim() },
  },
  {
    id: 'if-todo', name: 'Anything to enrich?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: at(),
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
        conditions: [{
          id: 'skip-check', leftValue: '={{ $json.skip === true }}', rightValue: '',
          operator: { type: 'boolean', operation: 'false', singleValue: true },
        }],
        combinator: 'and',
      },
      options: {},
    },
  },
  {
    id: 'fetch-amazon', name: 'Fetch Amazon page', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: at(200),
    parameters: {
      url: '={{ $json.pageUrl }}',
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'User-Agent', value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
        { name: 'Accept-Language', value: 'en-US,en;q=0.9' },
        { name: 'Accept', value: 'text/html,application/xhtml+xml' },
      ] },
      options: {
        batching: { batch: { batchSize: 1, batchInterval: 4000 } },
        timeout: 20000,
        response: { response: { neverError: true, responseFormat: 'text', outputPropertyName: 'html' } },
      },
    },
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  },
  {
    id: 'extract', name: 'Extract page data', type: 'n8n-nodes-base.code', typeVersion: 2, position: at(200),
    parameters: { jsCode: EXTRACT_CODE.trim() },
  },
  {
    id: 'image-agent', name: 'Image Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1.7, position: at(200),
    parameters: { promptType: 'define', text: IMAGE_PROMPT, hasOutputParser: true, options: { systemMessage: IMAGE_SYSTEM } },
    onError: 'continueRegularOutput',
  },
  {
    id: 'detail-agent', name: 'Detail Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1.7, position: at(200),
    parameters: { promptType: 'define', text: DETAIL_PROMPT, hasOutputParser: true, options: { systemMessage: DETAIL_SYSTEM } },
    onError: 'continueRegularOutput',
  },
  {
    id: 'build', name: 'Build products.json', type: 'n8n-nodes-base.code', typeVersion: 2, position: at(),
    parameters: { jsCode: BUILD_CODE.trim() },
  },
  {
    id: 'commit', name: 'Prepare commit', type: 'n8n-nodes-base.code', typeVersion: 2, position: at(),
    parameters: { jsCode: COMMIT_CODE.trim() },
  },
  {
    id: 'push', name: 'Push to GitHub', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: at(),
    parameters: {
      method: 'PUT',
      url: `${API}/${OUTPUT_FILE}`,
      authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi',
      ...githubHeaders('application/vnd.github+json'),
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}',
      options: {},
    },
    credentials: GITHUB_CRED,
  },
  // AI sub-nodes
  {
    id: 'image-model', name: 'OpenAI (Image)', type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', typeVersion: 1.2, position: [1920, 520],
    parameters: { model: { __rl: true, mode: 'list', value: MODEL, cachedResultName: MODEL }, options: { temperature: 0 } },
    credentials: OPENAI_CRED,
  },
  {
    id: 'image-parser', name: 'Image JSON', type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2, position: [2080, 520],
    parameters: { jsonSchemaExample: JSON.stringify({
      primary_image: 'https://m.media-amazon.com/images/I/71abcdefgh._AC_SL1500_.jpg',
      gallery: ['https://m.media-amazon.com/images/I/71abcdefgh._AC_SL1500_.jpg'],
      status: 'ok',
      notes: 'Picked the largest hiRes variant.',
    }, null, 2) },
  },
  {
    id: 'detail-model', name: 'OpenAI (Detail)', type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', typeVersion: 1.2, position: [2160, 520],
    parameters: { model: { __rl: true, mode: 'list', value: MODEL, cachedResultName: MODEL }, options: { temperature: 0.4 } },
    credentials: OPENAI_CRED,
  },
  {
    id: 'detail-parser', name: 'Detail JSON', type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2, position: [2320, 520],
    parameters: { jsonSchemaExample: JSON.stringify({
      title: 'Short clean product title',
      summary: 'One or two sentence summary for the landing page.',
      long_description: 'First paragraph.\n\nSecond paragraph.',
      highlights: ['Benefit one', 'Benefit two', 'Benefit three', 'Benefit four'],
      seo_description: 'Meta description under 155 characters.',
      category: 'Clothing',
    }, null, 2) },
  },
];

// Spread the AI sub-nodes under their agents.
const pos = Object.fromEntries(nodes.map((n) => [n.name, n.position]));
const under = (name, agent, dx) => { nodes.find((n) => n.name === name).position = [pos[agent][0] + dx, 440]; };
under('OpenAI (Image)', 'Image Agent', -60); under('Image JSON', 'Image Agent', 100);
under('OpenAI (Detail)', 'Detail Agent', -60); under('Detail JSON', 'Detail Agent', 100);
// Move the "skip" path below so the graph reads cleanly.
nodes.find((n) => n.name === 'Build products.json').position[1] = 300;

const main = (to, index = 0) => ({ node: to, type: 'main', index });
const connections = {
  'Every day at 9am': { main: [[main('Fetch source JSON')]] },
  'Fetch source JSON': { main: [[main('Get existing products.json')]] },
  'Get existing products.json': { main: [[main('Plan enrichment')]] },
  'Plan enrichment': { main: [[main('Anything to enrich?')]] },
  'Anything to enrich?': { main: [[main('Fetch Amazon page')], [main('Build products.json')]] },
  'Fetch Amazon page': { main: [[main('Extract page data')]] },
  'Extract page data': { main: [[main('Image Agent')]] },
  'Image Agent': { main: [[main('Detail Agent')]] },
  'Detail Agent': { main: [[main('Build products.json')]] },
  'Build products.json': { main: [[main('Prepare commit')]] },
  'Prepare commit': { main: [[main('Push to GitHub')]] },
  'OpenAI (Image)': { ai_languageModel: [[{ node: 'Image Agent', type: 'ai_languageModel', index: 0 }]] },
  'Image JSON': { ai_outputParser: [[{ node: 'Image Agent', type: 'ai_outputParser', index: 0 }]] },
  'OpenAI (Detail)': { ai_languageModel: [[{ node: 'Detail Agent', type: 'ai_languageModel', index: 0 }]] },
  'Detail JSON': { ai_outputParser: [[{ node: 'Detail Agent', type: 'ai_outputParser', index: 0 }]] },
};

const workflow = {
  name: 'Amazon Affiliate Storefront: Daily Refresh',
  nodes,
  connections,
  active: false,
  settings: { executionOrder: 'v1', saveManualExecutions: true },
  pinData: {},
  meta: { templateCredsSetupCompleted: false },
  tags: [],
};

const out = fileURLToPath(new URL('./amazon-affiliate-workflow.json', import.meta.url));
writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log(`Wrote ${out} (${nodes.length} nodes)`);
