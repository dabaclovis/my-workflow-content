# Workflow 03: private editorial approval and staging

The workflow `n8n/03-ai-tools-editorial-handoff.json` bridges discovery and the existing approved catalog publisher. It starts inactive, demo/preview, with no external calls or writes. It cannot publish to production and cannot approve a discovered project on its own. The owner has to review each candidate individually.

## What it does

1. Read only private queue rows marked `reviewed` (up to 10 per execution).
2. Read the current complete approved-tools.json and file SHA from `ai-tools-review`.
3. Validate the actual reviewer-supplied listing in `approvedListingJson` using the same editorial policy as workflow 01. It requires an original factual description, exact GitHub candidate source URL, confirmed official URL, verified use cases, source hosts, current fact-check dates, individual rights and editorial attestations, no vendor logos/screenshots, and no affiliate links. A placeholder or unapproved/stale/conflicting listing blocks the entire batch.
4. Append only newly approved records. Preserve prior records. An exact match is already staged; a changed existing listing must be reviewed manually rather than overwritten. The complete combined manifest is validated again.
5. In live/stage mode only, send a conditional GitHub Contents API update with the current file SHA. No force override, no production branch writes. A failed request does not mark any row staged.
6. Mark each matching reviewed row `staged` after confirmed commit or exact already-staged match. Match candidate key, existing reviewed status, and exact approval JSON so another editorial decision is not overwritten. If a table update fails after GitHub commit, rerun: the exact existing listing is recognized and the status update can be retried without another commit.
7. Workflow 01 then generates the public catalog on the review branch. Review changes and merge the pull request into `ai-tools` to let Netlify publish.

The source handoff workflow never publishes directly, makes no claims based solely on discovery topics, and has no LLM or image generation calls. Automated validation checks the status fields and format, not whether a human really reviewed facts or owns rights.

## One-time table setup

In your existing private data table `ai-tools-discovery-queue`, add one new **String** column exactly named `approvedListingJson`. Keep the eight existing columns from workflow 02. The original `candidateJson` always remains pending with `approved:false` and `rightsConfirmed:false`; it is provenance, not an approval record.

Use these row states:
- pending: pending research, no staging eligibility.
- rejected: unsuitable candidate; preserve its key to avoid re-discovery.
- reviewed: individually reviewed complete approvedListingJson ready for handoff.
- staged: source manifest already contains the approved entry; not yet public.
- published: optional manual status after verifying the production merge and deployment.

Do not change an approval row or run overlapping handoffs during a stage execution. GitHub SHA checks protect against concurrent file edits; the Data Table and GitHub are not a shared transaction. Keep the table private, restrict editing to authorized editors, and retain only required review data.

## Approve a real candidate

A GitHub Search result is a research lead, not verified product copy. Review the repository and official provider documentation. Confirm eligibility, current functionality, project identity, official URL, code/license restrictions, trademark/source use, and whether the intended directory use is permitted. Do not copy descriptions, README text, graphics or third-party assets; write original informational text and independent caveats. Do not invent pricing, ratings or testing claims.

Use `n8n/approved-listing-template.json` as the full record structure. It is **intentionally unapproved** and contains placeholders. Fill the actual verified factual content. The reviewed sourceUrl must be the same GitHub project link listed in the queue. Use exact official URL, real verification and review dates (YYYY-MM-DD, fact check no older than 45 days), valid category, and both actual URL hostnames in review.sourceHosts. PricingModel must be "check provider". The supported categories are:
- Assistants & research
- Design & images
- Coding
- Writing & productivity
- Video & media
- Automation

Only after completing checks, manually set:
- approved = true
- rightsConfirmed = true
- review.status = "approved"
- review.originalCopy = true
- review.vendorSourceVerified = true
- review.assetRights = "none"
- review.affiliateApproved = false

Put the resulting **complete JSON object as text** into that candidate row's approvedListingJson field. Then change that row's reviewStatus to reviewed. A research note, a license signal, a general workflow approval, or a pending row alone cannot approve the project. For a rejected candidate leave approval blank and mark rejected.

## Setup and test

1. Import `n8n/03-ai-tools-editorial-handoff.json` into n8n Cloud as a separate workflow. Leave inactive.
2. Default demo/preview: manually execute. In **Preview or hold**, expect reviewedRows 2, existingCount 1, proposedCount 2, one append, one identical already-staged example, zero blocked, canStage false, canPublish false. All data is fictional.
3. Select your existing private table in **Get reviewed rows** and **Mark reviewed rows staged**. The Get operation filters reviewStatus Equals reviewed, limit 10. The Update operation has three matching conditions: candidateKey equals incoming key, reviewStatus equals reviewed, approvedListingJson equals incoming exact text. Map only reviewStatus to staged. Never use Upsert for the latter. Refresh imported node columns if n8n requests it.
4. Attach your existing repository-limited GitHub Bearer Auth credential to **Get approved manifest with SHA** and **Commit approved manifest**. Never put credentials in the Code nodes.
5. In Configure handoff, set mode live and writeMode preview. Until a genuinely reviewed row exists, **No reviewed rows** is the correct output.
6. Review one real candidate according to the checklist. Execute live/preview: expect it to propose an append, no blocked records, canStage false, no writes. Inspect the exact proposed ID and title. If records are stale or conflicting, stop; never bypass validation.
7. Only after confirming the individual review process, set ownerReviewConfirmed true and writeMode stage. Run manually once, confirm the actual GitHub commit on ai-tools-review and the table row's status staged. On repeat, no new write should occur for an exact existing entry.
8. Run workflow 01 (live/stage) and confirm the catalog was generated. Review its diff before merging the review branch into the production branch. Production deployment happens only after the reviewed merge.
9. After testing, publish the handoff workflow if desired. Default schedule: 6:00 AM Eastern daily, after discovery at 5:40 and before existing publisher at 6:10. Human approvals may be made on any day. The schedules are independent, not an orchestrated dependency; if a job fails or overlaps, do not bypass checks, rerun the affected stage manually.

## Credentials, retention and tests

GitHub Contents API uses the base64 encoded file content and SHA for existing files. We do not create a missing approved manifest or override a conflict. The n8n Data Table Update operation modifies only matching reviewed rows; no pending rows are changed. Keep actual credentials and private review notes out of the public approved manifest. Successful scheduled execution storage is disabled to reduce retained review data; review failed/manual execution history and delete when no longer needed.

- GitHub contents documentation: https://docs.github.com/en/rest/repos/contents
- n8n Data Table rows: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.datatable/rows/

`node tests/verify-handoff.mjs` tests the actual generated Code nodes in a sandbox without URL global, demo and stage gates, exact append/idempotence, invalid approvals and conflicts, current SHA, failed commit and status-update guards. Live n8n Data Table reads/updates and GitHub writes have not yet been tested for workflow 03. No real candidate has been approved by this implementation.
