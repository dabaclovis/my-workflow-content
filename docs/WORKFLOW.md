# n8n workflow — editorial publishing

## Design

The automation handles **publication of approved content**, not legal judgment or indiscriminate web scraping.

```text
Owner finds candidate via authorized source or private suggestion
  → record official tool URL + specific supporting source
  → write original factual summary/use cases (AI may assist)
  → manually check facts, rights, trademark use and affiliate permission
  → owner maintains complete approved manifest in ai-tools-review
      ↓
Manual trigger OR daily schedule (6:10 AM America/New_York)
  → Configure workflow (repo pinned, demo/preview or live/stage)
  → demo fixture OR authenticated GitHub GET approved-tools.json
  → Validate & build catalog:
      exact source/vendor host approval, HTTPS URL, original-copy review,
      no third-party assets, valid category/tag, 45-day fact check,
      duplicate and conflict check, approved affiliate hosts if enabled
  → Preview or hold (pending/stale/invalid records => zero writes)
      OR candidate eligible
  → Get existing catalog on ai-tools-review
  → Prepare conditional GitHub commit (schema, SHA, record drop guard)
  → Catalog unchanged? stop / report
      OR Commit catalog → verify commit SHA
  → owner reviews PR ai-tools-review → ai-tools
  → Netlify build, test, regenerate search and sitemap
```

The first 12 source records were checked against official provider pages and approved for launch by the owner on December 23, 2026. Do not mark new or stale records verified without checking the original source again.

## Setup
1. Make sure both branches exist from the initial website source. The owner must review the manifest in the review branch.
2. Import the JSON with n8n's Import from File. It is inactive by default. Check all node versions in your instance.
3. Run **Manual test** in demo + preview. Expect one accepted fictional tool, one duplicate, no writes. Contact submissions and candidate feeds are not connected.
4. Configure a fine-grained GitHub personal access token limited to this repository, with only Contents read/write as required. Create a Bearer Auth credential in n8n and attach it to Fetch approved JSON, Get existing catalog, Commit catalog. Do not paste the token into code, URL or workflow JSON.
5. In Configure workflow, set `sourceMode:"live"`, `writeMode:"preview"`, `sourceRightsConfirmed:true` only after confirming data rights. Source endpoint is pinned to the requested repository and review branch. GitHub GET uses application/vnd.github.raw+json. If private repo authentication or response differs, verify the HTTP response body and status before changing code.
6. Execute preview and inspect report and catalog. If an unapproved, stale, conflicting or malformed record appears, all writes stop.
7. Once satisfied, set `writeMode:"stage"` and manually execute. Confirm the review branch commit—not the production branch. Existing catalog content is compared; unchanged output does not generate a commit. If too many entries disappear (50% drop default), review manually. Conflicting SHA must be reviewed/rerun, never overridden blindly.
8. Review the data diff and open/merge a PR into `ai-tools` only after checking the deployment preview. Sync editorial staging after merge. After two successful live tests, activate the scheduler if desired. Configure a separate n8n error workflow and an alert for a blocked live stage run. No notifications are installed by default.

## Approving a listing
Use a private working review process. Store only final approved source facts in a public Git repository; do not include personal submitter information, private vendor agreements or credentials.

For each draft record, review:
- The tool exists and its official URL and supporting source are correct; their hostnames belong to or are authorized by the provider.
- The short description is your original, accurate summary rather than copied marketing or an unsupported promise. Check each use case and caution.
- No vendor logo, screenshot, article body, protected artwork or quote is included.
- Product name used only as identification; no false affiliation or confusing brand presentation.
- No unverified numeric price, rating, testimonial or claim of hands-on testing.
- Affiliate links only after written program authorization, explicit approval and visible disclosure. Initially disabled; if enabled, update the site config and policies before publishing.

After completing the review, update:
```json
{
  "approved": true,
  "rightsConfirmed": true,
  "details": {
    "verifiedAt": "YYYY-MM-DD",
    "pricingModel": "check provider"
  },
  "review": {
    "status": "approved",
    "reviewedAt": "YYYY-MM-DD",
    "originalCopy": true,
    "vendorSourceVerified": true,
    "assetRights": "none",
    "affiliateApproved": false,
    "sourceHosts": ["official.vendor.example", "docs.vendor.example"]
  }
}
```
This is a partial illustrative block: preserve the rest of the record. Enter the actual calendar dates and the exact hostnames of the official URL and specific source URL. Do not use the sample domains. If you have documented affiliate authorization, enable the flag, `affiliateHosts`, `details.affiliateUrl`, workflow affiliateAllowed and site affiliateEnabled, following provider requirements. The validator supplies a near-link plain-language commission disclosure and sponsored link relation.

Only mark `complete:true` for a complete intended snapshot, not a page of a vendor feed. For safety the workflow refuses an empty catalog. Candidate entries under review belong outside this approved manifest or must be resolved before publishing. A record older than 45 days causes the workflow to hold; that prevents a silent drop but will not magically update an existing deployment. Schedule re-verification and promptly remove outdated/unauthorized listings from the live catalog using a deliberate approved update.

## Candidate discovery (separate workflow)
The separate `n8n/02-ai-tools-discovery.json` workflow supports a private candidate queue from a single official GitHub repository Search API request, after source-use confirmation. It defaults to inactive/demo/preview; see `docs/DISCOVERY.md` for setup. The stable input contract can support additional authorized vendor feeds or licensed API responses in the future. Normalize source ID, canonical link, source date and factual metadata; write original descriptive copy separately; do not copy the vendor's prose. Never treat a public URL, an API key or a search result as permission to republish protected content. Do not pass raw website text to an AI without checking applicable terms and data rights. Avoid automated claims about pricing or commercial-use licenses. Keep pending candidates private until a human approves the manifest.

## Troubleshooting: valid URL rejected in a Code node
If the demo blocks both example.com URLs with “sourceUrl must be an absolute URL”, an older validator may be running in a sandbox without the URL constructor. In the workflow editor, replace the full JavaScript of the Validate & build catalog node with the contents of n8n/validate-and-build-catalog.js, save, and rerun demo/preview. The expected output is one accepted fictional listing, one duplicate and zero blocked. Do not enable additional Node modules or relax the editorial gates. Then test live/preview against the approved manifest.

## What was tested
The included offline Node tests run actual extracted n8n Code nodes with the global URL constructor deliberately unavailable, including demo, approved-source results, pending records, unchanged-catalog detection and stage-only conditional commit generation. The validator uses a strict HTTPS/DNS URL parser that requires no extra modules or changes to the n8n sandbox. URLs with credentials, non-DNS hosts, explicit ports, whitespace or ambiguous dot paths are rejected by design. The owner ran demo, live retrieval and unchanged-catalog staging tests in n8n Cloud on December 24, 2026. All 12 approved records passed; the catalog comparison was unchanged. Actual automated GitHub PUT writes remain untested until a real approved change is available.
