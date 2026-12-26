#!/usr/bin/env python3
"""Build BizLaunch Hub into public/ and an offline-safe standalone preview."""
import base64, json, os, re, shutil, sys
from daily import load_daily, csv_bytes
from pathlib import Path
from html import escape
from urllib.parse import urlsplit, quote
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public'
CONFIG=json.loads((ROOT/'site.config.json').read_text())
CONTENT=json.loads((ROOT/'data/content.json').read_text())
CSS=(ROOT/'assets/style.css').read_text()
JS=(ROOT/'assets/app.js').read_text()
NAME=CONFIG['name']; DOMAIN=CONFIG['url'].rstrip('/'); EMAIL=CONFIG['contactEmail']; APPROVED=CONFIG.get('launchApproved') is True and os.environ.get('CONTEXT')=='production'
E=lambda x:escape(str(x),quote=True)
CATS=['Launch & Ops','Marketing & Content','Sales & Finance']
def url_valid(v):
    if not isinstance(v,str) or len(v)>1800 or re.search(r'[\s\\<>\x00-\x1f]',v):return False
    try:
        u=urlsplit(v); return u.scheme=='https' and bool(u.hostname) and not u.username and not u.password and u.port in (None,443) and '.' in u.hostname and bool(re.fullmatch(r'[A-Za-z0-9.-]+',u.hostname))
    except ValueError:return False
def validate_catalog(data):
    if not isinstance(data,list) or not 1<=len(data)<=500:raise ValueError('Catalog must contain 1–500 rows')
    seen=set(); clean=[]
    for n,row in enumerate(data,1):
        if not isinstance(row,dict):raise ValueError(f'Row {n}: expected object')
        def field(k,minimum,maximum):
            v=row.get(k,'')
            if not isinstance(v,str):raise ValueError(f'Row {n}: invalid {k}')
            v=' '.join(v.split())
            if not minimum<=len(v)<=maximum or re.search(r'[<>\x00-\x1f]',v):raise ValueError(f'Row {n}: invalid {k}')
            return v
        name=field('name',2,100);cat=field('category',2,70);desc=field('desc',10,500);url=row.get('url')
        if cat not in CATS or not url_valid(url):raise ValueError(f'Row {n}: category or URL invalid')
        if name.casefold() in seen:raise ValueError(f'Row {n}: duplicate name')
        seen.add(name.casefold())
        clean.append(dict(name=name,category=cat,desc=desc,url=url,affiliate=row.get('affiliate') is True))
    return clean
def brand(home):
    return f'<a href="{home}" class="brand" aria-label="BizLaunch Hub home"><span class="mark" aria-hidden="true"></span><span>BizLaunch <em>Hub</em></span></a>'
