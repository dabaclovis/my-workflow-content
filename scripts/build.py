#!/usr/bin/env python3
"""Build one site into dist/ from content/<slug>.md, using only the Python standard library.

All five site branches share these files. The branch being built decides which entry of sites.json is used.
"""
import json, os, re, shutil
from datetime import date
from html import escape, unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTACT = 'appdeveloper25@yahoo.com'
POLICY_DATE = '2026-12-29'
SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*')
RESERVED = {'about', 'contact', 'policy', 'sitemap', 'search', 'assets', '404', 'index'}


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


def plain(text):
    """The words of a page without markup, for the search index."""
    return ' '.join(unescape(re.sub(r'<[^>]+>', ' ', markdown(text))).split())


def layout(site, title, description, path, main, noindex=False):
    full = title if title == site['name'] else f"{title} | {site['name']}"
    name = escape(site['name'])

    def links(items):
        return ''.join(f'<li><a href="{url}"{" aria-current=page" if url == path else ""}>{escape(label)}</a></li>' for label, url in items)

    menu = links([('Home', '/'), (site['pages_label'], '/sitemap/'), ('About', '/about/'), ('Contact', '/contact/')])
    footer = links([('About', '/about/'), ('Contact', '/contact/'), ('Policy', '/policy/'), ('Sitemap', '/sitemap/')])
    robots = '<meta name="robots" content="noindex">\n' if noindex else ''
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(full)}</title>
<meta name="description" content="{escape(description)}">
<meta name="theme-color" content="{escape(site['color'])}">
{robots}<link rel="canonical" href="{escape(site['url'] + path)}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/assets/style.css">
</head>
<body style="--c:{escape(site['color'])};--c2:{escape(site['color2'])}">
<a class="skip" href="#main">Skip to content</a>
<header><div class="container bar">
<a class="logo" href="/"><img src="/favicon.svg" alt="" width="40" height="40">{name}</a>
<nav aria-label="Main"><ul>{menu}</ul></nav>
<form action="/search/" role="search"><input type="search" name="q" aria-label="Search this site" placeholder="Search" required><button>Search</button></form>
</div></header>
<main class="container" id="main">
{main}
</main>
<footer><div class="container bar">
<div><a class="logo" href="/"><img src="/favicon.svg" alt="" width="32" height="32">{name}</a><p>{escape(site['tagline'])}</p></div>
<nav aria-label="Footer"><ul>{footer}</ul></nav>
<p class="copy">© {date.today().year} {name}</p>
</div></footer>
</body>
</html>
'''


def policy(site):
    return f'''<h1>Policy</h1>
