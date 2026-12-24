# Owner approval and legal risk checklist

**This is informational, not a legal opinion.** The site is designed to reduce foreseeable risk, not guarantee compliance in every jurisdiction. Have a qualified attorney review the public policies, applicable privacy rules, advertising practices, intellectual property and operator details before launching. Do not represent the assistant as a lawyer.

## Before deployment
- [ ] Confirm the operator's actual legal name (individual or business entity), location and required contact details. Brotherfall is a brand; no entity or address was assumed.
- [ ] Have a knowledgeable reviewer check whether other privacy, consumer, children's privacy, cookie consent or accessibility duties apply based on visitor geography, business activities and data flows. An American domain/operator does not exclude other jurisdictions.
- [ ] Verify each official provider source and website link, descriptions, tags and use cases. Initial 12 entries are owner-approved; no third-party asset reproduction or paid reviews.
- [ ] Check trademarks and original branding, including possible confusion and any relevant registrations or vendor brand guidelines. Using a product name to identify a tool may be appropriate, but is not blanket permission for trademark or copyrighted-asset use.
- [ ] Ensure no copied vendor prose, screenshots, ratings, logos, reviews or unsupported comparison/safety claims. Permission, license, attribution, terms or another appropriate legal basis must be documented when needed.
- [ ] Confirm copyright and correction handling; establish a monitored channel. Evaluate whether Section 512 safe harbor is relevant. If relying on it, consult counsel on qualification, designated-agent registration and notice procedures. The draft does not assert safe-harbor status.
- [ ] Confirm no affiliate or advertising program is active initially. If adding one, verify contract/link rules and required disclosures and put clear disclosures near relevant affiliate links. Never pay for an undisclosed endorsement or invent testing.
- [ ] Confirm hosting and contact data practices, data access, retention rule, processing locations, privacy rights handling, no collection of sensitive details, breach response and actual providers.
- [ ] Monitor the approved email mailbox, restrict access, test receiving messages and deletion, and check the email provider terms. Do not use private correspondence to populate the public catalog.
- [ ] Confirm privacy and terms pages reflect actual data practices (no analytics/ads by default). Adding analytics, ad networks, newsletter signup, affiliate redirects or new service providers requires another privacy and disclosure review.
- [ ] Set privacy/legal review flags and contact gates only after the operations are implemented. Public policies should match actual conduct.
- [ ] Verify keyboard navigation, visible focus, contrast, small screens, internal navigation, links and Netlify deployment, and obtain an accessibility review where appropriate.

## Launch gates
Edit site.config.json only after the above review:
- status = "live";
- operatorLegalName = actual legal operator;
- contactEmail = owner-approved monitored email address;
- retentionDaysAfterResolution = positive, documented number of days consistent with practice and applicable duties;
- retentionProcessConfirmed = true only after implementing deletion/retention;
- privacyReviewed, policyReviewed, catalogReviewed, contactEnabled = true only when confirmed;
- affiliateEnabled = false unless authorized and disclosures implemented.
- editorialVersion = current effective policy date.

The catalog must be the actual approved output from the editorial workflow, not research-draft data. Production builds fail on stale/unapproved records. Non-production Netlify deploy contexts remain no-index with contact disabled. Production uses direct email links rather than a message submission form. Verify mailbox delivery separately. Site security headers and crawler controls are generated at build time. Preview robots.txt permits crawling so crawlers can read the noindex rules; it does not advertise the planned sitemap. A no-index meta tag does not prevent public access or guarantee a privacy boundary. Keep Netlify access protection if confidentiality is required. After launch, confirm the production project is public and only non-production deploys are protected; check HTTP 200 at /, /robots.txt, /sitemap.xml and /assets/share-card.png, then submit the sitemap in Search Console.

## Authoritative references (reviewed December 23, 2026)
- FTC, Endorsement Guides Q&A (affiliate disclosures): https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking
- U.S. Copyright Office, what copyright protects: https://www.copyright.gov/help/faq/faq-protect.html
- U.S. Copyright Office, Section 512: https://www.copyright.gov/512/
- U.S. Copyright Office, designated-agent directory/process: https://www.copyright.gov/dmca-directory/
- FTC data minimization and security guide: https://www.ftc.gov/business-guidance/resources/protecting-personal-information-guide-business
- Yahoo privacy policy: https://legal.yahoo.com/us/en/yahoo/privacy/index.html
- Netlify build context: https://docs.netlify.com/build/configure-builds/environment-variables/
- Netlify deploy branches: https://docs.netlify.com/deploy/deploy-overview/
- Netlify privacy notice: https://www.netlify.com/privacy/

These references guide design, not a finding that any particular law does or does not apply.