POLICIES=[
 ('privacy','Privacy Policy',[
  ('Site use','This informational website does not currently include a checkout, account, newsletter submission or contact form. Search and the launch checklist run in your browser and do not transmit your entries to us.'),
  ('Hosting and links','Our hosting provider may process ordinary request and security logs. When you follow an external link, that provider controls its own privacy practices. We do not include analytics or advertising scripts in this version.'),
  ('Email correspondence',f'If you email us, we receive the information you choose to provide and use it to respond to your request. We retain it as reasonably necessary to respond or meet applicable obligations. Do not send passwords, financial records or sensitive personal information. Contact <a href="mailto:{E(EMAIL)}">{E(EMAIL)}</a> for privacy questions or requests.'),
  ('Changes','This notice must be updated if account creation, tracking, payment processing or newsletter collection is added.')]),
 ('terms','Terms of Use',[
  ('Informational resources','The site provides general business education and planning resources. It does not provide legal, tax, accounting, investment or personalized professional advice. Requirements and outcomes depend on your circumstances. Verify relevant information with qualified professionals.'),
  ('Templates and availability','The five template concepts and bundle are shown with proposed prices for feedback. No payment or digital delivery is available through this preview. Purchasing terms and licenses will be provided before accepting orders.'),
  ('External tools','Third-party tools are operated by their providers. Check current prices, features and terms directly with each provider. We do not guarantee results or availability.'),
  ('Permissions','Use the downloadable launch checklist for your own planning. Do not misrepresent its authorship or distribute it commercially without permission. Nothing in these terms limits rights that cannot lawfully be restricted.')]),
 ('copyright','Copyright & Editorial Policy',[
  ('Original editorial work','Guides and descriptions are written in original wording. Product covers are original conceptual illustrations, not screenshots of finished paid products. We do not claim personal testing of third-party software.'),
  ('Third-party names','Third-party names identify relevant software; their trademarks belong to their respective owners. We do not imply sponsorship or endorsement. Before publishing new assets, verify their source and reuse permission.'),
  ('Rights and corrections',f'If you believe a page infringes your rights or contains an error, email <a href="mailto:{E(EMAIL)}">{E(EMAIL)}</a> with the affected URL, the relevant details and a way to contact you. We will review and correct or remove material as appropriate.')]),
 ('disclosure','Affiliate Disclosure',[
  ('How links are identified','Some future links may earn us a commission. A link identified as an affiliate link will carry a nearby disclosure. The initial catalog contains ordinary links to provider websites; no affiliate relationship is represented for those entries.'),
  ('Editorial independence','A paid relationship does not establish the suitability or quality of a tool. Compare alternatives and verify current details directly with providers.'),
  ('Product concepts','Proposed template prices are not live offers. This preview does not accept payment or claim that the products are available for download.')])
]
def policy_href(slug,preview):return '#'+slug if preview else '/'+slug+'/'
def home_anchor(anchor,preview,home):return ('#' if preview or home else '/#')+anchor
def footer(preview,home):
    h=lambda x:home_anchor(x,preview,home)
    urls=''.join(f'<li><a href="{policy_href(x,preview)}">{E(t)}</a></li>' for x,t,_ in POLICIES)
    return f'<footer class="footer"><div class="wrap footer-grid"><div>{brand("#home" if preview or home else "/")}<p>Practical guides, template concepts and software resources for small businesses.</p></div><div><h2>Resources</h2><ul><li><a href="{h("tutorials")}">Free tutorials</a></li><li><a href="{h("free-templates")}">Free templates</a></li><li><a href="{h("products")}">Template concepts</a></li><li><a href="{h("tools")}">Software tools</a></li><li><a href="{h("checklist")}">Launch checklist</a></li></ul></div><div><h2>Company</h2><ul><li><a href="{h("about")}">About</a></li><li><a href="{h("contact")}">Contact</a></li><li><a href="{h("sitemap") if preview else "/sitemap/"}">Sitemap</a></li></ul></div><div><h2>Policies</h2><ul>{urls}</ul></div></div><div class="wrap footer-bottom"><span>© 2026 BizLaunch Hub</span><span>Independent educational resources. Product concepts are not live offers.</span></div></footer>'
