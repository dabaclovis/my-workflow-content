#!/usr/bin/env python3
"""Build the site into dist/ using only the Python standard library.

Reads   content/<slug>.md   grant pages, written by n8n or by hand
        public/             copied as is, so public/files/x.pdf is served at /files/x.pdf
        data/*.json         guides, templates, tools and the launch checklist
"""
import csv, io, json, os, re, shutil
from datetime import date
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
CATEGORIES = ['Launch & Ops', 'Marketing & Content', 'Sales & Finance']
SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*')
RESERVED = {'assets', 'files', 'downloads', 'grants', 'guides', 'privacy', 'terms', 'copyright', 'disclosure', 'sitemap', '404', 'index'}
FEATURED_GRANTS = 6

CONFIG = json.loads((ROOT / 'site.config.json').read_text())
NAME, DOMAIN, EMAIL = CONFIG['name'], CONFIG['url'].rstrip('/'), CONFIG['contactEmail']


def E(value):
    return escape(str(value), quote=True)


def load_json(name):
    return json.loads((ROOT / 'data' / name).read_text())


def need(ok, message):
    if not ok:
        raise ValueError(message)


def safe_url(value):
    if not isinstance(value, str) or len(value) > 1800 or re.search(r'[\s\\<>"\x00-\x1f]', value):
        return False
    try:
        u = urlsplit(value)
        return u.scheme == 'https' and not u.username and not u.password and u.port in (None, 443) \
            and bool(re.fullmatch(r'[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+', u.hostname or ''))
    except ValueError:
        return False


# ---------- content/<slug>.md ----------

def parse_page(text, where):
    """Front matter is one `key: value` a line, where every value is JSON."""
    match = re.fullmatch(r'---\n(.*?)\n---\n?(.*)', text.replace('\r\n', '\n'), re.S)
    need(match, f'{where}: must start with a --- front matter block')
    meta = {}
    for line in filter(str.strip, match[1].split('\n')):
        key, sep, value = line.partition(':')
        need(sep and re.fullmatch(r'[a-z_]+', key), f'{where}: cannot read line: {line}')
        try:
            meta[key] = json.loads(value)
        except json.JSONDecodeError:
            raise ValueError(f'{where}: {key} must be a JSON value, such as "text", 5000 or null') from None
    return meta, match[2].strip()


def load_grants(folder, include_samples):
    grants = []
    for path in sorted(folder.glob('*.md')):
        where = f'content/{path.name}'
        need(SLUG.fullmatch(path.stem) and path.stem not in RESERVED, f'{where}: file name cannot be used as an address')
        g, body = parse_page(path.read_text(encoding='utf-8'), where)
        need(g.get('type') == 'grant', f'{where}: type must be "grant"')
        for key in ('title', 'summary', 'agency', 'source_url', 'closes_on', 'last_checked'):
            need(isinstance(g.get(key), str) and g[key].strip(), f'{where}: {key} is missing')
        need(safe_url(g['source_url']), f'{where}: source_url must be an https address')
        for key in ('posted_on', 'closes_on', 'last_checked'):
            if g.get(key) is not None:
                need(isinstance(g[key], str) and re.fullmatch(r'\d{4}-\d\d-\d\d', g[key]), f'{where}: {key} must be YYYY-MM-DD')
                date.fromisoformat(g[key])
        for key in ('award_floor', 'award_ceiling'):
            need(g.get(key) is None or (type(g[key]) in (int, float) and g[key] >= 0), f'{where}: {key} must be a number or null')
        need(isinstance(g.get('topics', []), list) and all(isinstance(t, str) for t in g.get('topics', [])), f'{where}: topics must be a list of text')
        need(body, f'{where}: the page has no text')
        if g.get('sample') is True and not include_samples:
            continue
        grants.append({**g, 'slug': path.stem, 'body': body})
    return sorted(grants, key=lambda g: (g['closes_on'], g['slug']))


