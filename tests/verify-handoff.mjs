import fs from "node:fs";
import assert from "node:assert/strict";
const w=JSON.parse(fs.readFileSync(new URL("../n8n/03-ai-tools-editorial-handoff.json",import.meta.url),"utf8"));
const node=name=>w.nodes.find(x=>x.name===name);
const execute=(name,input={},refs={},override,all)=>new Function("$input","$","Buffer","URL",override??node(name).parameters.jsCode)({first:()=>({json:input}),all:()=> (all??[input]).map(json=>({json}))},n=>({first:()=>({json:refs[n]})}),Buffer,undefined);
const cfgCode=node("Configure handoff").parameters.jsCode;
const demoConfig=execute("Configure handoff")[0].json,demo=execute("Demo fixture")[0].json;
const previewCode=cfgCode.replace('"mode":"demo"','"mode":"live"');
const stageCode=previewCode.replace('"writeMode":"preview"','"writeMode":"stage"').replace('"ownerReviewConfirmed":false','"ownerReviewConfirmed":true');
const live=execute("Configure handoff",{},{},previewCode)[0].json,stage=execute("Configure handoff",{},{},stageCode)[0].json;
const actual=JSON.parse(fs.readFileSync(new URL("../src/data/approved-tools.json",import.meta.url),"utf8"));
const day=new Date().toISOString().slice(0,10),sha="1234567890abcdef1234567890abcdef12345678";
const raw=JSON.parse(demo.rows[0].approvedListingJson);
Object.assign(raw,{id:"test-only-approved",title:"Test Only Approved",sourceName:"Test Organization",sourceUrl:"https://github.com/test-org/test-only-approved"});
Object.assign(raw.details,{officialUrl:"https://example.com/test-only-approved",verifiedAt:day});raw.review.reviewedAt=day;
const fresh={id:101,candidateKey:"github-101",title:raw.title,sourceUrl:raw.sourceUrl,reviewStatus:"reviewed",candidateJson:JSON.stringify({candidateKey:"github-101",sourceUrl:raw.sourceUrl,reviewStatus:"pending",approved:false,rightsConfirmed:false,draftDescription:"Unreviewed research placeholder."}),approvedListingJson:JSON.stringify(raw)};
const response=(m=actual)=>({statusCode:200,body:{type:"file",encoding:"base64",content:Buffer.from(JSON.stringify(m)).toString("base64"),sha}});
const validate=(config,rows=[fresh],res=response())=>execute("Validate and prepare manifest",res,{"Configure handoff":config,"Collect reviewed rows":{rows}})[0].json;
const clone=structuredClone;
function modify(fn){const r=clone(fresh),json=JSON.parse(r.approvedListingJson);fn(json,r);r.approvedListingJson=JSON.stringify(json);return r}
let count=0;
const check=(n,f)=>{f();console.log("PASS handoff:",n);count++};
check("inactive graph, pinned review branch, no direct production or catalog writes",()=>{
 assert.equal(w.active,false);assert.equal(w.nodes.length,19);
 const names=new Set(w.nodes.map(x=>x.name));for(const[from,c]of Object.entries(w.connections)){assert(names.has(from));for(const arr of c.main)for(const item of arr)assert(names.has(item.node))}
 assert.equal(w.nodes.filter(n=>n.type.endsWith("httpRequest")&&n.parameters.method==="PUT").length,1);
 assert(stage.apiUrl.endsWith("/contents/src/data/approved-tools.json"));assert.equal(stage.reviewBranch,"ai-tools-review");
 assert.equal(node("Validate and prepare manifest").parameters.jsCode,fs.readFileSync(new URL("../n8n/validate-reviewed-handoff.js",import.meta.url),"utf8"));
});
check("configuration gates demo and rejects production writes",()=>{
 assert.throws(()=>execute("Configure handoff",{},{},cfgCode.replace('"writeMode":"preview"','"writeMode":"stage"')),/Live staging/);
 assert.throws(()=>execute("Configure handoff",{},{},previewCode.replace('"writeMode":"preview"','"writeMode":"stage"')),/Live staging/);
 assert.throws(()=>execute("Configure handoff",{},{},stageCode.replace('"reviewBranch":"ai-tools-review"','"reviewBranch":"ai-tools"')),/pinned/);
});
check("demo validates one append and one identical existing record, never writes",()=>{
 const p=execute("Validate and prepare manifest",demo,{"Configure handoff":demoConfig})[0].json;
 assert.equal(p.report.appended.length,1);assert.equal(p.report.alreadyStaged.length,1);assert.equal(p.report.blocked.length,0);assert.equal(p.report.canStage,false);assert.equal(p.body,null);assert.deepEqual(p.stagedRows,[]);
});
check("live preview uses full manifest and prevents writes",()=>{
 const p=validate(live);assert.equal(p.report.existingCount,actual.records.length);assert.equal(p.report.proposedCount,actual.records.length+1);assert.equal(p.report.appended.length,1);assert.equal(p.report.canStage,false);assert.equal(p.body,null);
});
check("live stage appends sanitized fields, preserves existing records, uses current file SHA",()=>{
 const p=validate(stage,[modify(x=>{x.privateEditorialNote="test private note";x.details.secret="test secret";x.review.privatePerson="test private name"})]);
 assert.equal(p.report.canStage,true);assert.equal(p.report.canPublish,false);assert.equal(p.body.branch,"ai-tools-review");assert.equal(p.body.sha,sha);
 const m=JSON.parse(Buffer.from(p.body.content,"base64").toString("utf8"));assert.deepEqual(m.records.slice(0,-1),actual.records);
 assert.equal(m.records.at(-1).id,raw.id);assert(!JSON.stringify(m.records.at(-1)).includes("test private"));assert(!JSON.stringify(m.records.at(-1)).includes("test secret"));
});
check("all-or-none on pending row, false review flag, copied placeholder, mismatched source, affiliate, stale",()=>{
 const cases=[
  modify((x,r)=>{r.reviewStatus="pending"}),
  modify(x=>{x.rightsConfirmed=false}),
  modify(x=>{x.description="This repository is indexed under the ai-agents topic and must be checked."}),
  modify(x=>{x.sourceUrl="https://github.com/different-org/different-tool"}),
  modify(x=>{x.details.affiliateUrl="https://example.com/affiliate"}),
  modify(x=>{x.details.verifiedAt="2000-01-01"})
 ];
 for(const r of cases){const p=validate(stage,[r]);assert.equal(p.report.blocked.length,1);assert.equal(p.report.canStage,false);assert.equal(p.body,null);assert.equal(p.stagedRows.length,0)}
 const mixed=clone(cases[1]);mixed.id=102;mixed.candidateKey="github-102";const candidate=JSON.parse(mixed.candidateJson);candidate.candidateKey=mixed.candidateKey;mixed.candidateJson=JSON.stringify(candidate);
 const whole=validate(stage,[fresh,mixed]);assert.equal(whole.report.appended.length,1);assert.equal(whole.report.blocked.length,1);assert.equal(whole.report.canStage,false);assert.equal(whole.body,null);
 const bad=modify(x=>{x.approved=false});
 assert.equal(validate(stage,[bad]).report.blocked.length,1);
});
check("idempotent exact duplicate, conflicts held without modifying source",()=>{
 const first=validate(stage),m=JSON.parse(Buffer.from(first.body.content,"base64").toString("utf8"));
 const p=validate(stage,[fresh],response(m));assert.equal(p.report.changed,false);assert.equal(p.report.alreadyStaged.length,1);assert.equal(p.report.canStage,true);assert.equal(p.body,null);
 const conflict=validate(stage,[modify(x=>{x.description+=" Revised text."})],response(m));assert.equal(conflict.report.canStage,false);assert.equal(conflict.report.blocked.length,1);
 const urlCollision=validate(stage,[modify(x=>{x.details.officialUrl=actual.records[0].details.officialUrl;x.review.sourceHosts=["github.com",actual.records[0].review.sourceHosts[1]??actual.records[0].review.sourceHosts[0]]})]);assert.equal(urlCollision.report.canStage,false);
});
check("failed read or write does not mark rows; successful commit or identical state allows guarded update",()=>{
 assert.throws(()=>validate(stage,[fresh],{statusCode:404}),/refusing blind write/);
 const p=validate(stage);
 assert.throws(()=>execute("Confirm manifest commit",{statusCode:409,body:{}},{"Validate and prepare manifest":p}),/not confirmed/);
 assert.throws(()=>execute("Prepare staged queue updates",{status:"failed"},{"Validate and prepare manifest":p}),/refusing queue updates/);
 const confirmation=execute("Confirm manifest commit",{statusCode:200,body:{commit:{sha:"mock-commit"}}},{"Validate and prepare manifest":p})[0].json;
 const rows=execute("Prepare staged queue updates",confirmation,{"Validate and prepare manifest":p});assert.equal(rows[0].json.reviewStatus,"staged");
 const update=node("Mark reviewed rows staged").parameters;assert.equal(update.operation,"update");assert.deepEqual(update.filters.conditions.map(x=>x.keyName),["candidateKey","reviewStatus","approvedListingJson"]);assert.deepEqual(update.columns.value,{reviewStatus:"staged"});
});
check("empty reviewed queue produces no stage",()=>{
 const p=validate(stage,[]);assert.equal(p.report.canStage,false);assert.equal(p.body,null);
 const result=execute("Collect reviewed rows",{},{"Configure handoff":stage},undefined,[{}])[0].json;assert.equal(result.count,0);
 assert.equal(execute("No reviewed rows")[0].json.status,"no-reviewed-rows");
});
console.log("Passed",count,"editorial handoff checks.");
