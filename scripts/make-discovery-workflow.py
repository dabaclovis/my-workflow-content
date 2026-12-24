import json, uuid
from pathlib import Path
base=Path(__file__).resolve().parents[1]
def uid(): return str(uuid.uuid4())
def node(name,type_,version,pos,params,**extra):
    return dict(parameters=params,id=uid(),name=name,type='n8n-nodes-base.'+type_,typeVersion=version,position=pos,**extra)
def code(name,pos,js,**extra):
    return node(name,'code',2,pos,{'jsCode':js},**extra)
def condition(name,pos,expr):
    return node(name,'if',2.2,pos,{'conditions':{'options':{'caseSensitive':True,'leftValue':'','typeValidation':'strict','version':2},'conditions':[{'id':uid(),'leftValue':expr,'rightValue':'','operator':{'type':'boolean','operation':'true','singleValue':True}}],'combinator':'and'},'options':{}})
def request(name,pos,url,accept,notes):
    return node(name,'httpRequest',4.2,pos,{'method':'GET','url':url,'authentication':'none','sendHeaders':True,'headerParameters':{'parameters':[{'name':'Accept','value':accept}]},'options':{'timeout':20000,'response':{'response':{'fullResponse':True,'neverError':False,'responseFormat':'json'}},'redirect':{'redirect':{'followRedirects':False}}}},notes=notes,notesInFlow=True)
