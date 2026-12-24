from pathlib import Path
import json,uuid
base=Path(__file__).resolve().parents[1]
def uid():return str(uuid.uuid4())
def node(n,t,v,p,params,**extra): return dict(parameters=params,id=uid(),name=n,type='n8n-nodes-base.'+t,typeVersion=v,position=p,**extra)
def code(n,p,js,**extra):return node(n,'code',2,p,{'jsCode':js},**extra)
def cond(n,p,expr):
 return node(n,'if',2.2,p,{'conditions':{'options':{'caseSensitive':True,'leftValue':'','typeValidation':'strict','version':2},'conditions':[{'id':uid(),'leftValue':expr,'rightValue':'','operator':{'type':'boolean','operation':'true','singleValue':True}}],'combinator':'and'},'options':{}})
def req(n,p,url,method='GET',body=None):
 param={'method':method,'url':url,'authentication':'none','sendHeaders':True,'headerParameters':{'parameters':[{'name':'Accept','value':'application/vnd.github+json'}]},'options':{'timeout':20000,'response':{'response':{'fullResponse':True,'neverError':False,'responseFormat':'json'}},'redirect':{'redirect':{'followRedirects':False}}}}
 if body:param.update(sendBody=True,contentType='json',specifyBody='json',jsonBody=body)
 return node(n,'httpRequest',4.2,p,param,notes='Use existing repository-limited GitHub Bearer Auth. No direct production writes.',notesInFlow=True)