def shell(title,description,body,path='/',preview=False,home=False):
    h=lambda x:home_anchor(x,preview,home)
    indexed=APPROVED and not preview and path!='/404.html'
    meta=f'<meta name="robots" content="{"index, follow" if indexed else "noindex, follow"}">'
    canonical=f'{DOMAIN}{path}'
    headassets=f'<style>{CSS}</style>' if preview else '<link rel="stylesheet" href="/assets/style.css">'
    favicon=(ROOT/'assets/favicon.png').read_bytes()
    fav='data:image/png;base64,'+base64.b64encode(favicon).decode() if preview else '/assets/favicon.png'
    script=f'<script>{JS}</script>' if preview else '<script defer src="/assets/app.js"></script>'
    note='<div class="preview-note">Preview · Template concepts are not yet available for purchase.</div>' if not indexed else ''
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{E(title)}</title><meta name="description" content="{E(description)}">{meta}<link rel="canonical" href="{E(canonical)}"><meta property="og:type" content="website"><meta property="og:title" content="{E(title)}"><meta property="og:description" content="{E(description)}"><meta property="og:url" content="{E(canonical)}"><meta property="og:image" content="{E(DOMAIN)}/assets/share-card.png"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#172945"><link rel="icon" href="{fav}" type="image/png">{headassets}</head><body><a href="#main" class="skip">Skip to content</a><header class="header" id="home"><div class="wrap nav">{brand(h("home"))}<nav aria-label="Main navigation"><a href="{h("tutorials")}">Tutorials</a><a href="{h("free-templates")}">Templates</a><a href="{h("tools")}">Tools</a><a href="{h("about")}">About</a><a href="{h("contact")}">Contact</a></nav><a class="nav-cta" href="{h("checklist")}">Free checklist</a></div></header>{note}{body}{footer(preview,home)}{script}</body></html>'''
def mail(subject):return 'mailto:'+EMAIL+'?subject='+quote(subject)
def attr_search(cat,*text):return f'data-category="{E(cat)}" data-search-item="{E(" ".join(text))}"'
def tutorial_card(t,index,preview):
    cat=t['category']; steps=''.join(f'<li><strong>{E(a)}</strong> — {E(b)}</li>' for a,b in t['steps']); sources=''.join(f'<li><a href="{E(u)}" rel="noopener noreferrer" target="_blank">{E(n)}</a></li>' for n,u in t.get('sources',[]))
    action=f'<details id="{E(t["id"])}"><summary>Read guide</summary><ol>{steps}</ol>{"<p>Official resources:</p><ul>"+sources+"</ul>" if sources else ""}</details>' if preview else f'<div class="action"><a href="/guides/{E(t["id"])}/">Read guide →</a><span class="read-time">{E(t["duration"])}</span></div>'
    return f'<article class="card guide" {attr_search(cat,t["title"],t["summary"],cat)}><div class="card-body"><div class="icon-tile" aria-hidden="true">{["✓","↗","≋"][index]}</div><p class="meta">{E(cat)}</p><h3>{E(t["title"])}</h3><p>{E(t["summary"])}</p>{action}</div></article>'
def product_card(p):
    cat=p['category'];return f'<article class="card product" {attr_search(cat,p["name"],p["desc"],cat,p["tools"])}><div class="template-cover {E(p["style"])}" aria-hidden="true"><div><div class="cover-name">{E(p["cover"])}</div><small>Template concept</small></div><div class="mock-doc"><i></i><i></i><i></i><b></b><i></i></div></div><div class="card-body"><p class="meta">{E(cat)}</p><h3>{E(p["name"])}</h3><p>{E(p["desc"])}</p><p class="tool-stack">{E(p["tools"])}</p><div class="action"><span class="price">${p["price"]}<small> proposed</small></span><a class="button secondary" href="{E(mail("Availability inquiry: "+p["name"]))}">Ask about it</a></div></div></article>'
def tool_card(t):
    cat=t['category'];initial=''.join(x[0].upper() for x in t['name'].split()[:2]);aff=t['affiliate']
    return f'<article class="card tool" {attr_search(cat,t["name"],t["desc"],cat)}><div class="card-body"><div class="tool-top"><span class="tool-initial" aria-hidden="true">{E(initial)}</span><div><p class="meta">{E(cat)}</p><h3>{E(t["name"])}</h3></div></div><p>{E(t["desc"])}</p><div class="action"><a href="{E(t["url"])}" target="_blank" rel="noopener noreferrer{" sponsored nofollow" if aff else ""}">Visit provider ↗</a>{"<span class=read-time>Affiliate link</span>" if aff else ""}</div></div>{"<p class=disclosure>We may earn a commission from this link.</p>" if aff else ""}</article>'
def policy_body(sections,heading='h2'):
    return ''.join(f'<{heading}>{E(h)}</{heading}><p>{b}</p>' for h,b in sections)
