import assert from "node:assert/strict";
import fs from "node:fs";
const w=JSON.parse(fs.readFileSync(new URL("../n8n/02-ai-tools-discovery.json",import.meta.url),"utf8"));
const lookup=name=>w.nodes.find(n=>n.name===name);
const execute=(name,input={},references={},override)=>new Function("$input","$","URL",override??lookup(name).parameters.jsCode)({first:()=>({json:input}),all:()=>[{json:input}]},n=>({first:()=>({json:references[n]})}),undefined);
const cfgCode=lookup("Configure discovery").parameters.jsCode;
const cfg=execute("Configure discovery")[0].json;
const fixture=execute("Demo fixture")[0].json;
const build=(config,input,manifest=fixture.manifest)=>execute("Build private candidates",input,{"Configure discovery":config,"Fetch approved manifest":{statusCode:200,body:manifest}})[0].json;
const liveCode=cfgCode.replace('"mode":"demo"','"mode":"live"').replace('"sourceUseConfirmed":false','"sourceUseConfirmed":true');
const live=execute("Configure discovery",{}, {},liveCode)[0].json;
const queue=execute("Configure discovery",{}, {},liveCode.replace('"queueMode":"preview"','"queueMode":"queue"'))[0].json;
let count=0;const check=(name,f)=>{f();console.log("PASS discovery:",name);count++};
check("workflow inactive, 13 connected nodes, no GitHub write methods",()=>{
 assert.equal(w.active,false);assert.equal(w.nodes.length,13);
 const names=new Set(w.nodes.map(x=>x.name));for(const[from,conn]of Object.entries(w.connections)){assert(names.has(from));for(const items of conn.main)for(const item of items)assert(names.has(item.node))}
 assert(w.nodes.filter(x=>x.type.endsWith("httpRequest")).every(x=>x.parameters.method==="GET"));
 assert.equal(lookup("Build private candidates").parameters.jsCode,fs.readFileSync(new URL("../n8n/build-discovery-candidates.js",import.meta.url),"utf8"));
});
check("mode gates and pinned source",()=>{
 assert.throws(()=>execute("Configure discovery",{},{},cfgCode.replace('"mode":"demo"','"mode":"live"')),/Review GitHub API/);
 assert.throws(()=>execute("Configure discovery",{},{},cfgCode.replace('"queueMode":"preview"','"queueMode":"queue"')),/Demo candidates/);
 assert.throws(()=>execute("Configure discovery",{},{},cfgCode.replace('"reviewBranch":"ai-tools-review"','"reviewBranch":"main"')),/pinned/);
 assert(live.searchUrl.startsWith("https://api.github.com/search/repositories?"));
 assert(live.manifestUrl.endsWith("?ref=ai-tools-review"));
});
check("demo accepts 2 and rejects 5 including duplicates, prior listings and invalid licenses",()=>{
 const r=build(cfg,fixture);assert.equal(r.report.candidates,2);assert.equal(r.report.input,7);assert.equal(r.report.skipped.duplicateDiscovery,1);assert.equal(r.report.skipped.existingCatalog,1);assert.equal(Object.values(r.report.skipped).reduce((a,b)=>a+b,0),5);
 assert.equal(r.report.canQueue,false);assert.equal(r.report.canPublish,false);
 assert(r.candidates.every(x=>x.candidateKey.startsWith("demo-")&&x.approved===false&&x.rightsConfirmed===false&&x.reviewStatus==="pending"));
 assert(!JSON.stringify(r).includes("Do not copy this vendor text"));
 assert.throws(()=>execute("Prepare queue rows",r,{"Configure discovery":cfg}),/Queue write not enabled/);
});
check("mocked live preview and queue allow only private pending rows",()=>{
 const response={statusCode:200,body:fixture.search};
 const p=build(live,response),q=build(queue,response);assert.equal(p.report.canQueue,false);assert.equal(q.report.canQueue,true);assert.equal(q.report.canPublish,false);
 const rows=execute("Prepare queue rows",q,{"Configure discovery":queue});assert.equal(rows.length,2);
 assert(rows.every(x=>x.json.reviewStatus==="pending"&&x.json.candidateKey.startsWith("github-")&&JSON.parse(x.json.candidateJson).rightsConfirmed===false));
 assert.deepEqual(Object.keys(rows[0].json),["candidateKey","title","sourceUrl","categoryHint","draftDescription","discoveredAt","reviewStatus","candidateJson"]);
 const dup=lookup("Skip existing queue rows").parameters;assert.equal(dup.operation,"rowNotExists");assert.equal(dup.filters.conditions[0].keyName,"candidateKey");
 assert.equal(lookup("Insert pending candidates").parameters.dataTableId.value,"ai-tools-discovery-queue");
});
check("fail closed on incomplete search, GitHub errors or unapproved source manifest",()=>{
 assert.throws(()=>build(live,{statusCode:200,body:{...fixture.search,incomplete_results:true}}),/incomplete/);
 assert.throws(()=>build(live,{statusCode:403,body:{}}),/request did not succeed/);
 const m=structuredClone(fixture.manifest);m.records[0].approved=false;
 assert.throws(()=>build(live,{statusCode:200,body:fixture.search},m),/unapproved/);
});
check("reject mismatched URLs and non-public repositories; ignore unsafe homepage",()=>{
 const a=structuredClone(fixture.search.items[0]),b={...a,id:99,html_url:"https://evil.example/demo"},p={...a,id:100,owner:{type:"User"}},c={...a,id:101,homepage:"https://user:pass@example.com/"};
 const r=build(live,{statusCode:200,body:{incomplete_results:false,items:[b,p,c]}});
 assert.equal(r.report.skipped.sourceMismatch,1);assert.equal(r.report.skipped.nonPublicInactiveForkOrPersonal,1);assert.equal(r.candidates.length,1);assert.equal(r.candidates[0].homepageHint,"");
});
check("cap batch and never queue when zero results",()=>{
 const r=build({...queue,maxCandidates:1},{statusCode:200,body:fixture.search});assert.equal(r.candidates.length,1);assert.equal(r.report.skipped.batchLimit,1);
 const empty=build(queue,{statusCode:200,body:{incomplete_results:false,items:[]}});assert.equal(empty.report.canQueue,false);assert.equal(empty.report.candidates,0);
});
console.log("Passed",count,"discovery checks.");
