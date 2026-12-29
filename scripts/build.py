#!/usr/bin/env python3
"""Build one site into dist/ from content/<slug>.md, using only the Python standard library.

All five site branches share these files. The branch being built decides which entry of sites.json is used.
"""
import json, os, re, shutil
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTACT = 'appdeveloper25@yahoo.com'
SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*')
RESERVED = {'about', 'assets', '404', 'index'}


def pick_site(sites, env):
    """Netlify sets BRANCH, plus URL and SITE_NAME for the project. Previews build from another branch."""
    if env.get('BRANCH') in sites:
        return env['BRANCH']
    for value in (env.get('SITE_NAME', ''), env.get('URL', '')):
        for key in sites:
            if key in value:
                return key
    return next(iter(sites))


def parse_page(path):
    """Front matter is one `key: value` a line, where every value is JSON."""
    where = f'content/{path.name}'
    match = re.fullmatch(r'---\n(.*?)\n---\n(.*)', path.read_text(encoding='utf-8').replace('\r\n', '\n'), re.S)
    if not match or not SLUG.fullmatch(path.stem) or path.stem in RESERVED:
        raise ValueError(f'{where}: bad file name or missing --- block')
    page = {'slug': path.stem, 'body': match[2].strip()}
    for line in match[1].split('\n'):
        key, _, value = line.partition(':')
        try:
            page[key] = json.loads(value)
        except json.JSONDecodeError:
            raise ValueError(f'{where}: {key} must be a JSON value') from None
    for key in ('title', 'summary', 'checked_on', 'body'):
        if not isinstance(page.get(key), str) or not page[key].strip():
            raise ValueError(f'{where}: {key} is missing')
    if not re.fullmatch(r'\d{4}-\d\d-\d\d', page['checked_on']):
        raise ValueError(f'{where}: checked_on must be YYYY-MM-DD')
    if not all(isinstance(s, dict) and s.get('title') and safe(s.get('url')) for s in page.get('sources', [])):
        raise ValueError(f'{where}: every source needs a title and an https address')
    return page


def safe(url):
    return isinstance(url, str) and bool(re.fullmatch(r'https://[^\s<>"\'\\]+', url))


def inline(text):
    """Escape everything, then allow **bold** and [label](https://...) only."""
    out, pos = [], 0
    for m in re.finditer(r'\[([^\]\n]+)\]\(([^)\s]+)\)', text):
        out.append(escape(text[pos:m.start()]))
        out.append(f'<a href="{escape(m[2])}" rel="noopener">{escape(m[1])}</a>' if safe(m[2]) else escape(m[1]))
        pos = m.end()
    out.append(escape(text[pos:]))
    return re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', ''.join(out))


def markdown(text):
    """Headings, paragraphs, bullet and numbered lists, and simple tables."""
    html, block, kind = [], [], None

    def flush():
        nonlocal kind
        if kind in ('ul', 'ol'):
            html.append(f'<{kind}>' + ''.join(f'<li>{inline(i)}</li>' for i in block) + f'</{kind}>')
        elif kind == 'table':
            rows = [[inline(c.strip()) for c in r.strip('|').split('|')] for r in block if not re.fullmatch(r'[|:\-\s]+', r)]
            head, *rest = rows or [[]]
            html.append('<div class="t"><table><tr>' + ''.join(f'<th>{c}</th>' for c in head) + '</tr>'
                        + ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rest) + '</table></div>')
        elif block:
            html.append(f'<p>{inline(" ".join(block))}</p>')
        block.clear()
        kind = None

    for line in map(str.strip, text.split('\n')):
        heading = re.match(r'(#{1,4})\s+(.+)', line)
        item = re.match(r'(?:([-*])|\d+[.)])\s+(.+)', line)
        wanted = ('ul' if item[1] else 'ol') if item else 'table' if line.startswith('|') else 'p'
        if not line or heading:
            # A blank line between numbered items must not restart the numbering.
            if heading or kind not in ('ul', 'ol'):
                flush()
            if heading:
                tag = 'h3' if len(heading[1]) > 2 else 'h2'
                html.append(f'<{tag}>{inline(heading[2])}</{tag}>')
            continue
        if kind != wanted:
            flush()
            kind = wanted
        block.append(item[2] if item else line)
    flush()
    return '\n'.join(html)


def layout(site, title, description, path, main):
    full = title if title == site['name'] else f"{title} | {site['name']}"
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(full)}</title>
<meta name="description" content="{escape(description)}">
<link rel="canonical" href="{escape(site['url'] + path)}">
<link rel="stylesheet" href="/assets/style.css">
</head>
<body style="--c:{escape(site['color'])}">
<header><div class="w"><a href="/">{escape(site['name'])}</a></div></header>
<main class="w">
{main}
</main>
<footer><div class="w"><a href="/about/">About this site</a></div></footer>
</body>
</html>
'''


def build(site, content, out):
    pages = sorted((parse_page(p) for p in content.glob('*.md')), key=lambda p: (p['checked_on'], p['slug']), reverse=True)
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(ROOT / 'assets', out / 'assets')

    def write(path, html):
        target = out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(html, encoding='utf-8')

    items = ''.join(f'<li><a href="/{p["slug"]}/">{escape(p["title"])}</a><p>{escape(p["summary"])}</p></li>' for p in pages)
    write('index.html', layout(site, site['name'], site['tagline'], '/',
          f'<h1>{escape(site["name"])}</h1><p class="lead">{escape(site["tagline"])}</p>'
          + (f'<ul class="list">{items}</ul>' if pages else '<p>The first page is on its way.</p>')))
    for p in pages:
        sources = ''.join(f'<li><a href="{escape(s["url"])}" rel="noopener">{escape(s["title"])}</a></li>' for s in p.get('sources', []))
        write(f'{p["slug"]}/index.html', layout(site, p['title'], p['summary'], f'/{p["slug"]}/',
              f'<h1>{escape(p["title"])}</h1><p class="lead">{escape(p["summary"])}</p>'
              f'<p class="meta">Checked on {p["checked_on"]}. <button onclick="print()">Print</button></p>'
              + markdown(p['body']) + (f'<section class="sources"><h2>Sources</h2><ul>{sources}</ul></section>' if sources else '')))
    write('about/index.html', layout(site, 'About', f'About {site["name"]}', '/about/',
          '<h1>About this site</h1><p>Pages are written with AI and checked automatically against the sources listed on each page. '
          'Details change, so confirm anything important with the source. Nothing here is legal, tax or financial advice.</p>'
          f'<p>Found a mistake or a copyright problem? Email <a href="mailto:{CONTACT}">{CONTACT}</a> and it will be looked at.</p>'))
    write('404.html', layout(site, 'Page not found', 'Page not found', '/404.html', '<h1>Page not found</h1><p><a href="/">Go to the home page</a></p>'))
    urls = ''.join(f'<url><loc>{escape(site["url"])}{u}</loc></url>' for u in ['/', '/about/'] + [f'/{p["slug"]}/' for p in pages])
    write('sitemap.xml', f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>')
    write('robots.txt', f'User-agent: *\nAllow: /\nSitemap: {site["url"]}/sitemap.xml\n')
    return pages


if __name__ == '__main__':
    sites = json.loads((ROOT / 'sites.json').read_text())
    key = pick_site(sites, os.environ)
    print(f'Built {key} with {len(build(sites[key], ROOT / "content", ROOT / "dist"))} pages')