def sitemap_links(preview):
    return '<ul>' + ''.join(f'<li><a href="{u}">{E(t)}</a></li>' for t,u in [('Home','#home' if preview else '/'),('Tutorials','#tutorials' if preview else '/#tutorials'),('Templates','#products' if preview else '/#products'),('Tools','#tools' if preview else '/#tools'),('Checklist','#checklist' if preview else '/#checklist'),('About','#about' if preview else '/#about'),('Contact','#contact' if preview else '/#contact')]+[(t,policy_href(x,preview)) for x,t,_ in POLICIES])+'</ul>'
def free_template_card(b,preview):
    t=b['template']; payload=base64.b64encode(csv_bytes(t)).decode()
    href='data:text/csv;base64,'+payload if preview else '/downloads/'+t['id']+'.csv'
    pending=' · Under review' if b['reviewStatus']=='pending' else ''
    return f'<article class="card" {attr_search(t["category"],t["name"],t["description"],t["category"])}><div class="card-body"><p class="meta">{E(t["category"])}{E(pending)}</p><h3>{E(t["name"])}</h3><p>{E(t["description"])}</p><p>{E(t["instructions"])}</p><div class="action"><span class="read-time">Free CSV · {E(b["date"])}</span><a class="button secondary" href="{E(href)}" download="{E(t["id"])}.csv">Download ↓</a></div></div></article>'
