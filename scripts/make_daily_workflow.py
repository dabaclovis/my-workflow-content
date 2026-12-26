import json,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
q=json.loads((ROOT/'data/daily-queue.json').read_text())
base=json.loads((ROOT/'data/content.json').read_text())
tools=json.loads((ROOT/'data/catalog.json').read_text())
allowed=[x['tool']['url'] for x in q['batches']]
nodes=[]; connections={}
def n(name,typ,params,pos,ver=1,**extra):
    nodes.append(dict(id=str(uuid.uuid5(uuid.NAMESPACE_URL,'bizlaunch:'+name)),name=name,type=typ,typeVersion=ver,position=pos,parameters=params,**extra))
def code(name,js,pos):n(name,'n8n-nodes-base.code',{'jsCode':js},pos,2)
def connect(a,b,index=0):
    main=connections.setdefault(a,{'main':[]})['main']
    while len(main)<=index:main.append([])
    main[index].append({'node':b,'type':'main','index':0})
def condition(name,field,pos):
    n(name,'n8n-nodes-base.if',{'conditions':{'options':{'caseSensitive':True,'typeValidation':'strict','version':2},'conditions':[{'id':str(uuid.uuid5(uuid.NAMESPACE_URL,name)),'leftValue':'={{ $json.'+field+' }}','rightValue':True,'operator':{'type':'boolean','operation':'true','singleValue':True}}],'combinator':'and'},'options':{}},pos,2.2)
def http(name,url,pos,method='GET',body=None):
    p=dict(method=method,url=url,authentication='genericCredentialType',genericAuthType='httpHeaderAuth',sendHeaders=True,headerParameters={'parameters':[{'name':'Accept','value':'application/vnd.github+json'},{'name':'X-GitHub-Api-Version','value':'2022-11-28'}]},options={'timeout':30000})
    if body:p.update(sendBody=True,contentType='json',specifyBody='json',jsonBody=body)
    n(name,'n8n-nodes-base.httpRequest',p,pos,4.2)
n('Manual test','n8n-nodes-base.manualTrigger',{},[-1040,-160])
n('Daily 7:30 AM Eastern','n8n-nodes-base.scheduleTrigger',{'rule':{'interval':[{'field':'cronExpression','expression':'0 30 7 * * *'}]}},[-1040,70],1.2)
code('Configure workflow','''// Start in demo preview. After testing, change sourceMode to "live" and writeMode to "stage".
const sourceMode="demo";
const writeMode="preview";
const ownerApprovedForStage=true;
if (!["demo","live"].includes(sourceMode)||!["preview","stage"].includes(writeMode))throw Error("Invalid mode");
if(sourceMode==="demo"&&writeMode==="stage")throw Error("Demo cannot stage");
const branch="bizlaunch-hub-review",owner="dabaclovis",repo="my-workflow-content";
const api="https://api.github.com/repos/"+owner+"/"+repo+"/contents/";
const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(date))throw Error("Invalid Eastern date");
return [{json:{sourceMode,writeMode,ownerApprovedForStage,branch,owner,repo,api,date,live:sourceMode==="live"}}];''',[-800,-40])
condition('Use live repository?','live',[-570,-40])
for i,(name,path) in enumerate([('Read queue','data/daily-queue.json'),('Read daily content','data/daily-content.json'),('Read existing guides','data/content.json'),('Read existing tools','data/catalog.json')]):
    http(name,'={{ $("Configure workflow").first().json.api + "'+path+'?ref=" + $("Configure workflow").first().json.branch }}',[-320+i*230,-180])
