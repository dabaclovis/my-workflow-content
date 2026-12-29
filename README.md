# BizLaunch Hub: smallbiz.brotherfall.com

A static site with open federal grants for small businesses, plus free guides, templates and tools. The `smallbiz` branch is the live branch. It started as a copy of the design and guides on `bizlaunch-hub-review`, which stays unchanged.

## How it works

`python3 scripts/build.py` reads the files below and writes the finished site to `dist/`. It needs Python 3 and nothing else.

| Path | What it holds |
|---|---|
| `content/<slug>.md` | One grant page, served at `/<slug>/` |
| `public/files/` | Downloads, served at `/files/` |
| `data/guides.json`, `templates.json`, `tools.json`, `checklist.json` | Everything else on the home page |
| `site.config.json` | Name, address, contact email and launch switch |

## Grant page format

Every value between the `---` lines is JSON: text in quotes, numbers without quotes, or `null`.

```
---
type: "grant"
title: "Name of the grant"
summary: "One or two plain sentences."
agency: "Agency name"
opportunity_number: "ABC-123"
award_floor: null
award_ceiling: 50000
posted_on: "2026-12-01"
closes_on: "2027-03-31"
topics: ["Energy"]
source_url: "https://www.grants.gov/search-results-detail/123456"
last_checked: "2026-12-29"
---
## Who can apply

- Text with **bold** or [a link](https://example.com)
```

`opportunity_number`, `award_floor`, `award_ceiling`, `posted_on` and `topics` are optional. The page text can use `##` and `###` headings, paragraphs, and bullet or numbered lists. HTML is shown as plain text, and only `https` links work.

A mistake in a page stops the build with a message that names the file, so a broken page can't replace the live site.

The visitor's browser compares `closes_on` with today's date in US Eastern time. A closed grant is marked and leaves the open list without a new deploy.

## Netlify

`netlify.toml` sets the build command and folder. Set the project's production branch to `smallbiz`, and leave Deploy Previews on.

## Before launch

- Search engines are blocked until `launchApproved` in `site.config.json` is `true`.
- Previews show `content/sample-grant.md`. The live site leaves it out. Delete it once you have real grants.
- Check the contact email and the policy text in `scripts/build.py`.
- To mark a paid link, add `"affiliate": true` to its entry in `data/tools.json`.

## Test

```sh
python3 -m unittest discover -s tests
python3 scripts/build.py && python3 -m http.server 8080 --directory dist
```