def inline(text):
    """Escape everything, then allow **bold** and [label](https://...) only."""
    out, pos = [], 0
    for m in re.finditer(r'\[([^\]\n]+)\]\(([^)\s]+)\)', text):
        out.append(E(text[pos:m.start()]))
        out.append(f'<a href="{E(m[2])}" target="_blank" rel="noopener noreferrer">{E(m[1])}</a>' if safe_url(m[2]) else E(m[1]))
        pos = m.end()
    out.append(E(text[pos:]))
    return re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', ''.join(out))


def markdown(text):
    """Headings (## and ###), paragraphs, bullet lists and numbered lists."""
    html, para, items, kind = [], [], [], None

    def flush():
        nonlocal kind
        if para:
            html.append(f'<p>{inline(" ".join(para))}</p>')
            para.clear()
        if items:
            html.append(f'<{kind}>' + ''.join(f'<li>{inline(i)}</li>' for i in items) + f'</{kind}>')
            items.clear()
        kind = None

    for line in map(str.strip, text.split('\n')):
        heading = re.match(r'(#{2,3})\s+(.+)', line)
        item = re.match(r'(?:([-*])|\d+[.)])\s+(.+)', line)
        if not line:
            flush()
        elif heading:
            flush()
            tag = f'h{len(heading[1])}'
            html.append(f'<{tag}>{inline(heading[2])}</{tag}>')
        elif item:
            wanted = 'ul' if item[1] else 'ol'
            if kind != wanted:
                flush()
                kind = wanted
            items.append(item[2])
        elif items:
            items[-1] += ' ' + line
        else:
            para.append(line)
    flush()
    return ''.join(html)


# ---------- data/*.json ----------

def check_tools(rows):
    names = set()
    for t in rows:
        need(t['category'] in CATEGORIES and safe_url(t['url']), f'Tool {t["name"]}: bad category or address')
        need(t['name'].casefold() not in names, f'Tool {t["name"]}: listed twice')
        names.add(t['name'].casefold())
    return rows


def template_csv(t):
    need(SLUG.fullmatch(t['id']) and t['category'] in CATEGORIES, f'Template {t["name"]}: bad id or category')
    for row in t['rows']:
        need(len(row) == len(t['headers']), f'Template {t["name"]}: row length differs from the headers')
    for cell in t['headers'] + [c for r in t['rows'] for c in r]:
        need(not re.match(r'\s*[=+\-@]', cell), f'Template {t["name"]}: a cell looks like a spreadsheet formula')
    stream = io.StringIO(newline='')
    csv.writer(stream).writerows([t['headers']] + t['rows'])
    return ('\ufeff' + stream.getvalue()).encode()


# ---------- pages ----------

MAIL = f'<a href="mailto:{E(EMAIL)}">{E(EMAIL)}</a>'
POLICIES = [
    ('privacy', 'Privacy Policy', [
        ('Site use', 'This site has no accounts, checkout, newsletter form or contact form. Search and the launch checklist run in your browser, and nothing you type into them is sent to us.'),
        ('Hosting and links', 'Our hosting provider may process ordinary request and security logs. External sites that you open from here have their own privacy practices. This site has no analytics or advertising scripts.'),
        ('Email', f'If you email us, we use what you send to answer you, and keep it only as long as we need it or the law requires. Do not send passwords, financial records or other sensitive information. For privacy questions, write to {MAIL}.'),
    ]),
    ('terms', 'Terms of Use', [
        ('General information', 'This site gives general information for small businesses. It is not legal, tax, accounting or investment advice. Check anything important with a qualified professional.'),
        ('Grant listings', 'We are not a government agency and do not award grants. Amounts, deadlines and eligibility can change after we publish a page. The official listing always takes priority, so read it before you apply.'),
        ('External tools', 'Other companies run the tools we link to. Check their current prices, features and terms with them.'),
        ('Downloads', 'You may use the free templates and checklist in your own business. Do not resell them.'),
    ]),
    ('copyright', 'Editorial Policy', [
        ('How grant pages are made', 'Amounts, dates and agency names come directly from the official listing. An AI model drafts the plain-English summary from the text of that listing, and a person approves each page before it is published.'),
        ('Tools and names', 'Tool descriptions are not reviews, and we do not claim to have tested the tools. Product names belong to their owners, and naming them does not imply endorsement.'),
        ('Corrections', f'If a page has a mistake or infringes your rights, write to {MAIL} with its address and the details.'),
    ]),
    ('disclosure', 'Affiliate Disclosure', [
        ('How links are marked', 'We may earn a commission from some links. Each one is marked as an affiliate link where it appears. A link without that mark is an ordinary link.'),
        ('Independence', 'A commission does not decide which tools or grants we list.'),
    ]),
]