code('Demo data','return [{json:{queue:'+json.dumps({'schemaVersion':1,'batches':q['batches'][:2]},ensure_ascii=False)+',ledger:{schemaVersion:1,batches:[]},base:'+json.dumps(base,ensure_ascii=False)+',tools:'+json.dumps(tools,ensure_ascii=False)+',sha:null}}];',[-320,170])
js='''const c=$("Configure workflow").first().json;
const allowedUrls=new Set(ALLOWED);
const read=name=>{const x=$(name).first().json;if(x.encoding!=="base64"||!x.content||!x.sha)throw Error("Invalid repository file: "+name);return {data:JSON.parse(Buffer.from(x.content.replace(/\\s/g,""),"base64").toString("utf8")),sha:x.sha};};
let source;
if(c.sourceMode==="demo")source=$input.first().json;
else {const queue=read("Read queue"),ledger=read("Read daily content"),base=read("Read existing guides"),tools=read("Read existing tools");source={queue:queue.data,ledger:ledger.data,base:base.data,tools:tools.data,sha:ledger.sha};}
const {queue,ledger,base,tools,sha}=source;
function must(ok,msg){if(!ok)throw Error(msg)}
const validText=(v,min,max)=>typeof v==="string"&&v.length>=min&&v.length<=max&&!/[<>\\x00-\\x1f]/.test(v);
const id=v=>typeof v==="string"&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v.length<=100;
const cats=new Set(["Launch & Ops","Marketing & Content","Sales & Finance"]);
const norm=s=>s.trim().toLowerCase().replace(/\\s+/g," ");
const date=x=>typeof x==="string"&&/^\\d{4}-\\d{2}-\\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x+"T00:00:00Z").toISOString().slice(0,10)===x;
must(queue?.schemaVersion===1&&Array.isArray(queue.batches)&&queue.batches.length<=500,"Invalid queue");
must(ledger?.schemaVersion===1&&Array.isArray(ledger.batches)&&ledger.batches.length<500,"Invalid/at-capacity ledger");
must(Array.isArray(base?.products)&&Array.isArray(base?.tutorials)&&Array.isArray(tools),"Invalid existing catalog");
const seenKeys=new Set(),seenDates=new Set(),templateIds=new Set(base.products.map(x=>x.id)),templateNames=new Set(base.products.map(x=>norm(x.name))),guideIds=new Set(base.tutorials.map(x=>x.id)),guideTitles=new Set(base.tutorials.map(x=>norm(x.title))),toolNames=new Set(tools.map(x=>norm(x.name))),toolUrls=new Set(tools.map(x=>x.url.replace(/\\/$/,"").toLowerCase()));
function validate(b){
  const t=b?.template,g=b?.tutorial,v=b?.tool;
  must(id(b?.key)&&id(t?.id)&&id(g?.id),"Invalid IDs");
  must([t.category,g.category,v.category].every(x=>cats.has(x)),"Invalid category");
  must([t.name,t.description,t.instructions,g.title,g.summary,g.duration,v.name,v.desc].every(x=>validText(x,3,900)),"Invalid text");
  must(v.affiliate===false&&allowedUrls.has(v.url),"Unapproved provider URL or affiliate status");
  must(Array.isArray(t.headers)&&t.headers.length>=2&&t.headers.length<=15&&Array.isArray(t.rows)&&t.rows.length>=1&&t.rows.length<=30,"Invalid worksheet");
  for(const r of [t.headers,...t.rows])must(Array.isArray(r)&&r.length===t.headers.length&&r.every(x=>validText(x,0,300)&&!/^\\s*[=+\\-@\\t\\r\\n]/.test(x)),"Unsafe worksheet row");
  must(Array.isArray(g.steps)&&g.steps.length>=3&&g.steps.length<=10&&g.steps.every(a=>Array.isArray(a)&&a.length===2&&validText(a[0],2,100)&&validText(a[1],10,900)),"Invalid tutorial");
  must(Array.isArray(g.sources)&&g.sources.every(a=>Array.isArray(a)&&a.length===2&&validText(a[0],2,100)&&a[1]===v.url),"Invalid source");
}
function conflict(b){return seenKeys.has(b.key)||templateIds.has(b.template.id)||templateNames.has(norm(b.template.name))||guideIds.has(b.tutorial.id)||guideTitles.has(norm(b.tutorial.title))||toolNames.has(norm(b.tool.name))||toolUrls.has(b.tool.url.replace(/\\/$/,"").toLowerCase())}
function remember(b){seenKeys.add(b.key);templateIds.add(b.template.id);templateNames.add(norm(b.template.name));guideIds.add(b.tutorial.id);guideTitles.add(norm(b.tutorial.title));toolNames.add(norm(b.tool.name));toolUrls.add(b.tool.url.replace(/\\/$/,"").toLowerCase())}
for(const b of ledger.batches){validate(b);must(date(b.date)&&!seenDates.has(b.date)&&!conflict(b)&&["pending","approved"].includes(b.reviewStatus),"Invalid or duplicate existing daily batch");seenDates.add(b.date);remember(b);}
const report={date:c.date,sourceMode:c.sourceMode,writeMode:c.writeMode,branch:c.branch,existing:ledger.batches.length,queue:queue.batches.length,selected:0,canWrite:false};
if(seenDates.has(c.date))return [{json:{...report,status:"already-staged-today",ready:false}}];
let candidate=null,remaining=0;
const queueKeys=new Set();
for(const b of queue.batches){validate(b);must(!queueKeys.has(b.key),"Duplicate queue key");queueKeys.add(b.key);if(!conflict(b)){remaining++;if(!candidate)candidate=b;}}
if(!candidate)return [{json:{...report,status:"queue-exhausted",remaining:0,ready:false}}];
const batch={...candidate,date:c.date,reviewStatus:"pending",reviewedAt:null,sourceVerification:{status:"pending editorial review",sourceUrl:candidate.tool.url}};
return [{json:{...report,status:c.live?"candidate-selected":"demo-preview",selected:1,remainingAfterRun:remaining-1,ready:c.live,batch,ledger,sha,providerUrl:batch.tool.url}}];'''
code('Select and validate daily batch',js.replace('ALLOWED',json.dumps(allowed)),[660,20])
condition('Probe live source?','ready',[900,20])
n('Check provider URL','n8n-nodes-base.httpRequest',{'method':'GET','url':'={{ $json.providerUrl }}','authentication':'none','options':{'timeout':15000,'redirect':{'redirect':{'followRedirects':False}},'response':{'response':{'fullResponse':True,'neverError':True,'responseFormat':'text'}}}},[1140,-100],4.2)
code('Prepare conditional commit','''const c=$("Configure workflow").first().json, s=$("Select and validate daily batch").first().json;
const status=Number($input.first().json.statusCode);
const reachable=Number.isInteger(status)&&status>=200&&status<400;
const b={...s.batch,sourceVerification:{status:reachable?"reachable; editorial verification required":"unreachable; editorial verification required",httpStatus:Number.isFinite(status)?status:null,checkedAt:new Date().toISOString(),sourceUrl:s.providerUrl}};
const canWrite=c.sourceMode==="live"&&c.writeMode==="stage"&&c.ownerApprovedForStage===true&&c.branch==="bizlaunch-hub-review"&&reachable&&typeof s.sha==="string"&&/^[a-f0-9]{40}$/.test(s.sha);
const next={schemaVersion:1,batches:[...s.ledger.batches,b]};
return [{json:{status:canWrite?"ready-to-stage":"hold-or-preview",date:c.date,batch:b,branch:c.branch,remainingAfterRun:s.remainingAfterRun,canWrite,commitBody:{message:"BizLaunch daily batch "+c.date,content:Buffer.from(JSON.stringify(next,null,2)+"\\n","utf8").toString("base64"),sha:s.sha,branch:c.branch}}}];''',[1380,-100])
condition('Write to review branch?','canWrite',[1620,-100])
http('Commit daily content','={{ $("Configure workflow").first().json.api + "data/daily-content.json" }}',[1860,-200],'PUT','={{ JSON.stringify($json.commitBody) }}')
code('Confirm commit','''const x=$input.first().json,s=$("Prepare conditional commit").first().json;
if(!x.commit?.sha||!x.content?.sha)throw Error("Commit confirmation missing");
return [{json:{status:"staged",date:s.date,branch:s.branch,commit:x.commit.sha,commitUrl:x.commit.html_url,template:s.batch.template.name,tool:s.batch.tool.name,tutorial:s.batch.tutorial.title,remainingAfterRun:s.remainingAfterRun,reviewStatus:"pending",productionPublished:false}}];''',[2100,-200])
code('Preview or hold','''const s=$input.first().json;
return [{json:{status:s.status,date:s.date,branch:s.branch,remainingAfterRun:s.remainingAfterRun,report:{canWrite:false,productionPublished:false,sourceMode:s.sourceMode,writeMode:s.writeMode},batch:s.batch||null}}];''',[1850,120])
for a,b in [('Manual test','Configure workflow'),('Daily 7:30 AM Eastern','Configure workflow'),('Configure workflow','Use live repository?'),('Use live repository?','Read queue'),('Read queue','Read daily content'),('Read daily content','Read existing guides'),('Read existing guides','Read existing tools'),('Read existing tools','Select and validate daily batch'),('Demo data','Select and validate daily batch'),('Select and validate daily batch','Probe live source?'),('Probe live source?','Check provider URL'),('Check provider URL','Prepare conditional commit'),('Prepare conditional commit','Write to review branch?'),('Write to review branch?','Commit daily content'),('Commit daily content','Confirm commit')]:connect(a,b)
connect('Use live repository?','Demo data',1);connect('Probe live source?','Preview or hold',1);connect('Write to review branch?','Preview or hold',1)
out={'name':'BizLaunch Hub | Daily Template + Tool + Tutorial | 07:30 ET','nodes':nodes,'connections':connections,'active':False,'settings':{'executionOrder':'v1','timezone':'America/New_York','saveExecutionProgress':True,'saveManualExecutions':True},'pinData':{}}
(ROOT/'n8n/BizLaunch-Hub-Daily-Content.json').write_text(json.dumps(out,indent=2,ensure_ascii=False)+'\n')
