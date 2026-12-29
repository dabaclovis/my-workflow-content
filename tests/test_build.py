import json, re, sys, tempfile, unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import build

GRANT = '''---
type: "grant"
title: "Rural <b>energy</b> grant"
summary: "Money for energy upgrades."
agency: "Test Agency"
award_floor: null
award_ceiling: 25000
closes_on: "2099-01-31"
source_url: "https://www.grants.gov/search-results-detail/1"
last_checked: "2026-12-29"
---
## Who can apply

- Small businesses
- **Rural** firms <script>alert(1)</script>

[Good](https://example.com/a) and [bad](javascript:alert(1))

1. Read it
2. Apply
'''


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.ids, self.h1, self.robots = [], [], 0, None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.h1 += tag == 'h1'
        if 'id' in a:
            self.ids.append(a['id'])
        if a.get('name') == 'robots':
            self.robots = a['content']
        self.links += [a[k] for k in ('href', 'src') if k in a]


class BuildTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root, self.out = Path(tmp.name), Path(tmp.name) / 'dist'
        (self.root / 'content').mkdir()
        (self.root / 'public/files').mkdir(parents=True)
        (self.root / 'public/files/form.pdf').write_bytes(b'%PDF')

    def put(self, slug='rural-energy', text=GRANT):
        (self.root / f'content/{slug}.md').write_text(text)

    def run_build(self, context='production'):
        build.build(self.root, self.out, context)

    def test_repository_builds_in_both_modes(self):
        for context in ('production', 'deploy-preview'):
            build.build(ROOT, self.out, context)

    def test_links_ids_and_headings(self):
        self.put()
        self.run_build()
        pages = {}
        for path in self.out.rglob('*.html'):
            page = Page()
            page.feed(path.read_text())
            pages[path] = page
            self.assertEqual(page.h1, 1, path)
            self.assertEqual(len(page.ids), len(set(page.ids)), path)
        for path, page in pages.items():
            for link in page.links:
                if link.startswith(('https:', 'mailto:')):
                    continue
                u = urlsplit(link)
                target = self.out / u.path.lstrip('/') if u.path else path
                target = target / 'index.html' if target.is_dir() else target
                self.assertTrue(target.exists(), (path, link))
                if u.fragment:
                    self.assertIn(u.fragment, pages[target].ids, (path, link))

    def test_grant_page_is_safe_and_complete(self):
        self.put()
        self.run_build()
        html = (self.out / 'rural-energy/index.html').read_text()
        self.assertIn('Up to $25,000', html)
        self.assertIn('January 31, 2099', html)
        self.assertIn('<ol><li>Read it</li><li>Apply</li></ol>', html)
        self.assertIn('href="https://example.com/a"', html)
        for bad in ('<script>alert', '<b>energy', 'javascript:'):
            self.assertNotIn(bad, html)
        self.assertTrue((self.out / 'files/form.pdf').exists())

    def test_samples_stay_off_the_live_site(self):
        self.put(text=GRANT.replace('type: "grant"', 'type: "grant"\nsample: true'))
        self.run_build('deploy-preview')
        self.assertTrue((self.out / 'rural-energy').exists())
        self.run_build()
        self.assertFalse((self.out / 'rural-energy').exists())

    def test_search_engines_wait_for_launch(self):
        self.put()
        original = build.CONFIG['launchApproved']
        self.addCleanup(build.CONFIG.__setitem__, 'launchApproved', original)
        for approved, context, expected in ((False, 'production', False), (True, 'deploy-preview', False), (True, 'production', True)):
            build.CONFIG['launchApproved'] = approved
            self.run_build(context)
            page = Page()
            page.feed((self.out / 'index.html').read_text())
            self.assertEqual(page.robots.startswith('index'), expected)
            self.assertEqual('<loc>' in (self.out / 'sitemap.xml').read_text(), expected)

    def test_bad_pages_stop_the_build(self):
        cases = {
            'no front matter': GRANT.replace('---\n', '', 1),
            'bad date': GRANT.replace('2099-01-31', '2099-02-31'),
            'bad link': GRANT.replace('https://www.grants.gov', 'http://www.grants.gov'),
            'text amount': GRANT.replace('25000', '"25000"'),
            'missing agency': re.sub(r'agency: .*\n', '', GRANT),
        }
        for name, text in cases.items():
            with self.subTest(name), self.assertRaises(ValueError):
                self.put(text=text)
                self.run_build()
        self.put()
        for slug in ('grants', 'Bad_Name'):
            with self.subTest(slug), self.assertRaises(ValueError):
                self.put(slug)
                try:
                    self.run_build()
                finally:
                    (self.root / f'content/{slug}.md').unlink()

    def test_downloads(self):
        self.run_build()
        for t in build.load_json('templates.json'):
            self.assertTrue((self.out / f'downloads/{t["id"]}.csv').read_bytes().startswith(b'\xef\xbb\xbf'))
        with self.assertRaises(ValueError):
            build.template_csv({'id': 'x', 'name': 'x', 'category': 'Launch & Ops', 'headers': ['a'], 'rows': [['=1+1']]})


if __name__ == '__main__':
    unittest.main()