config=r'''// This is not a blanket approval of discovered candidates.
const c={
 "mode":"demo",
 "writeMode":"preview",
 "ownerReviewConfirmed":false,
 "repoOwner":"dabaclovis",
 "repoName":"my-workflow-content",
 "reviewBranch":"ai-tools-review",
 "publishBranch":"ai-tools",
 "maxBatch":10
};
const ok=(v,m)=>{if(!v)throw Error(m)};
ok(['demo','live'].includes(c.mode),'mode must be demo or live');
ok(['preview','stage'].includes(c.writeMode),'writeMode must be preview or stage');
ok(c.repoOwner==='dabaclovis'&&c.repoName==='my-workflow-content'&&c.reviewBranch==='ai-tools-review'&&c.publishBranch==='ai-tools','Repository and branches are pinned');
ok(Number.isInteger(c.maxBatch)&&c.maxBatch>=1&&c.maxBatch<=10,'Batch must be 1 to 10 reviewed rows');
if(c.writeMode==='stage')ok(c.mode==='live'&&c.ownerReviewConfirmed===true,'Live staging requires confirmation of human review process; demo never writes');
c.apiUrl='https://api.github.com/repos/'+c.repoOwner+'/'+c.repoName+'/contents/src/data/approved-tools.json';
c.manifestUrl=c.apiUrl+'?ref='+c.reviewBranch;
return [{json:c}];'''
demo=r'''// Fictional test data; no live writes.
const today=new Date().toISOString().slice(0,10);
const record=(id,title)=>({id,title,description:'Fictional reviewed example used only to test the append-only editorial handoff.',sourceName:'Fixture Organization',sourceUrl:'https://github.com/fixture-org/'+id,category:'Automation',tags:['example'],approved:true,rightsConfirmed:true,details:{officialUrl:'https://example.com/'+id,pricingModel:'check provider',verifiedAt:today,useCases:['Demonstrate editorial handoff validation'],editorNote:'Fictional example for tests only; no real capabilities are claimed.'},review:{status:'approved',reviewedAt:today,originalCopy:true,vendorSourceVerified:true,assetRights:'none',affiliateApproved:false,sourceHosts:['github.com','example.com']}});
const old=record('demo-existing','Demo Existing'),fresh=record('demo-new','Demo New');
const row=(id,r)=>({id,candidateKey:'demo-github-'+id,title:r.title,sourceUrl:r.sourceUrl,reviewStatus:'reviewed',candidateJson:JSON.stringify({candidateKey:'demo-github-'+id,sourceUrl:r.sourceUrl,reviewStatus:'pending',approved:false,rightsConfirmed:false,draftDescription:'Unreviewed research placeholder.'}),approvedListingJson:JSON.stringify(r)});
return [{json:{rows:[row(1,fresh),row(2,old)],manifest:{schemaVersion:1,complete:true,records:[old]}}}];'''
collect=r'''const c=$('Configure handoff').first().json;
const rows=$input.all().map(x=>x.json).filter(x=>Object.keys(x??{}).length>0);
if(rows.length>c.maxBatch)throw Error('Review batch exceeded limit');
if(rows.some(r=>r.reviewStatus!=='reviewed'))throw Error('Data table read returned a non-reviewed row');
return [{json:{rows,count:rows.length}}];'''
policy=(base/'scripts/catalog-policy.mjs').read_text().split('// Sanitizes public catalog;')[0]
validate=policy+'\n'+(base/'scripts/prepare-reviewed-handoff-tail.js').read_text()
(base/'n8n/validate-reviewed-handoff.js').write_text(validate)
confirm=r'''const plan=$('Validate and prepare manifest').first().json,r=$input.first().json;
if(plan.report.canStage!==true||plan.body?.branch!=='ai-tools-review'||![200,201].includes(r.statusCode)||typeof r.body?.commit?.sha!=='string')throw Error('GitHub manifest commit not confirmed; queue statuses remain unchanged');
return [{json:{status:'committed',commitSha:r.body.commit.sha,targetBranch:plan.body.branch}}];'''
unchanged=r'''const p=$input.first().json;
if(p.report.canStage!==true||p.report.changed!==false)throw Error('Unexpected unchanged state');
return [{json:{status:'unchanged',targetBranch:p.report.targetBranch}}];'''
prepare=r'''const result=$input.first().json,p=$('Validate and prepare manifest').first().json;
if(!['committed','unchanged'].includes(result.status)||p.report.canStage!==true||p.report.targetBranch!=='ai-tools-review'||p.report.blocked.length)throw Error('No confirmed staging; refusing queue updates');
return p.stagedRows.map(r=>({json:{...r,reviewStatus:'staged'}}));'''
table={'__rl':True,'mode':'name','value':'ai-tools-discovery-queue'}
nodes=[
 node('Manual test','manualTrigger',1,[0,0],{}),
 node('Daily editorial handoff','scheduleTrigger',1.2,[0,180],{'rule':{'interval':[{'field':'cronExpression','expression':'0 6 * * *'}]}}),
 code('Configure handoff',[250,80],config,notes='Default demo/preview; no external writes. Stage mode only after individual review.',notesInFlow=True),
 cond('Use live review queue?',[490,80],'={{ $json.mode === "live" }}'),
 node('Get reviewed rows','dataTable',1.1,[730,-70],{'resource':'row','operation':'get','dataTableId':table,'matchType':'allConditions','filters':{'conditions':[{'keyName':'reviewStatus','condition':'eq','keyValue':'reviewed'}]},'returnAll':False,'limit':'={{ $("Configure handoff").first().json.maxBatch }}'},alwaysOutputData=True,notes='Select your private data table. Only reviewed rows are retrieved.',notesInFlow=True),
 code('Collect reviewed rows',[970,-70],collect),
 cond('Reviewed rows available?',[1210,-70],'={{ $json.count > 0 }}'),
 code('No reviewed rows',[1450,-300],'return [{json:{status:"no-reviewed-rows",canPublish:false}}];'),
 req('Get approved manifest with SHA',[1450,-20],'={{ $("Configure handoff").first().json.manifestUrl }}'),
 code('Demo fixture',[730,280],demo),
 code('Validate and prepare manifest',[1690,90],validate,notes='Fail closed on unapproved, stale, duplicate, conflicting or unsafe records. Append only.',notesInFlow=True),
 cond('Stage eligible?',[1930,90],'={{ $json.report.canStage }}'),
 code('Preview or hold',[2170,330],'return [{json:{status:"preview-or-hold",report:$input.first().json.report}}];'),
 cond('Manifest changed?',[2170,-40],'={{ $json.report.changed }}'),
 req('Commit approved manifest',[2410,-180],'={{ $json.apiUrl }}','PUT','={{ JSON.stringify($json.body) }}'),
 code('Confirm manifest commit',[2650,-180],confirm),
 code('Already staged',[2410,100],unchanged),
 code('Prepare staged queue updates',[2890,-40],prepare),
 node('Mark reviewed rows staged','dataTable',1.1,[3130,-40],{'resource':'row','operation':'update','dataTableId':table,'matchType':'allConditions','filters':{'conditions':[{'keyName':'candidateKey','condition':'eq','keyValue':'={{ $json.candidateKey }}'},{'keyName':'reviewStatus','condition':'eq','keyValue':'reviewed'},{'keyName':'approvedListingJson','condition':'eq','keyValue':'={{ $json.approvedListingJson }}'}]},'columns':{'mappingMode':'defineBelow','value':{'reviewStatus':'staged'},'matchingColumns':[],'schema':[{'id':'reviewStatus','displayName':'reviewStatus','required':False,'defaultMatch':False,'display':True,'type':'string','canBeUsedToMatch':True}]},'options':{}},notes='Update only the same reviewed approval, after a confirmed commit or exact already-staged match.',notesInFlow=True)
]
def connect(*groups):return {'main':[[{'node':n,'type':'main','index':0} for n in g] for g in groups]}
connections={
 'Manual test':connect(['Configure handoff']),'Daily editorial handoff':connect(['Configure handoff']),'Configure handoff':connect(['Use live review queue?']),
 'Use live review queue?':connect(['Get reviewed rows'],['Demo fixture']),'Get reviewed rows':connect(['Collect reviewed rows']),'Collect reviewed rows':connect(['Reviewed rows available?']),
 'Reviewed rows available?':connect(['Get approved manifest with SHA'],['No reviewed rows']),'Get approved manifest with SHA':connect(['Validate and prepare manifest']),'Demo fixture':connect(['Validate and prepare manifest']),
 'Validate and prepare manifest':connect(['Stage eligible?']),'Stage eligible?':connect(['Manifest changed?'],['Preview or hold']),
 'Manifest changed?':connect(['Commit approved manifest'],['Already staged']),'Commit approved manifest':connect(['Confirm manifest commit']),'Confirm manifest commit':connect(['Prepare staged queue updates']),'Already staged':connect(['Prepare staged queue updates']),'Prepare staged queue updates':connect(['Mark reviewed rows staged'])
}
w={'name':'Brotherfall AI Tools | Editorial approval → Review manifest','nodes':nodes,'pinData':{},'connections':connections,'active':False,'settings':{'executionOrder':'v1','timezone':'America/New_York','executionTimeout':120,'saveDataSuccessExecution':'none','saveExecutionProgress':False,'saveManualExecutions':True},'versionId':uid(),'tags':[]}
(base/'n8n/03-ai-tools-editorial-handoff.json').write_text(json.dumps(w,ensure_ascii=False,indent=2)+'\n')
