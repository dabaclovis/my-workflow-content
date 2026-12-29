import json, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import build

SITES = json.loads((ROOT / 'sites.json').read_text())
PAGE = '''---
title: "A <b>test</b>"
summary: "Short."
checked_on: "2026-12-29"
sources: [{"title": "SBA", "url": "https://www.sba.gov/"}]
---
## Steps

1. One

2. Two <script>

| A | B |
|---|---|
| 1 | [x](javascript:alert) |
'''


class BuildTest(unittest.TestCase):
    def make(self, text, name='a-test.md'):
        folder = Path(tempfile.mkdtemp())
        (folder / 'content').mkdir()
        (folder / 'content' / name).write_text(text)
        build.build(SITES['smallbiz'], folder / 'content', folder / 'dist')
        return folder / 'dist'

    def test_site_follows_the_branch(self):
        self.assertEqual(build.pick_site(SITES, {'BRANCH': 'hustles'}), 'hustles')
        self.assertEqual(build.pick_site(SITES, {'BRANCH': 'claude/x', 'URL': 'https://organize.brotherfall.com'}), 'organize')

    def test_page_is_built_and_escaped(self):
        html = (self.make(PAGE) / 'a-test' / 'index.html').read_text()
        self.assertIn('<ol><li>One</li><li>Two &lt;script&gt;</li></ol>', html)
        self.assertIn('<td>x</td>', html)
        self.assertIn('https://www.sba.gov/', html)
        self.assertNotIn('<b>', html)

    def test_bad_pages_stop_the_build(self):
        for text, name in ((PAGE.replace('https://www', 'http://www'), 'a.md'), (PAGE.replace('Short.', ''), 'a.md'), (PAGE, 'about.md')):
            with self.assertRaises(ValueError):
                self.make(text, name)

    def test_live_content_is_valid(self):
        for path in (ROOT / 'content').glob('*.md'):
            build.parse_page(path)


if __name__ == '__main__':
    unittest.main()
