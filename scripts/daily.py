"""Validate and render daily additions; pending items visible only in review builds."""
import re,csv,io,json
from pathlib import Path
from datetime import date
CATS={"Launch & Ops","Marketing & Content","Sales & Finance"}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def txt(v,lo,hi):
    require(isinstance(v,str) and lo<=len(v)<=hi and not re.search(r'[<>\x00-\x1f]',v),'Invalid daily text')
    return v
def slug(v):
    require(isinstance(v,str) and re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*',v) and len(v)<=100,'Invalid ID')
    return v
def csv_bytes(t):
    require(isinstance(t.get('headers'),list) and 2<=len(t['headers'])<=15,'Invalid columns')
    require(isinstance(t.get('rows'),list) and 1<=len(t['rows'])<=30,'Invalid rows')
    data=[t['headers']]+t['rows']
    for r in data:
        require(isinstance(r,list) and len(r)==len(t['headers']),'CSV row width mismatch')
        for cell in r:
            txt(cell,0,300)
            require(not re.match(r'\s*[=+\-@\t\r\n]',cell),'Unsafe spreadsheet formula')
    stream=io.StringIO(newline='');csv.writer(stream).writerows(data)
    return ('\ufeff'+stream.getvalue()).encode()
def validate_batch(b,url_valid,validate_catalog):
    slug(b['key']);t=b['template'];g=b['tutorial'];v=b['tool']
    slug(t['id']);slug(g['id'])
    require(t['category'] in CATS and g['category'] in CATS and v['category'] in CATS,'Invalid category')
    for k in ['name','description','instructions']:txt(t[k],3,700)
    csv_bytes(t)
    for k in ['title','summary','duration']:txt(g[k],3,700)
    require(isinstance(g['steps'],list) and 3<=len(g['steps'])<=10,'Invalid tutorial steps')
    for step in g['steps']:
        require(isinstance(step,list) and len(step)==2,'Invalid tutorial step')
        txt(step[0],2,100);txt(step[1],10,900)
    for n,u in g.get('sources',[]):txt(n,2,100);require(url_valid(u),'Invalid tutorial source')
    require(v.get('affiliate') is False,'Daily tools must be ordinary non-affiliate links')
    validate_catalog([v])
def load_daily(root,url_valid,validate_catalog,base_content,tools,production_context):
    p=root/'data/daily-content.json';data=json.loads(p.read_text())
    require(data.get('schemaVersion')==1 and isinstance(data.get('batches'),list),'Invalid daily catalog')
    require(len(data['batches'])<=500,'Daily catalog limit reached (500 batches)')
    dates=set();keys=set();guides={r['id'] for r in base_content['tutorials']};names={r['name'].casefold() for r in tools};template_ids={r['id'] for r in base_content['products']};tnames={r['name'].casefold() for r in base_content['products']};gtitles={r['title'].casefold() for r in base_content['tutorials']}
    output=[]
    for b in data['batches']:
        validate_batch(b,url_valid,validate_catalog)
        d=b['date'];require(date.fromisoformat(d).isoformat()==d,'Invalid date')
        require(d not in dates and b['key'] not in keys,'Duplicate day or key')
        t=b['template'];g=b['tutorial'];v=b['tool']
        require(g['id'] not in guides and t['id'] not in template_ids and v['name'].casefold() not in names and t['name'].casefold() not in tnames and g['title'].casefold() not in gtitles,'Duplicate item')
        dates.add(d);keys.add(b['key']);guides.add(g['id']);template_ids.add(t['id']);names.add(v['name'].casefold());tnames.add(t['name'].casefold());gtitles.add(g['title'].casefold())
        require(b.get('reviewStatus') in ('pending','approved'),'Missing review status')
        if b['reviewStatus']=='approved':require(bool(b.get('reviewedAt')),'Approved batch requires review date')
        if not production_context or b['reviewStatus']=='approved':output.append(b)
    return sorted(output,key=lambda b:b['date'],reverse=True)