def homepage(tools,preview,daily=None):
    daily=daily or []
    added_guides=[b['tutorial'] for b in daily]
    added_tools=[b['tool'] for b in daily]
    tools=added_tools+tools
    all_guides=added_guides+CONTENT['tutorials']
    free_cards=''.join(free_template_card(b,preview) for b in daily)
    free_section=f'<section id="free-templates" class="section" data-results-section><div class="wrap"><div class="section-head"><div><h2>Free downloadable templates</h2><p>Original editable CSV worksheets for small business planning. No purchase or account required.</p></div></div><div class="grid">{free_cards}</div><p class="empty" {"hidden" if daily else ""}>{"No matching templates." if daily else "New free templates will appear here after editorial review."}</p></div></section>'

    tutorials=''.join(tutorial_card(t,i%3,preview) for i,t in enumerate(all_guides))
    products=''.join(product_card(p) for p in CONTENT['products'])
    toolcards=''.join(tool_card(t) for t in tools)
    checks=''.join(f'<label><input type="checkbox"><span>{E(t)}</span></label>' for t in ['Define your business idea','Research registration requirements','Organize banking and records','Plan your first month of marketing'])
    chips=''.join(f'<button class="chip" type="button" data-filter="{E(v)}" aria-pressed="{str(v=="all").lower()}">{E("All resources" if v=="all" else v)}</button>' for v in ['all']+CATS)
    cktext='BizLaunch Hub — Small Business Launch Checklist\n\n'+'\n'.join(f'[ ] {x}' for x in CONTENT['checklist'])+'\n\nGeneral educational planning only. Verify requirements for your location.\n'
    download='data:text/plain;base64,'+base64.b64encode(cktext.encode()).decode() if preview else '/downloads/launch-checklist.txt'
    policies=''.join(f'<details id="{slug}"><summary>{E(t)}</summary>{policy_body(s,"h3")}</details>' for slug,t,s in POLICIES)
    inline=f'<section class="inline-policies" aria-label="Site policies"><div class="wrap"><h2>Site information</h2>{policies}<details id="sitemap"><summary>HTML sitemap</summary>{sitemap_links(True)}</details></div></section>' if preview else ''
    body=f'''<main id="main"><section class="hero"><div class="wrap hero-grid"><div><p class="eyebrow">Small business resource hub</p><h1>Build your business.<br><span>One smart step at a time.</span></h1><p class="lead">Practical guides, digital template concepts, and trusted starting points for the tools you need to launch and run a small business.</p><div class="hero-actions"><a class="button light" href="#tutorials">Start with free guides →</a><a class="button outline-light" href="#products">Explore templates</a></div><p class="hero-note">Free guides · No account required · Independent resources</p></div><aside class="roadmap" aria-label="Interactive launch roadmap"><div class="roadmap-top"><div><h2 class="roadmap-title">Your launch roadmap</h2><small>Check off your first four milestones.</small></div><span class="roadmap-icon" aria-hidden="true">✓</span></div><progress class="progress-track" id="progress" max="4" value="0" aria-label="Launch progress"></progress><p class="progress-text" id="progressText" aria-live="polite">0 of 4 steps complete</p><div class="roadmap-list">{checks}</div><a href="#checklist">Download the full checklist →</a></aside></div></section>
    <div class="quickbar"><div class="wrap quickbar-inner"><p>Find a resource</p><form class="search" role="search" id="searchForm"><label class="sr" for="siteSearch">Search guides, templates and tools</label><input type="search" id="siteSearch" placeholder="Search guides, templates, tools…" autocomplete="off"><button type="button" id="clearSearch" hidden>Clear</button></form><p class="search-count" id="searchCount" role="status" aria-live="polite">{len(all_guides)+len(CONTENT['products'])+len(tools)+len(daily)} resources</p></div></div>
    <section id="tutorials" class="section" data-results-section><div class="wrap"><div class="section-head"><div><p class="eyebrow">Learn for free</p><h2>Start with a practical guide</h2><p>Clear steps for launching, marketing and managing your business.</p></div></div><div class="category" role="group" aria-label="Filter all resources">{chips}</div><div class="grid">{tutorials}</div><p class="empty" hidden>No matching guides. Try another search or category.</p></div></section>
    {free_section}
    <section id="products" class="section tint" data-results-section><div class="wrap"><div class="section-head"><div><h2>Digital template collection</h2><p>Five planned products designed to simplify recurring tasks. Proposed prices shown; nothing is for sale yet.</p></div></div><div class="grid">{products}</div><p class="empty" hidden>No matching templates.</p><div class="bundle" id="vault"><div><h3>Complete Small Business Launch Vault</h3><p>Proposed bundle of all five template concepts, from client onboarding to website launch.</p></div><div class="deal"><span class="price">$149 <small>proposed</small></span><a class="button light" href="{E(mail("Availability inquiry: Launch Vault"))}">Ask about the bundle →</a></div></div></div></section>
    <section id="tools" class="section" data-results-section><div class="wrap"><div class="section-head"><div><h2>Tools for your business</h2><p>Explore providers and compare current features, pricing and terms directly.</p></div></div><p class="disclosure">Links may be affiliate links when identified. <a href="{policy_href("disclosure",preview)}">Read our disclosure.</a></p><div class="grid tool-grid">{toolcards}</div><p class="empty" hidden>No matching tools.</p></div></section>
    <section class="wrap" id="checklist"><div class="download"><div><h2>Your free small business launch checklist</h2><p>Download six practical planning steps. No email, registration or payment needed.</p></div><a class="button" href="{E(download)}" download="bizlaunch-launch-checklist.txt">Download checklist ↓</a></div></section>
    <section class="section"><div class="wrap contact-grid"><article class="contact-card" id="about"><h2>About BizLaunch Hub</h2><p>We help solo founders, freelancers and small business owners organize practical, repeatable business systems. Our guides are educational and our software descriptions are independent starting points.</p><a href="{policy_href("copyright",preview)}">Editorial standards →</a></article><article class="contact-card" id="contact"><h2>Get in touch</h2><p>Questions about templates, partnerships, corrections or copyright concerns? Send us an email. This website does not collect contact form submissions.</p><a class="button secondary" href="mailto:{E(EMAIL)}">Email {E(EMAIL)}</a></article></div></section>{inline}</main>'''
    return shell('BizLaunch Hub | Small Business Guides, Templates & Tools','Practical business guides, downloadable launch checklist, digital template concepts and software resources for small businesses.',body,preview=preview,home=True),cktext
def write(path,contents):
    dest=OUT/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(contents,encoding='utf-8')