def brand():
    first, _, last = NAME.rpartition(' ')
    return f'<a href="/" class="brand"><span class="mark" aria-hidden="true"></span><span>{E(first)} <em>{E(last)}</em></span></a>'


def shell(title, description, body, path, live, indexed):
    url = DOMAIN + path
    policies = ''.join(f'<li><a href="/{s}/">{E(t)}</a></li>' for s, t, _ in POLICIES)
    note = '' if live else '<div class="preview-note">Preview build. Sample pages are shown here and are left out of the live site.</div>'
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{E(title)}</title><meta name="description" content="{E(description)}"><meta name="robots" content="{'index, follow' if indexed else 'noindex, follow'}">
<link rel="canonical" href="{E(url)}"><meta property="og:type" content="website"><meta property="og:title" content="{E(title)}"><meta property="og:description" content="{E(description)}"><meta property="og:url" content="{E(url)}"><meta property="og:image" content="{E(DOMAIN)}/assets/share-card.png"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#172945"><link rel="icon" href="/assets/favicon.png" type="image/png"><link rel="stylesheet" href="/assets/style.css"><script defer src="/assets/app.js"></script></head>
<body><a href="#main" class="skip">Skip to content</a>
<header class="header"><div class="wrap nav">{brand()}<nav aria-label="Main navigation"><a href="/grants/">Grants</a><a href="/#guides">Guides</a><a href="/#templates">Templates</a><a href="/#tools">Tools</a><a href="/#about">About</a></nav><a class="nav-cta" href="/#checklist">Free checklist</a></div></header>
{note}{body}
<footer class="footer"><div class="wrap footer-grid"><div>{brand()}<p>Open federal grants, practical guides and free templates for small businesses.</p></div>
<div><h2>Resources</h2><ul><li><a href="/grants/">Grants</a></li><li><a href="/#guides">Guides</a></li><li><a href="/#templates">Free templates</a></li><li><a href="/#tools">Tools</a></li><li><a href="/#checklist">Launch checklist</a></li></ul></div>
<div><h2>Company</h2><ul><li><a href="/#about">About</a></li><li><a href="/#contact">Contact</a></li><li><a href="/sitemap/">Sitemap</a></li></ul></div>
<div><h2>Policies</h2><ul>{policies}</ul></div></div>
<div class="wrap footer-bottom"><span>© {date.today().year} {E(NAME)}</span><span>Independent site. Not affiliated with Grants.gov or any government agency.</span></div></footer></body></html>
'''


def nice_date(iso):
    d = date.fromisoformat(iso)
    return f'{d:%B} {d.day}, {d.year}'


def money(value):
    return f'${value:,.0f}'


def award(g):
    low, high = g.get('award_floor') or 0, g.get('award_ceiling') or 0
    if high:
        return f'{money(low)} to {money(high)}' if 0 < low < high else f'Up to {money(high)}'
    return f'From {money(low)}' if low else 'See the official listing'


def searchable(category, *text):
    return f'data-category="{E(category)}" data-search-item="{E(" ".join(text))}"'


def grant_card(g):
    topics = g.get('topics', [])
    return f'''<article class="card grant" data-closes="{E(g['closes_on'])}" {searchable('Grants', g['title'], g['summary'], g['agency'], g.get('opportunity_number') or '', *topics)}><div class="card-body"><p class="meta">{E(g['agency'])}</p><h3><a href="/{E(g['slug'])}/">{E(g['title'])}</a></h3><p>{E(g['summary'])}</p><p class="grant-line"><strong>{E(award(g))}</strong></p><div class="action"><span class="read-time">Closes {E(nice_date(g['closes_on']))}</span><span class="badge" data-badge hidden></span></div></div></article>'''


def guide_card(t):
    return f'<article class="card guide" {searchable(t["category"], t["title"], t["summary"], t["category"])}><div class="card-body"><p class="meta">{E(t["category"])}</p><h3><a href="/guides/{E(t["id"])}/">{E(t["title"])}</a></h3><p>{E(t["summary"])}</p><div class="action"><span class="read-time">{E(t["duration"])}</span></div></div></article>'


def template_card(t):
    return f'<article class="card" {searchable(t["category"], t["name"], t["description"], t["category"])}><div class="card-body"><p class="meta">{E(t["category"])}</p><h3>{E(t["name"])}</h3><p>{E(t["description"])}</p><div class="action"><span class="read-time">Free CSV</span><a class="button secondary" href="/downloads/{E(t["id"])}.csv" download aria-label="Download {E(t["name"])}">Download ↓</a></div></div></article>'


def tool_card(t):
    paid = t.get('affiliate') is True
    initials = ''.join(w[0].upper() for w in re.findall(r'\w+', t['name'])[:2])
    return f'<article class="card tool" {searchable(t["category"], t["name"], t["desc"], t["category"])}><div class="card-body"><div class="tool-top"><span class="tool-initial" aria-hidden="true">{E(initials)}</span><div><p class="meta">{E(t["category"])}</p><h3>{E(t["name"])}</h3></div></div><p>{E(t["desc"])}</p><div class="action"><a href="{E(t["url"])}" target="_blank" rel="noopener noreferrer{" sponsored nofollow" if paid else ""}">Visit site ↗</a>{"<span class=read-time>Affiliate link: we may earn a commission</span>" if paid else ""}</div></div></article>'


def search_bar(label, count):
    return f'<div class="quickbar"><div class="wrap quickbar-inner"><form class="search" role="search" id="searchForm"><label class="sr" for="siteSearch">{label}</label><input type="search" id="siteSearch" placeholder="{label}" autocomplete="off"><button type="button" id="clearSearch" hidden>Clear</button></form><p class="search-count" id="searchCount" role="status">{count} results</p></div></div>'


def section(id_, title, intro, cards, empty, extra='', tint=False):
    return f'<section id="{id_}" class="section{" tint" if tint else ""}" data-results-section><div class="wrap"><div class="section-head"><div><h2>{title}</h2><p>{intro}</p></div>{extra}</div><div class="grid">{"".join(cards)}</div><p class="empty"{" hidden" if cards else ""}>{empty}</p></div></section>'


def home_body(grants, guides, templates, tools):
    chips = ''.join(f'<button class="chip" type="button" data-filter="{E(v)}" aria-pressed="{"true" if v == "all" else "false"}">{E("Everything" if v == "all" else v)}</button>' for v in ['all', 'Grants'] + CATEGORIES)
    steps = ''.join(f'<label><input type="checkbox"><span>{t}</span></label>' for t in ['Define your business idea', 'Research registration requirements', 'Organize banking and records', 'Plan your first month of marketing'])
    total = len(grants) + len(guides) + len(templates) + len(tools)
    return f'''<main id="main"><section class="hero"><div class="wrap hero-grid"><div><h1>Find funding.<br><span>Build your business.</span></h1><p class="lead">Open federal grants for small businesses in plain English, with free guides and templates to help you launch and run yours.</p><div class="hero-actions"><a class="button light" href="/grants/">Browse open grants</a><a class="button outline-light" href="#guides">Read the guides</a></div><p class="hero-note">Free to use. No account needed.</p></div>
