# Brotherfall content sites

The branches `smallbiz`, `worksheets`, `alternatives`, `organize` and `hustles` are the live branches of five sites. They share the same files, and the branch name decides which entry of `sites.json` is used. A push to a branch makes Netlify deploy that site.

## Page format

One file per page: `content/<slug>.md`, served at `/<slug>/`. Every value between the `---` lines is JSON.

```
---
title: "Page title"
summary: "One or two sentences."
checked_on: "2026-12-29"
sources: [{"title": "SBA", "url": "https://www.sba.gov/"}]
---
## Heading

Text with **bold** or [a link](https://example.com), lists and simple tables.
```

HTML is shown as plain text. A mistake in a page stops the build, so a broken page can't replace the live site.

## Build and test

```sh
python3 -m unittest discover -s tests
BRANCH=smallbiz python3 scripts/build.py && python3 -m http.server 8080 --directory dist
```
