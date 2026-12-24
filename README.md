# Brotherfall AI Tools
**Static directory — aitools.brotherfall.com**

A dependency-free Node static site generator designed for Netlify. It contains original source-based text for 12 AI tools, six category pages, a searchable directory, individual tool profiles, an about/contact experience, and separately navigable information and policy pages. The production configuration is approved for launch, with direct email contact and indexable pages. Netlify review deployments keep contact disabled and no-index metadata. The source is configured for the dedicated Netlify domain. Preview mode is not a guarantee of private access.

## Review the site
- Open the companion **Brotherfall-AI-Tools-Preview.html** in a modern browser. It is standalone and contains all pages and client-side search, with no service requests if opened as a local file.
- Or run `npm run build` (Node 20+, no npm install required) and `npm run preview`. Open http://localhost:8080. This serves the actual multi-page static build. For a non-submitting, no-index build, run `CONTEXT=deploy-preview npm run build`.
- `npm test` checks the built pages and catalog policies. Run after building.
- The optional browser smoke script needs Playwright and a working Chromium binary; it is not required by Netlify.

## Directory routes (generated)
| Route | Purpose |
|---|---|
| / | Homepage: search, category shortcuts, tools |
| /directory/ | Search, filter, sort all tool cards |
| /categories/ | Browse category links |
| /categories/{research,design,coding,writing,media,automation}/ | Six category pages |
| /tools/{slug}/ | Source-based tool profiles (12 at initial build) |
| /about/ | Purpose and independence |
| /contact/ | Suggestions, corrections, rights and privacy contact |
| /contact/thanks/ | Former contact confirmation route; no messages received (no-index) |
| /privacy/ | Privacy notice |
| /terms/ | Usage terms |
| /editorial-policy/ | Content standards and sources |
| /affiliate-disclosure/ | Referral / sponsorship policy |
| /copyright/ | Copyright, trademark and correction reporting |
| /sitemap/ | Human-readable site map |
| /sitemap.xml | Machine-readable sitemap |
| /robots.txt | Search crawler rules (preview retains noindex; sitemap advertised at launch) |
| /search-index.json | Client-side search index |
| /404.html | Custom error page |

The search operates on rendered tool cards with a small JSON search index. It fetches the static index when served over HTTP and uses embedded fallback data. It does not send searches to an external search vendor. The home search passes its term in a directory URL query parameter; this may appear in browser history and ordinary hosting logs.

The UI uses an original CSS geometric mark, locally generated PNG favicon, original monogram tiles (no third-party logos), accessible labels, semantic HTML, local fonts and responsive CSS. There are no remote scripts, ad trackers or analytics.

## Repository and deployment
Requested repository: https://github.com/dabaclovis/my-workflow-content.git

Isolated branches:
- `ai-tools` — dedicated production branch configured in the site's Netlify project.
- `ai-tools-review` — editorial staging branch; only branch the n8n publisher may update.
- Other subdomain branches remain untouched. No branch should be force-pushed or overwritten.

Both dedicated branches exist. Preserve the other branches; review deployments must remain separate from the production domain.

In Netlify:
1. Create a dedicated site from the existing GitHub repository, choose production branch `ai-tools`. Do not replace another subdomain's site.
2. Set base directory to the site root (empty if the branch root is used), build command `node scripts/build.mjs && node tests/verify.mjs`, and publish directory `dist`. These are already present in netlify.toml.
3. Deploy preview and inspect build logs, links, desktop/mobile, and no-index settings.
4. After reviewing legal/copyright/privacy requirements and approving the tool catalog, set the launch gates in site.config.json and rebuild. See docs/LAUNCH-CHECKLIST.md.
5. The approved contact channel is direct email, not Netlify Forms. Monitor the published mailbox, verify email delivery and implement the confirmed 90-day retention schedule for resolved routine inquiries.
6. Add custom domain `aitools.brotherfall.com` only to this Netlify site. Follow the exact DNS records Netlify supplies for your domain (do not guess the target or replace the parent site's DNS records). Wait for DNS/HTTPS verification.
7. Set up Search Console and submit the sitemap after production no-index is lifted and all public endpoints return HTTP 200. Monitor freshness and broken links.

A dedicated Netlify site can build from the production branch without affecting deployments of other branches. The review branch may have a separate protected branch preview if desired. It should not be configured as the production URL. Preview/no-index is not access control: keep a preview private or protect it in Netlify if confidentiality is required.

## Source workflow
Import `n8n/01-ai-tools-editorial-publisher.json`. Start with demo / preview; it reads a fictional record, verifies duplicate handling and performs no external writes.

Actual input: `src/data/approved-tools.json` on `ai-tools-review`. The initial 12 entries have been verified and approved by the owner. Review and approve all future changes manually using docs/WORKFLOW.md. The n8n workflow fetches the manifest through GitHub's REST Contents endpoint, verifies the entry-level review/rights/freshness flags, produces `src/data/catalogs/ai-tools.json`, and writes only to the review branch after confirming the file changed and its SHA. An operator merges approved content into the production branch via a reviewed pull request. Direct production writes are not supported.

The source and catalog are separate. Do not run a workflow that scrapes vendor websites, blindly copies text, adds unlicensed images, or auto-approves source candidates. Contact suggestions go to a private review queue, not into a public catalog. Source discovery/adapters for new authorized provider feeds can be added once source permissions are confirmed.

## Candidate discovery

The separate `n8n/02-ai-tools-discovery.json` workflow finds potential public AI software projects via the documented GitHub repository Search API, screens and deduplicates them, then optionally inserts pending records into a private n8n Data Table. It is inactive by default and never modifies GitHub. See `docs/DISCOVERY.md`.

## Editorial approval handoff

The separate `n8n/03-ai-tools-editorial-handoff.json` workflow validates individually reviewed rows from the private discovery queue and conditionally appends approved records to the review-branch source manifest. No direct production publishing; see `docs/EDITORIAL-HANDOFF.md`.

## Project files
`src/data/approved-tools.json`: approved source manifest.
`src/data/catalogs/ai-tools.json`: generated public catalog.
`src/assets/`: CSS, browser search JS and brand favicon.
`scripts/pages.mjs`: reusable page templates and policy text.
`scripts/catalog-policy.mjs`: shared editorial gate.
`scripts/build.mjs`: creates dist/ and optional self-contained HTML artifact.
`n8n/`: import JSON (inactive by default).
`docs/`: workflow setup, legal/launch checklist, source references.
`tests/`: static integrity and mocked n8n Code-node tests.

No real API keys, private inquiry records, affiliate credentials, or vendor graphics are included. The owner explicitly approved the publication of the operator name and contact address. Do not commit other personal information or secrets. Actual email delivery and n8n integration require separate verification. Search indexing is not guaranteed and may take time.