<aside class="roadmap" aria-label="Launch checklist"><h2 class="roadmap-title">Your launch checklist</h2><progress class="progress-track" id="progress" max="4" value="0" aria-label="Launch progress"></progress><p class="progress-text" id="progressText" aria-live="polite">0 of 4 steps complete</p><div class="roadmap-list">{steps}</div><a href="#checklist">Get the full checklist</a></aside></div></section>
{search_bar('Search grants, guides, templates and tools', total)}
<div class="wrap category" role="group" aria-label="Filter by type">{chips}</div>
{section('grants', 'Grants closing soon', 'Federal grants that list small businesses as eligible, nearest deadline first.', [grant_card(g) for g in grants], 'No open grants match. New ones are added after review.', '<a class="button secondary" href="/grants/">All grants</a>')}
{section('guides', 'Free guides', 'Clear steps for launching, marketing and managing your business.', [guide_card(t) for t in guides], 'No guides match.', tint=True)}
{section('templates', 'Free templates', 'Spreadsheets you can open in Excel or Google Sheets. Replace the example row with your own details.', [template_card(t) for t in templates], 'No templates match.')}
{section('tools', 'Tools for your business', 'Starting points to compare. Check current prices and terms with each provider. <a href="/disclosure/">How links are marked</a>', [tool_card(t) for t in tools], 'No tools match.', tint=True)}
<section class="wrap section" id="checklist"><div class="download"><div><h2>Small business launch checklist</h2><p>Six planning steps in a text file. No email needed.</p></div><a class="button" href="/downloads/launch-checklist.txt" download>Download checklist ↓</a></div></section>
<section class="section last"><div class="wrap contact-grid"><article class="contact-card" id="about"><h2>About {E(NAME)}</h2><p>We help small business owners find funding and set up simple systems. Grant facts come from the official listing, and a person approves every grant page.</p><a href="/copyright/">Editorial policy</a></article><article class="contact-card" id="contact"><h2>Contact</h2><p>Questions, corrections or a grant we should add? Send an email.</p>{MAIL}</article></div></section></main>'''


def grants_body(grants):
    toggle = '<label class="toggle"><input type="checkbox" id="showClosed"> Show closed grants</label>'
    return f'''<main id="main"><section class="page-head"><div class="wrap"><h1>Grants for small businesses</h1><p>Federal opportunities that list small businesses as eligible. Many fund research or specific projects, so check that yours fits before you apply.</p></div></section>
{search_bar('Search grants by topic or agency', len(grants))}
{section('grants', 'Open grants', 'Nearest deadline first.', [grant_card(g) for g in grants], 'No grants match. New ones are added after review.', toggle)}</main>'''


def grant_body(g):
    facts = [('Status', '<span class="badge" data-badge>See closing date</span>'), ('Closes', E(nice_date(g['closes_on']))), ('Award', E(award(g))), ('Agency', E(g['agency']))]
    if g.get('opportunity_number'):
        facts.append(('Opportunity number', E(g['opportunity_number'])))
    if g.get('posted_on'):
        facts.append(('Posted', E(nice_date(g['posted_on']))))
    if g.get('topics'):
        facts.append(('Topics', E(', '.join(g['topics']))))
    rows = ''.join(f'<div><dt>{k}</dt><dd>{v}</dd></div>' for k, v in facts)
    return f'''<main id="main" class="wrap article" data-closes="{E(g['closes_on'])}"><a class="back" href="/grants/">← All grants</a><h1>{E(g['title'])}</h1><p class="lead">{E(g['summary'])}</p>
