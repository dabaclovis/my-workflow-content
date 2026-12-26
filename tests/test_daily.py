from pathlib import Path
import sys,json,unittest,copy,tempfile
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import build,daily
class Daily(unittest.TestCase):
    def setUp(self):
        self.q=json.loads((ROOT/'data/daily-queue.json').read_text())
        self.tools=build.validate_catalog(json.loads((ROOT/'data/catalog.json').read_text()))
    def test_queue(self):
        self.assertEqual(len(self.q['batches']),30)
        for b in self.q['batches']:
            daily.validate_batch(b,build.url_valid,build.validate_catalog)
            self.assertTrue(daily.csv_bytes(b['template']).startswith(b'\xef\xbb\xbf'))
    def test_review_visibility(self):
        b=copy.deepcopy(self.q['batches'][0]);b.update(date='2026-12-26',reviewStatus='pending',reviewedAt=None)
        with tempfile.TemporaryDirectory() as d:
            r=Path(d);(r/'data').mkdir();p=r/'data/daily-content.json'
            p.write_text(json.dumps({'schemaVersion':1,'batches':[b]}))
            results=daily.load_daily(r,build.url_valid,build.validate_catalog,build.CONTENT,self.tools,False);self.assertEqual(len(results),1)
            html,_=build.homepage(self.tools,True,results);self.assertIn(b['template']['name'],html);self.assertIn('data:text/csv;base64,',html);self.assertIn('Under review',html)
            self.assertEqual(daily.load_daily(r,build.url_valid,build.validate_catalog,build.CONTENT,self.tools,True),[])
            b.update(reviewStatus='approved',reviewedAt='2026-12-26')
            p.write_text(json.dumps({'schemaVersion':1,'batches':[b]}))
            self.assertEqual(len(daily.load_daily(r,build.url_valid,build.validate_catalog,build.CONTENT,self.tools,True)),1)
    def test_formula(self):
        b=copy.deepcopy(self.q['batches'][0]);b['template']['rows'][0][0]='=2+2'
        with self.assertRaises(ValueError):daily.csv_bytes(b['template'])