<p class="lead">How {escape(site['name'])} handles your information, and what you can expect from its pages.</p>
<p class="meta">Last updated {POLICY_DATE}.</p>
<h2>Privacy</h2>
<p>You can read every page without an account. The pages set no cookies, show no ads and contain no visitor tracking.</p>
<p>The site is hosted by Netlify. As with any website, opening a page sends the host technical details such as your IP address and browser type, which it may keep in its logs.</p>
<p>Searches run in your browser. The words you search for appear in the page address, so the host may log them with the rest of the address.</p>
<p>If you email us, we receive your address and your message, and use them only to deal with your message.</p>
<h2>Accuracy</h2>
<p>Pages are written with AI and checked automatically against the sources listed on each page. Details change, so confirm anything important with the source. Nothing here is legal, tax or financial advice.</p>
<h2>Links to other sites</h2>
<p>Pages link to sources that we don't run. Their own terms and privacy policies apply there.</p>
<h2>Copyright and corrections</h2>
<p>If you think a page copies your work or contains a mistake, <a href="/contact/">contact us</a> with the address of the page and what is wrong.</p>
<h2>Changes</h2>
<p>If this policy changes, the new version appears on this page with a new date.</p>'''


def build(site, content, out, icons):
    pages = sorted((parse_page(p) for p in content.glob('*.md')), key=lambda p: (p['checked_on'], p['slug']), reverse=True)
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(ROOT / 'assets', out / 'assets')
    shutil.copytree(icons, out, dirs_exist_ok=True)

    def write(path, html):
        target = out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(html, encoding='utf-8')

    def write_page(slug, title, description, main, **options):
        write(f'{slug}/index.html', layout(site, title, description, f'/{slug}/', main, **options))

    items = ''.join(f'<li><a href="/{p["slug"]}/"><strong>{escape(p["title"])}</strong><span>{escape(p["summary"])}</span></a></li>' for p in pages)
    listing = f'<ul class="list">{items}</ul>' if pages else '<p>The first page is on its way.</p>'
    write('index.html', layout(site, site['name'], site['tagline'], '/',
          f'<h1>{escape(site["name"])}</h1><p class="lead">{escape(site["tagline"])}</p>{listing}'))
    for p in pages:
        sources = ''.join(f'<li><a href="{escape(s["url"])}" rel="noopener">{escape(s["title"])}</a></li>' for s in p.get('sources', []))
        write_page(p['slug'], p['title'], p['summary'],
              f'<h1>{escape(p["title"])}</h1><p class="lead">{escape(p["summary"])}</p>'
              f'<p class="meta">Checked on {p["checked_on"]}. <button onclick="print()">Print</button></p>'
              + markdown(p['body']) + (f'<section class="sources"><h2>Sources</h2><ul>{sources}</ul></section>' if sources else ''))
    write_page('about', 'About', f'About {site["name"]}',
          f'<h1>About {escape(site["name"])}</h1><p class="lead">{escape(site["about"])}</p>'
          '<h2>How pages are made</h2><p>Pages are written with AI and checked automatically against the sources listed on each page. '
          'Every page shows the date it was checked. Details change, so confirm anything important with the source. '
          'Nothing here is legal, tax or financial advice.</p>'
          '<h2>Found a mistake?</h2><p><a href="/contact/">Tell us</a> and it will be looked at. The <a href="/policy/">policy</a> covers privacy and copyright.</p>')
    write_page('contact', 'Contact', f'How to contact {site["name"]}',
          '<h1>Contact</h1><p class="lead">Questions, corrections and copyright concerns are welcome.</p>'
          f'<p>Email <a href="mailto:{CONTACT}">{CONTACT}</a>.</p>'
          '<p>If you are writing about a page, include its address and what should change.</p>')
    write_page('policy', 'Policy', f'Privacy, accuracy and copyright at {site["name"]}', policy(site))
    write_page('sitemap', 'Sitemap', f'Every page on {site["name"]}',
          f'<h1>Sitemap</h1><h2>{escape(site["pages_label"])}</h2>{listing}'
          '<h2>About this site</h2><ul><li><a href="/">Home</a></li><li><a href="/about/">About</a></li>'
          '<li><a href="/contact/">Contact</a></li><li><a href="/policy/">Policy</a></li></ul>')
    write_page('search', 'Search', f'Search {site["name"]}',
          '<h1>Search</h1><p id="status" role="status"></p><ul class="list" id="results"></ul>'
          '<noscript><p>Search needs JavaScript. The <a href="/sitemap/">sitemap</a> lists every page.</p></noscript>'
          '<script src="/assets/search.js"></script>', noindex=True)
    write('search.json', json.dumps([{'url': f'/{p["slug"]}/', 'title': p['title'], 'summary': p['summary'], 'text': plain(p['body'])}
                                     for p in pages], ensure_ascii=False))
    write('404.html', layout(site, 'Page not found', 'Page not found', '/404.html',
          '<h1>Page not found</h1><p>Try the search above, the <a href="/sitemap/">sitemap</a> or the <a href="/">home page</a>.</p>', noindex=True))
    urls = ''.join(f'<url><loc>{escape(site["url"])}{u}</loc></url>'
                   for u in ['/', '/about/', '/contact/', '/policy/', '/sitemap/'] + [f'/{p["slug"]}/' for p in pages])
    write('sitemap.xml', f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>')
    write('robots.txt', f'User-agent: *\nAllow: /\nSitemap: {site["url"]}/sitemap.xml\n')
    return pages


if __name__ == '__main__':
    sites = json.loads((ROOT / 'sites.json').read_text())
    key = pick_site(sites, os.environ)
    print(f'Built {key} with {len(build(sites[key], ROOT / "content", ROOT / "dist", ROOT / "logos" / key))} pages')
