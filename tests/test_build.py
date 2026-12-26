import sys,json,unittest
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import build
class Page(HTMLParser):
    def __init__(self):super().__init__();self.links=[];self.ids=set();self.h1=0;self.robots=[];self.og=False
    def handle_starttag(self,t,a):
        a=dict(a)
        if t=='h1':self.h1+=1
        if 'id' in a:
            if a['id'] in self.ids:raise AssertionError('Duplicate ID: '+a['id'])
            self.ids.add(a['id'])
        if t=='meta' and a.get('name')=='robots':self.robots.append(a.get('content'))
        if t=='meta' and a.get('property')=='og:image':self.og=True
        for k in ('href','src'):
            if k in a:self.links.append(a[k])
class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):build.main()
    def test_catalog(self):
        self.assertEqual(len(build.validate_catalog(json.loads((ROOT/'data/catalog.json').read_text()))),6)
    def test_catalog_unsafe(self):
        row={'name':'Testing tool','category':'Launch & Ops','desc':'Original test description','url':'javascript:alert(1)'}
        with self.assertRaises(ValueError):build.validate_catalog([row])
        row['url']='https://example.com/'
        with self.assertRaises(ValueError):build.validate_catalog([row,row])
        row['desc']='<script>alert(1)</script>'
        with self.assertRaises(ValueError):build.validate_catalog([row])
        with self.assertRaises(ValueError):build.validate_catalog([])
    def test_pages(self):
        pages=list(build.OUT.rglob('*.html'));self.assertEqual(len(pages),10)
        parsed={}
        for path in pages:
            page=Page();page.feed(path.read_text());parsed[path]=page
            self.assertEqual(page.h1,1);self.assertTrue(page.og);self.assertEqual(page.robots,['noindex, follow'] if not build.APPROVED or path.name=='404.html' else ['index, follow'])
        for path,page in parsed.items():
            for link in page.links:
                if link.startswith('#'):self.assertIn(link[1:],page.ids,(path,link))
                elif link.startswith('/'):
                    u=urlsplit(link);target=build.OUT/u.path.lstrip('/')
                    if target.is_dir():target=target/'index.html'
                    self.assertTrue(target.exists(),(path,link))
                    if u.fragment:self.assertIn(u.fragment,parsed[target].ids,(path,link))
        self.assertEqual(len(ET.parse(build.OUT/'sitemap.xml').getroot()),9 if build.APPROVED else 0)
    def test_preview(self):
        s=(ROOT/'BizLaunch-Hub-Preview.html').read_text();page=Page();page.feed(s)
        for link in page.links:
            if link.startswith('#'):self.assertIn(link[1:],page.ids,link)
        self.assertEqual(s.count('data-search-item='),14)
        self.assertIn('data:text/plain;base64,',s);self.assertIn('Download checklist',s)
        self.assertNotIn('Message sent!',s);self.assertNotIn('Buy Template',s);self.assertIn('Ask about it',s)
    def test_workflow_safe(self):
        w=json.loads((ROOT/'n8n/bizlaunch-hub-workflow.json').read_text())
        self.assertFalse(w['active']);self.assertFalse(any('github' in n['type'].lower() for n in w['nodes']))
        self.assertIn('canWrite:false',w['nodes'][-1]['parameters']['jsCode'])
if __name__=='__main__':unittest.main()
