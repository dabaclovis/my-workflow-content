# BizLaunch Hub — optimized review package

A lightweight, static resource hub with searchable business guides, five proposed template concepts and a software catalog. Original supplied site redesigned without adding third-party tracking or dependencies.

## Preview

Open `BizLaunch-Hub-Preview.html` locally. This standalone file includes the full page, inline CSS, JavaScript, inline guide/policy details and a text checklist download. No server is required.

## Deploy to Netlify

1. Configure the site and domain in `site.config.json`. The original `https://bizlaunchhub.netlify.app` is retained as a placeholder until ownership and domain are verified.
2. Run `python3 scripts/build.py`. Preview output is `public/`, and the standalone HTML is regenerated.
3. For Git deployment, configure `python3 scripts/build.py` as the build command and `public` as the publish directory. For a manual Netlify upload, upload the generated **public folder**, not the source root.
4. Use a dedicated review branch, verify deployed site on desktop and mobile, and approve content/policies before turning `launchApproved` true. For a manual production build, explicitly set `CONTEXT=production` after confirming approval. Review builds use noindex and an empty XML sitemap. An approved Netlify production-context build generates the nine real canonical routes in the XML sitemap, excluding the 404 page and hash fragments.

## n8n

`n8n/bizlaunch-hub-workflow.json` imports a manual/scheduled Google Sheets review flow. Configure the Google Sheets credential, spreadsheet ID and sheet name. Required columns: `name`, `category`, `desc`, `url`, `approved`; optional `affiliate` (true/yes only when confirmed). Valid categories are Launch & Ops, Marketing & Content, Sales & Finance. Use only accurate original descriptions and verified provider links. The flow checks rows, reports blocked/duplicate entries and returns the catalog; it deliberately does not write to GitHub. After verifying the report, put the full catalog array in `data/catalog.json` on the review branch; the build regenerates pages. Do not replace a working catalog with an incomplete or empty result. Configure a safe authenticated branch-writing workflow only once the repository and branch are agreed.

## Scope and launch requirements

- Pricing and products are concepts supplied in the original source; no digital assets were attached. The proposed prices are preserved and clearly labeled. There is no checkout or order fulfillment.
- The site's contact email uses mailto, not an unconfigured form. The free checklist downloads directly; no email is collected or newsletter is promised.
- The original standard provider links remain ordinary external links. Mark a row affiliate only after confirming the actual affiliate relationship and compliant destination.
- The content is general educational guidance, not tax/legal/accounting advice. Policy pages describe this version; verify them against actual operations and applicable rules before launch.
- Original brand mark, typographic template covers, PNG favicon/social card, responsive CSS and lightweight vanilla JS. No third-party image or library is required.

## Local testing

```sh
python3 -m unittest discover -s tests -v
python3 scripts/build.py
node --test tests/interactive.test.cjs
node --check assets/app.js
python3 -m http.server 8080 --directory public
```

## Daily 7:30 AM content automation

The dedicated branch is `bizlaunch-hub-review`; future production branch must be set separately. Import **n8n/BizLaunch-Hub-Daily-Content.json**. Do not import the old Google Sheets review flow for the daily scheduler (it remains available for optional manual tool-list review).

- Schedule: `0 30 7 * * *`; workflow timezone `America/New_York` (7:30 AM local Eastern, including DST).
- The starter queue includes 30 original downloadable CSV templates, 30 tutorials, and 30 distinct provider candidates. No AI API or image generator is required. Tool descriptions are preliminary editorial copy; visit each provider and verify accuracy before approving.
- Manual test: leave sourceMode=demo, writeMode=preview in Configure workflow; run Manual test. It returns the first candidate with no writes, without credentials.
- Configure a GitHub Header Auth credential: header name `Authorization`, value `Bearer <fine-grained token>`. Limit the token to the named repository with Contents read/write only. Assign it to Read queue, Read daily content, Read existing guides, Read existing tools, and Commit daily content. The provider check is unauthenticated; never attach the GitHub token to it.
- Live preview: set sourceMode=live, writeMode=preview, execute Manual test. It checks the GitHub files and probes the provider URL, with redirects disabled. A successful HTTP response is only a reachability signal, not a statement of product identity, factual accuracy, or rights.
- Stage: after the successful live preview set writeMode=stage. Manual execution stages today's batch; a rerun on the same Eastern calendar date is a no-op. Save and publish/activate the workflow. The schedule will stage one batch per morning, subject to checks. The GitHub Contents API commits all three items together to data/daily-content.json, using the previous file SHA to prevent overwriting concurrent edits. If a SHA conflict occurs, rerun after checking the latest version. No commit is made if a provider request or validation fails.
- The review website shows pending batches, free CSV downloads, searchable guides and tools. Only approved daily batches appear in Netlify production context. Editor must review original descriptions, actual tool identity, source permissions, tutorial accuracy and download contents. Set reviewStatus=approved, reviewedAt=YYYY-MM-DD for the batch; merge only into the eventual dedicated production branch with the correct domain. Never merge into main or the other niche branches. Production indexing remains disabled until launchApproved is true.
- After 30 batches, the workflow reports queue-exhausted and does not repeat or overwrite content. To extend, add distinct curated batches to data/daily-queue.json and update the provider URL allowlist in the Select and validate daily batch node (regenerate JSON using scripts/make_daily_workflow.py). Keep keys and IDs unique across the ledger; avoid running scripts/make_queue.py against an expanded queue, because that script regenerates the starter set. Rotate new content in before the queue runs low. The maximum daily ledger is 500 batches; archive or extend capacity after reviewing file size and site pagination.
- No payments are taken; the existing five paid concepts still have proposed pricing. New daily templates are free CSV downloads.

Test suite: `python3 -m unittest discover -s tests -v` and `node --test tests/*.test.cjs`. Tests exercise all 30 simulated days, same-day idempotence, stage branch guard, invalid provider/formula, review visibility, downloadable CSV safety, and the previous site functionality. Actual live n8n execution and Netlify deployment remain to be tested from your accounts.
