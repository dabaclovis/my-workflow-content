# AI Tools discovery — setup and review

The second workflow, `n8n/02-ai-tools-discovery.json`, finds **possible public open-source AI software projects** and sends only pending candidates to a private n8n data table. It is independent of the approved-catalog publisher. It never edits GitHub, opens pull requests, changes the approved manifest, uploads images, calls an LLM, or publishes a listing. It starts inactive, in demo/preview mode.

## Design

Manual test or daily trigger (5:40 AM America/New_York)
→ Configure discovery
→ Demo fixture **or** read the approved manifest from ai-tools-review and search public GitHub repositories once
→ Build private candidates
→ Preview report **or** filter out existing queue IDs and insert pending rows.

The search uses GitHub's documented repository Search API, a single request per run, for the `artificial-intelligence` topic, active public repositories with at least 50 stars and a push in the last 90 days. These are discovery heuristics, not quality ratings. We further screen to organizational, non-fork, non-disabled, non-archived repos, a recognized SPDX license signal and a relevant topic (code, agents, image/video, research, writing, etc.). Results may be incomplete as a coverage strategy: one search page, up to 50 returned results, and at most 8 shortlisted candidates by default. A server-reported incomplete result fails closed rather than queuing partial results. It does not cover all commercial AI products.

## Source authorization and data use

- GitHub's API and acceptable-use terms govern even public data. Before setting `sourceUseConfirmed:true`, the operator must confirm that the intended limited research use is authorized, including geographic, account and commercial restrictions as applicable. Do not assume a public API or a code license grants unrestricted commercial reuse. Stop if terms, permissions or source availability change.
- This workflow uses repository identifiers/links, a small controlled list of topic labels, an apparent code-license identifier and activity dates as private research clues. It does not copy provider descriptions, README text, code, logos, images, reviews or personal profiles into the candidate table. It does not fetch vendor homepages or make requests to candidate URLs. No scraping or unsolicited outreach.
- The official Search API returns additional data (including descriptions and owner metadata) in its response. n8n may retain the raw response in execution history, especially manual/failed runs. Keep the workflow and its table private to authorized editors, restrict access, and delete raw test/failed execution history when no longer needed. Successful scheduled execution data is configured not to be saved; verify settings after import. Keep only useful pending candidate facts, not personal contact information.
- An SPDX license signal is not confirmation that the project is safe, the homepage is official, or the name, content and assets may be published or commercially reused. Review actual project documentation, identity, licenses and terms yourself. Our generated topic-based description is a research orientation, not verified feature copy.
- No paid ads, sponsorship, affiliate tags or hands-on test claims are introduced.

References checked December 24, 2026:
- GitHub REST API search: https://docs.github.com/en/rest/search/search
- GitHub API terms (Section H): https://docs.github.com/en/site-policy/github-terms/github-terms-of-service
- Acceptable use (information usage restrictions): https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies
- Rate limits: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- n8n Data Table rows: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.datatable/rows/
- n8n workflow settings: https://docs.n8n.io/workflows/settings/

## Stage 1 — demo (no external requests, no storage)

1. Import `n8n/02-ai-tools-discovery.json` into n8n Cloud as a separate workflow. Keep it unpublished.
2. Run Manual test on default settings.
3. Open **Review preview report** or **Build private candidates**. Expected: input 7, candidates 2, skipped 5, `canQueue:false`, `canPublish:false`. One duplicate, one catalog match, one archived repo, one unrecognized license signal, one non-tool example are skipped. All fixtures are fictional.

## Stage 2 — live preview