config=r'''// Start in demo/preview; live uses one documented public GitHub search per execution.
const c={
  "mode":"demo",
  "queueMode":"preview",
  "sourceUseConfirmed":false,
  "repoOwner":"dabaclovis",
  "repoName":"my-workflow-content",
  "reviewBranch":"ai-tools-review",
  "minimumStars":50,
  "daysSincePush":90,
  "searchPageSize":50,
  "maxCandidates":8
};
const ok=(v,m)=>{if(!v)throw Error(m)};
ok(['demo','live'].includes(c.mode),'mode must be demo or live');
ok(['preview','queue'].includes(c.queueMode),'queueMode must be preview or queue');
ok(c.repoOwner==='dabaclovis'&&c.repoName==='my-workflow-content'&&c.reviewBranch==='ai-tools-review','Approved manifest repository is pinned');
ok(Number.isInteger(c.minimumStars)&&c.minimumStars>=10&&c.minimumStars<=10000,'Invalid minimumStars');
ok(Number.isInteger(c.daysSincePush)&&c.daysSincePush>=7&&c.daysSincePush<=180,'Invalid activity window');
ok(Number.isInteger(c.searchPageSize)&&c.searchPageSize>=1&&c.searchPageSize<=50,'One search page only (max 50)');
ok(Number.isInteger(c.maxCandidates)&&c.maxCandidates>0&&c.maxCandidates<=10&&c.maxCandidates<=c.searchPageSize,'Invalid batch size (max 10)');
if(c.mode==='live')ok(c.sourceUseConfirmed===true,'Review GitHub API and acceptable-use terms for this limited research use before enabling live discovery');
if(c.queueMode==='queue')ok(c.mode==='live','Demo candidates cannot enter the private queue');
c.pushedSince=new Date(Date.now()-c.daysSincePush*86400000).toISOString().slice(0,10);
c.manifestUrl='https://api.github.com/repos/'+c.repoOwner+'/'+c.repoName+'/contents/src/data/approved-tools.json?ref='+c.reviewBranch;
const q='topic:artificial-intelligence is:public archived:false stars:>='+c.minimumStars+' pushed:>='+c.pushedSince;
c.searchUrl='https://api.github.com/search/repositories?q='+encodeURIComponent(q)+'&sort=updated&order=desc&per_page='+c.searchPageSize;
return [{json:c}];'''
demo=r'''// Fictional fixture only; never queued.
const date=new Date().toISOString(),p=(id,name,patch={})=>({id,name,full_name:'fixture-org/'+name,html_url:'https://github.com/fixture-org/'+name,owner:{type:'Organization'},private:false,archived:false,disabled:false,fork:false,topics:['artificial-intelligence','ai-agents'],license:{spdx_id:'MIT'},pushed_at:date,stargazers_count:100,homepage:'',description:'Do not copy this vendor text',...patch});
const already=p(3,'known-tool');
const manifest={schemaVersion:1,complete:true,records:[{id:'known-tool',title:'Known Tool',sourceUrl:already.html_url,details:{officialUrl:'https://example.com/known-tool'},approved:true,rightsConfirmed:true,review:{status:'approved'}}]};
const a=p(1,'demo-automation'),b=p(2,'demo-editor',{topics:['artificial-intelligence','code-generation']});
const search={incomplete_results:false,items:[a,b,{...a},already,p(4,'archived-tool',{archived:true}),p(5,'unknown-license',{license:{spdx_id:'NOASSERTION'}}),p(6,'awesome-ai') ]};
return [{json:{manifest,search}}];'''
queue=r'''const c=$('Configure discovery').first().json;
const r=$input.first().json;
if(c.mode!=='live'||c.queueMode!=='queue'||c.sourceUseConfirmed!==true||r.report.canQueue!==true||r.report.canPublish!==false)throw Error('Queue write not enabled');
return r.candidates.map(item=>{
 if(item.reviewStatus!=='pending'||item.approved!==false||item.rightsConfirmed!==false||!/^github-[1-9]\d*$/.test(item.candidateKey))throw Error('Only pending live discoveries may enter the queue');
 return {json:{candidateKey:item.candidateKey,title:item.title,sourceUrl:item.sourceUrl,categoryHint:item.categoryHint,draftDescription:item.draftDescription,discoveredAt:item.discoveredAt,reviewStatus:'pending',candidateJson:JSON.stringify(item)}};
});'''
table={'__rl':True,'mode':'name','value':'ai-tools-discovery-queue'}
cols=['candidateKey','title','sourceUrl','categoryHint','draftDescription','discoveredAt','reviewStatus','candidateJson']
nodes=[
 node('Manual test','manualTrigger',1,[0,0],{}),
 node('Daily discovery','scheduleTrigger',1.2,[0,180],{'rule':{'interval':[{'field':'cronExpression','expression':'40 5 * * *'}]}}),
 code('Configure discovery',[240,90],config,notes='Demo / preview by default. Live discovery is read-only until private queue is enabled.',notesInFlow=True),
 condition('Use live source?',[460,90],'={{ $json.mode === "live" }}'),
 request('Fetch approved manifest',[700,-60],'={{ $json.manifestUrl }}','application/vnd.github.raw+json','Select your existing repository-specific GitHub Bearer credential.'),
 request('Search public GitHub repositories',[940,-60],'={{ $("Configure discovery").first().json.searchUrl }}','application/vnd.github+json','One public, unauthenticated search. No README, assets or project pages fetched.'),
 code('Demo fixture',[700,250],demo),
 code('Build private candidates',[1180,90],(base/'n8n/build-discovery-candidates.js').read_text(),notes='Reject malformed/inactive/non-tool candidates; deduplicate against approved manifest. No content approval.',notesInFlow=True),
 condition('Queue enabled?',[1420,90],'={{ $json.report.canQueue }}'),
 code('Prepare queue rows',[1660,-60],queue),
 node('Skip existing queue rows','dataTable',1.1,[1900,-60],{'resource':'row','operation':'rowNotExists','dataTableId':table,'matchType':'allConditions','filters':{'conditions':[{'keyName':'candidateKey','condition':'eq','keyValue':'={{ $json.candidateKey }}'}] }},notes='Create/select private ai-tools-discovery-queue table. Existing decisions are never overwritten.',notesInFlow=True),
 node('Insert pending candidates','dataTable',1.1,[2140,-60],{'resource':'row','operation':'insert','dataTableId':table,'columns':{'mappingMode':'defineBelow','value':{k:'={{ $json.'+k+' }}' for k in cols},'matchingColumns':[],'schema':[{'id':k,'displayName':k,'required':False,'defaultMatch':False,'display':True,'type':'string','canBeUsedToMatch':True} for k in cols]},'options':{}},notes='Private n8n table only. No GitHub writes or production deployment.',notesInFlow=True),
 code('Review preview report',[1660,250],'return $input.all();')
]
def edge(name):return {'node':name,'type':'main','index':0}
def connect(*paths):return {'main':[[edge(x) for x in path] for path in paths]}
connections={
 'Manual test':connect(['Configure discovery']),'Daily discovery':connect(['Configure discovery']),
 'Configure discovery':connect(['Use live source?']),
 'Use live source?':connect(['Fetch approved manifest'],['Demo fixture']),
 'Fetch approved manifest':connect(['Search public GitHub repositories']),
 'Search public GitHub repositories':connect(['Build private candidates']),
 'Demo fixture':connect(['Build private candidates']),
 'Build private candidates':connect(['Queue enabled?']),
 'Queue enabled?':connect(['Prepare queue rows'],['Review preview report']),
 'Prepare queue rows':connect(['Skip existing queue rows']),
 'Skip existing queue rows':connect(['Insert pending candidates'])
}
w={'name':'Brotherfall AI Tools | Automatic discovery → Private review','nodes':nodes,'pinData':{},'connections':connections,'active':False,'settings':{'executionOrder':'v1','timezone':'America/New_York','executionTimeout':120,'saveDataSuccessExecution':'none','saveExecutionProgress':False,'saveManualExecutions':True},'versionId':uid(),'tags':[]}
(base/'n8n/02-ai-tools-discovery.json').write_text(json.dumps(w,ensure_ascii=False,indent=2)+'\n')
