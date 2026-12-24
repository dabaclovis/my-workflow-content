import json
from pathlib import Path
import uuid
base=Path(__file__).resolve().parents[1]
previous=base.parent/'bundle/workflows/01-ai-tools.json'
if not previous.exists():
    previous=base/'n8n/01-ai-tools-editorial-publisher.json'
w=json.loads(previous.read_text())
w['name']='Brotherfall AI Tools | Approved Catalog → Review Branch'
w['active']=False
w['versionId']=str(uuid.uuid4())
nodes={n['name']:n for n in w['nodes']}
cfg=r'''// Configure this workflow only after owner approval.
// Demo preview does not perform HTTP requests or repository writes.
const c = {
  "site":"ai-tools",
  "sourceMode":"demo",
  "writeMode":"preview",
  "repoOwner":"dabaclovis",
  "repoName":"my-workflow-content",
  "reviewBranch":"ai-tools-review",
  "publishBranch":"ai-tools",
  "sourceRightsConfirmed":false,
  "affiliateAllowed":false,
  "maxRecords":500,
  "minimumRecords":1,
  "maxDropPercent":50,
  "allowLargeDrop":false
};
const ok=(v,m)=>{if(!v)throw Error(m)};
ok(['demo','live'].includes(c.sourceMode),'sourceMode must be demo or live');
ok(['preview','stage'].includes(c.writeMode),'Only preview or stage are allowed. Production requires a reviewed merge.');
ok(c.repoOwner==='dabaclovis'&&c.repoName==='my-workflow-content','Destination is pinned to the requested repository');
ok(c.reviewBranch==='ai-tools-review'&&c.publishBranch==='ai-tools','Destination is pinned to dedicated AI tools branches');
ok(Number.isInteger(c.maxRecords)&&c.maxRecords>0&&c.maxRecords<=500,'maxRecords must be 1..500');
ok(Number.isInteger(c.minimumRecords)&&c.minimumRecords>=1&&c.minimumRecords<=c.maxRecords,'minimumRecords invalid');
ok(typeof c.maxDropPercent==='number'&&c.maxDropPercent>=0&&c.maxDropPercent<=100,'maxDropPercent invalid');
if(c.sourceMode==='live')ok(c.sourceRightsConfirmed===true,'Confirm source rights and editorial approval before live mode');
if(c.writeMode==='stage')ok(c.sourceMode==='live','Demo data must never be written');
const prefix='https://api.github.com/repos/'+c.repoOwner+'/'+c.repoName+'/contents/';
c.sourceUrl=prefix+'src/data/approved-tools.json?ref='+encodeURIComponent(c.reviewBranch);
c.apiUrl=prefix+'src/data/catalogs/ai-tools.json';
c.targetBranch=c.reviewBranch;
return [{json:c}];'''
nodes['Configure workflow']['parameters']['jsCode']=cfg
nodes['Configure workflow']['notes']='Repository pinned to dabaclovis/my-workflow-content. Writes only ai-tools-review; production branch ai-tools is never written directly.'
nodes['Demo fixture']['parameters']['jsCode']=r'''// Fictional test listing: never eligible to write, even if flags change.
const day=new Date().toISOString().slice(0,10);
const r={id:'demo-example',title:'Example Tool',description:'Fictional AI tool used only for local workflow demonstration.',sourceName:'Example Provider',sourceUrl:'https://example.com/docs',category:'Automation',tags:['demo'],approved:false,rightsConfirmed:false,details:{officialUrl:'https://example.com/tool',pricingModel:'check provider',useCases:['Demonstrate catalog formatting'],verifiedAt:day,editorNote:'Demo entry only, not a real product or recommendation.'},review:{status:'pending'}};
return [{json:{schemaVersion:1,complete:true,records:[r,JSON.parse(JSON.stringify(r))]}}];'''
nodes['Fetch approved JSON']['name']='Fetch approved JSON'
p=nodes['Fetch approved JSON']['parameters']
p['sendHeaders']=True
p['headerParameters']={'parameters':[{'name':'Accept','value':'application/vnd.github.raw+json'}]}
nodes['Fetch approved JSON']['notes']='Set Generic Credential Type > Bearer Auth to your repository-limited GitHub credential. Fetches only the approved manifest from ai-tools-review.'
policy=(base/'scripts/catalog-policy.mjs').read_text().replace('export { CATEGORIES,CODES,normalizeManifest,validatePublicCatalog };','')
tail=r'''
const c=$('Configure workflow').first().json;
const incoming=$input.first().json;
let manifest;
if(c.sourceMode==='demo')manifest=incoming;
else {
  if(!incoming||incoming.statusCode!==200)throw new Error('Approved manifest fetch failed');
  manifest=incoming.body;
  if(typeof manifest==='string'){try{manifest=JSON.parse(manifest)}catch{throw new Error('Approved manifest response is not JSON')}}
}
const result=normalizeManifest(manifest,{draft:c.sourceMode==='demo',affiliateAllowed:c.affiliateAllowed,maxRecords:c.maxRecords});
const reasons=[];
if(result.report.blocked.length)reasons.push('Unapproved, stale or inconsistent listings require editorial review');
if(result.catalog.records.length<c.minimumRecords)reasons.push('Catalog below minimum approved record count');
if(c.sourceMode==='demo')reasons.push('Demo data must never be published');
if(c.writeMode==='preview')reasons.push('Preview mode: no repository writes');
const canWrite=reasons.length===0;
return [{json:{catalog:result.catalog,report:{...result.report,site:c.site,sourceMode:c.sourceMode,writeMode:c.writeMode,runAt:new Date().toISOString(),canWrite,reasons}}}];'''
nodes['Validate & build catalog']['parameters']['jsCode']=policy+tail
(base/'n8n/validate-and-build-catalog.js').write_text(policy+tail+'\n')
nodes['Validate & build catalog']['notes']='Original copy, source check, 45-day freshness, no third-party assets, explicit host approval, affiliate approval gate.'
nodes['Validate & build catalog']['notesInFlow']=True
nodes['Prepare conditional commit']['parameters']['jsCode']=nodes['Prepare conditional commit']['parameters']['jsCode'].replace("if(!candidate.report.canWrite)","if(c.targetBranch!=='ai-tools-review')throw new Error('Only dedicated review branch may be updated');\nif(!candidate.report.canWrite)")
nodes['Preview or hold']['notes']='Inspect report.blocked; owner must approve records in source manifest. No pending records are published.'
nodes['Scheduled refresh']['parameters']['rule']['interval']=[{'field':'cronExpression','expression':'10 6 * * *'}]
for name in ['Get existing catalog','Commit catalog']:
    nodes[name]['notes']='Set Generic Credential Type > Bearer Auth and select a GitHub repository-limited Contents credential.'
(base/'n8n/01-ai-tools-editorial-publisher.json').write_text(json.dumps(w,ensure_ascii=False,indent=2)+'\n')