1. Attach your existing repository-limited GitHub Bearer Auth credential to **Fetch approved manifest**. Do not attach the write credential to the public Search API node. Public search is unauthenticated, one request per run. If rate-limited, stop and wait as directed by GitHub; only if necessary configure a separate least-privilege read credential. Do not use token rotation to circumvent rate limits.
2. Read the source terms/restrictions above. If authorized for this purpose, change `mode:"live"`, `sourceUseConfirmed:true`, keep `queueMode:"preview"`.
3. Manually execute the whole workflow. The approved manifest must be complete, valid and approved. Review the report and shortlist. A live run can legitimately return zero candidates. Confirm no GitHub write operations are present.
4. If the approved manifest contains pending records, the workflow stops. Keep pending candidates separate from the approved manifest. If GitHub responds with incomplete results, a non-200 or an unexpected response, troubleshoot rather than bypassing the check.

## Stage 3 — private review table

1. In the same private n8n project create a Data Table named exactly `ai-tools-discovery-queue`.
2. Create the following eight **string** columns (the built-in row ID and dates can stay as they are):

| Column name | Meaning |
| --- | --- |
| candidateKey | Stable GitHub repository ID; used for deduplication |
| title | Repository name, unverified product title |
| sourceUrl | GitHub project link |
| categoryHint | Suggested directory category |
| draftDescription | Original topic-based research note, not approved copy |
| discoveredAt | Discovery day |
| reviewStatus | pending, rejected, reviewed, published (set manually) |
| candidateJson | Full minimized evidence and explicit false approval flags |

3. In **Skip existing queue rows**, select that table and confirm operation **If Row Does Not Exist**; condition: candidateKey Equals `={{ $json.candidateKey }}`.
4. In **Insert pending candidates**, select the same table, operation Insert, manually map all eight named fields from the incoming JSON (or use Map Automatically if supported).
5. Change only `queueMode:"queue"` in the live config; manually execute. Confirm newly inserted records are pending in the private data table. Rerun: matching candidate IDs are skipped; existing editorial decisions are not overwritten. Select the table by name or ID if the imported resource locator is not resolved. Do not overlap manual and scheduled executions (the table check/insert is not a transaction).
6. After live preview and queue tests pass, publish this workflow for daily discovery at 5:40 AM Eastern. The 6:10 AM publisher remains separate and only reads approved records. Do not publish the discovery workflow in preview mode if expecting saved results; preview deliberately does not insert rows.

## Editorial handoff

Workflow 03 now supports the individually approved handoff; see `docs/EDITORIAL-HANDOFF.md`. Add the private String column approvedListingJson and only mark a row reviewed after completing the editorial checks below. The queue still does not approve itself.

- Review private pending rows. Confirm product identity, official source and current facts with the project's own documentation. Avoid copying the research note directly into the public entry; create a useful original description, practical verified use cases and an independent caution.
- Verify any asset/brand rights, URL hosts, pricing terminology and relevant terms. Do not automatically mark source checks, original copy or rights confirmed. Discard unsuitable projects. Do not contact developers automatically. Keep rejection decisions in the table to avoid repeated discovery; remove obsolete pending rows periodically.
- For a genuinely approved listing, prepare a new record following `docs/WORKFLOW.md` and the current `src/data/approved-tools.json` format. Append the reviewed record to the **complete** approved manifest on ai-tools-review without removing existing records. Set verified/approved dates and flags only when actually reviewed; the candidate queue's fields are not a publishable manifest.
- Run the existing editorial publisher in live/stage mode, review the resulting catalog and open the pull request from ai-tools-review to ai-tools. Netlify builds the approved catalog; the discovery workflow never accesses production.

## Tests and limitations

`node tests/verify-discovery.mjs` exercises the imported Code-node JavaScript and branch/operation structure without a URL constructor, network access, extra npm modules or external writes. It tests duplicate/existing catalog filtering, activity and license signals, malformed/error responses, demo/preview queue guards, original research notes and bounded output.

The live GitHub search, n8n Cloud Data Table operations, credentials and schedule must still be tested in your account. The Data Table nodes are configured using the documented n8n operation shapes; imported column metadata may need refreshing in the editor. No live records have been collected or written yet.
