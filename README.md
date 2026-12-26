# Brotherfall Deals

Independent Amazon affiliate shopping directory for https://deals.brotherfall.com.

## Build and preview

Requires Node.js 22 or later; no runtime dependencies.

```sh
npm test
npm run build
npm run preview
```

Open http://localhost:8080. Netlify runs tests and builds to **dist/** (the old root index.html is superseded by the generated static pages). No external API is required at runtime. Product pages are server-free, searchable HTML; filters run locally.

## Branches & n8n

- Production: `affiliate-site` (Netlify production branch).
- Editorial stage: `affiliate-site-review`. n8n should write only here, using the existing path `src/data/catalogs/affiliate-products.json`.
- The workflow must use live, stage mode and explicit owner approval only after checking the reviewed sheet rows. Do not publish demo data.
- Catalog schema v1 mirrors the existing workflow: unique ASIN, id `amazon::ASIN`, slug `amazon-asin`, verified title/description, category and tags, affiliate URL with the configured tracking tag, verification date. An optional image object must include matching eligible source metadata, commercial reuse license and credit. The build checks shape, not legal permission or product identity; the editor must verify both. The current n8n workflow itself may require images.
- The seed catalog is empty. Do not merge this branch into production until approved products have been staged and the owner approves the new site and policies. Current production remains untouched.
- Once the catalog and site policies are approved, change `launchApproved` in `site.config.json` to true and merge ONLY after tests and review. Indexing is enabled only on Netlify's production context, on the configured production branch, with at least one approved listing. Preview pages use noindex and an empty sitemap; a production launch with zero records fails the build.

## Policy / maintenance

Use original, factual descriptions. No copied retailer copy, price/rating claims, promotional savings claims, or unlicensed product images. Confirm product identity and reuse rights manually; a candidate license alone does not establish permission. For supported sources, both image and source URLs, credit and license are stored with each approved image. Do not use Amazon image CDN URLs as freely reusable images. If photo rights are unclear, omit the photo; the renderer supports text-only cards.

The site contains About, Contact, Privacy, Affiliate Disclosure, Editorial & Copyright Policy and Terms pages. The operator's approved contact is published, using an email link rather than a form. No first-party tracking scripts or checkout are included. Review policy accuracy before launch; update it if hosting, tracking or data handling changes.