def main():
    tools=validate_catalog(json.loads((ROOT/'data/catalog.json').read_text()))
    daily=load_daily(ROOT,url_valid,validate_catalog,CONTENT,tools,os.environ.get('CONTEXT')=='production')
    if OUT.exists():shutil.rmtree(OUT)
    OUT.mkdir()
    for name in ['style.css','app.js','favicon.png','share-card.png']:
        (OUT/'assets').mkdir(exist_ok=True);shutil.copy2(ROOT/'assets'/name,OUT/'assets'/name)
    home,checklist=homepage(tools,False,daily);write('index.html',home);write('downloads/launch-checklist.txt',checklist)
    routes=['/']
    for b in daily:
        (OUT/'downloads').mkdir(exist_ok=True)
        (OUT/'downloads'/(b['template']['id']+'.csv')).write_bytes(csv_bytes(b['template']))
    for t in [b['tutorial'] for b in daily]+CONTENT['tutorials']:
        path='/guides/'+t['id']+'/'
        steps=''.join(f'<h2>{i}. {E(a)}</h2><p>{E(b)}</p>' for i,(a,b) in enumerate(t['steps'],1))
        links=''.join(f'<li><a href="{E(u)}" target="_blank" rel="noopener noreferrer">{E(n)}</a></li>' for n,u in t.get('sources',[]))
        body=f'<main id="main" class="wrap article"><a class="back" href="/#tutorials">← All guides</a><h1>{E(t["title"])}</h1><p>{E(t["summary"])}</p>{steps}{"<h2>Official resources</h2><ul>"+links+"</ul>" if links else ""}<p>General educational information; verify requirements and assumptions for your circumstances.</p></main>'
        write(path.strip('/')+'/index.html',shell(t['title']+' | '+NAME,t['summary'],body,path));routes.append(path)
    for slug,title,sections in POLICIES:
        path='/'+slug+'/'
        body=f'<main id="main" class="wrap article"><a href="/" class="back">← Back to home</a><h1>{E(title)}</h1><p class="date">Updated {E(CONFIG["policyUpdated"])}</p>{policy_body(sections)}</main>'
        write(slug+'/index.html',shell(title+' | '+NAME,'Information about '+NAME+' '+title.lower()+'.',body,path));routes.append(path)
    body='<main id="main" class="wrap article"><h1>HTML sitemap</h1>'+sitemap_links(False)+'<h2>Guides</h2><ul>'+''.join(f'<li><a href="/guides/{E(t["id"])}/">{E(t["title"])}</a></li>' for t in [b['tutorial'] for b in daily]+CONTENT['tutorials'])+'</ul></main>'
    write('sitemap/index.html',shell('Sitemap | '+NAME,'Navigate the pages and resources of BizLaunch Hub.',body,'/sitemap/'));routes.append('/sitemap/')
    write('404.html',shell('Page not found | '+NAME,'The requested page could not be found.','<main id="main" class="wrap article"><h1>Page not found</h1><p>The page may have moved.</p><a class="button primary" href="/">Go home</a></main>','/404.html'))
    write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+(''.join('<url><loc>'+E(DOMAIN+r)+'</loc></url>' for r in routes) if APPROVED else '')+'</urlset>\n')
    write('robots.txt','User-agent: *\nAllow: /\n'+('Sitemap: '+DOMAIN+'/sitemap.xml\n' if APPROVED else '# Review build: pages use noindex, follow.\n'))
    write('_headers','/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Content-Security-Policy: default-src \'self\'; script-src \'self\'; style-src \'self\'; img-src \'self\' data:; object-src \'none\'; base-uri \'none\'; frame-ancestors \'none\'; form-action \'none\'\n'+('' if APPROVED else '  X-Robots-Tag: noindex, follow\n')+'/assets/*\n  Cache-Control: public, max-age=3600\n')
    preview,_=homepage(tools,True,daily)
    (ROOT/'BizLaunch-Hub-Preview.html').write_text(preview,encoding='utf-8')
    print(f'Built {len(routes)} routes + 404; {len(tools)} tools; {len(CONTENT["products"])} template concepts; indexing={APPROVED}.')
if __name__=='__main__':main()