<p class="closed-note" data-closed-note hidden>This grant has closed. <a href="/grants/">See open grants</a></p>
<dl class="facts">{rows}</dl>{markdown(g['body'])}
<p><a class="button primary" href="{E(g['source_url'])}" target="_blank" rel="noopener noreferrer">Read the official listing ↗</a></p>
<p class="disclosure">Last checked {E(nice_date(g['last_checked']))}. Details can change, so rely on the official listing. The summary was drafted with AI and approved by a person. <a href="/copyright/">How we make these pages</a></p></main>'''


def guide_body(t):
    steps = ''.join(f'<h2>{i}. {E(a)}</h2><p>{E(b)}</p>' for i, (a, b) in enumerate(t['steps'], 1))
    links = ''.join(f'<li><a href="{E(u)}" target="_blank" rel="noopener noreferrer">{E(n)}</a></li>' for n, u in t.get('sources', []))
    return f'<main id="main" class="wrap article"><a class="back" href="/#guides">← All guides</a><h1>{E(t["title"])}</h1><p class="lead">{E(t["summary"])}</p>{steps}{"<h2>Official resources</h2><ul>" + links + "</ul>" if links else ""}<p class="disclosure">General information only. Check the requirements for your location and situation.</p></main>'


def build(root=ROOT, out=OUT, context=None):
    live = (context or os.environ.get('CONTEXT')) == 'production'
    indexed = live and CONFIG.get('launchApproved') is True
    grants = load_grants(root / 'content', include_samples=not live)
    guides, templates = load_json('guides.json'), load_json('templates.json')
    tools, checklist = check_tools(load_json('tools.json')), load_json('checklist.json')

    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(root / 'public', out, ignore=shutil.ignore_patterns('.gitkeep'))
    shutil.copytree(ROOT / 'assets', out / 'assets')
    routes = []

    def write(name, content):
        path = out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content if isinstance(content, bytes) else content.encode())

    def page(path, title, description, body):
        write(path.strip('/') + '/index.html' if path != '/' else 'index.html', shell(title, description, body, path, live, indexed))
        routes.append((path, title))

    # Skip grants already closed today. The browser hides any that close before the next deploy.
    current = [g for g in grants if g['closes_on'] >= date.today().isoformat()]
    page('/', f'{NAME} | Small business grants, guides and templates', 'Open federal grants for small businesses in plain English, plus free guides, templates and tools.', home_body(current[:FEATURED_GRANTS], guides, templates, tools))
    page('/grants/', f'Small business grants | {NAME}', 'Open federal grants that list small businesses as eligible, with amounts, deadlines and next steps.', grants_body(grants))
    for g in grants:
        page(f'/{g["slug"]}/', f'{g["title"]} | {NAME}', g['summary'], grant_body(g))
    for t in guides:
        page(f'/guides/{t["id"]}/', f'{t["title"]} | {NAME}', t['summary'], guide_body(t))
    for slug, title, parts in POLICIES:
        text = ''.join(f'<h2>{E(h)}</h2><p>{b}</p>' for h, b in parts)
        page(f'/{slug}/', f'{title} | {NAME}', f'{title} for {NAME}.', f'<main id="main" class="wrap article"><h1>{E(title)}</h1><p class="date">Updated {E(nice_date(CONFIG["policyUpdated"]))}</p>{text}</main>')
    listing = ''.join(f'<li><a href="{E(p)}">{E(t.rsplit(" | ", 1)[0] if p != "/" else "Home")}</a></li>' for p, t in routes)
    page('/sitemap/', f'Sitemap | {NAME}', f'Every page on {NAME}.', f'<main id="main" class="wrap article"><h1>Sitemap</h1><ul>{listing}</ul></main>')

    write('404.html', shell(f'Page not found | {NAME}', 'This page does not exist.', '<main id="main" class="wrap article"><h1>Page not found</h1><p>The page may have moved, or the grant may have closed.</p><p><a class="button primary" href="/grants/">See open grants</a></p></main>', '/404.html', live, False))
    for t in templates:
        write(f'downloads/{t["id"]}.csv', template_csv(t))
    write('downloads/launch-checklist.txt', f'{NAME}: small business launch checklist\n\n' + '\n'.join(f'[ ] {x}' for x in checklist) + '\n\nGeneral information only. Check the requirements for your location.\n')
    urls = ''.join(f'<url><loc>{E(DOMAIN + p)}</loc></url>' for p, _ in routes) if indexed else ''
    write('sitemap.xml', f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n')
    write('robots.txt', 'User-agent: *\nAllow: /\n' + (f'Sitemap: {DOMAIN}/sitemap.xml\n' if indexed else ''))
    write('_headers', "/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Content-Security-Policy: default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\n" + ('' if indexed else '  X-Robots-Tag: noindex, follow\n'))
    print(f'Built {len(routes)} pages, {len(grants)} grants. Live: {live}. Search engines allowed: {indexed}.')
    return routes


if __name__ == '__main__':
    build()
