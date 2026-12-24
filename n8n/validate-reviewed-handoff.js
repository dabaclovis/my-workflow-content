// Shared build and n8n editorial validation. No network or AI calls.
const CATEGORIES = ["Assistants & research","Design & images","Coding","Writing & productivity","Video & media","Automation"];
const CODES = {"Assistants & research":"research","Design & images":"design","Coding":"coding","Writing & productivity":"writing","Video & media":"media","Automation":"automation"};
function fail(condition, message){if(!condition)throw new Error(message)}
function plain(v,key,max=200,min=1){
  fail(typeof v==="string",key+" must be text");
  const out=v.trim().replace(/\s+/g," ");
  fail(out.length>=min&&out.length<=max&&!/[<>\u0000-\u001f]/.test(out),key+" is invalid");
  return out;
}
// n8n Code runners do not always expose WHATWG URL. Accept a deliberately
// narrow HTTPS URI format with an ASCII DNS hostname; no imports are needed.
// We reject IP literals, credentials, ports, backslashes, whitespace and
// ambiguous dot paths rather than attempting to repair unsafe input.
function parseHttps(v,key){
  const raw=plain(v,key,2048);
  fail(!/[\s\\]/.test(raw),key+" must be an absolute HTTPS URL");
  const m=/^https:\/\/([a-z0-9.-]+)([/?#][a-z0-9._~!$&()*+,;=:@/?#%\-]*)?$/i.exec(raw);
  fail(m,key+" must be an absolute HTTPS URL");
  const hostname=m[1].toLowerCase(),labels=hostname.split(".");
  fail(hostname.length<=253&&labels.length>=2&&labels.every(l=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))&&/^[a-z][a-z0-9-]*$/.test(labels.at(-1))&&!/\.(localhost|local|internal|lan|home|test|invalid|onion|example)$/.test(hostname),key+" must use a public DNS hostname without credentials or a port");
  let tail=m[2]??"/";
  if(!tail.startsWith("/"))tail="/"+tail;
  fail(!/%(?![a-f0-9]{2})/i.test(tail)&&(tail.match(/#/g)||[]).length<=1,key+" contains invalid URL encoding");
  const route=tail.split(/[?#]/,1)[0];
  fail(!route.split("/").some(x=>/^\.{1,2}$/.test(x.replace(/%2e/ig,"."))),key+" contains an ambiguous dot path");
  return {href:"https://"+hostname+tail,hostname};
}
function https(v,key){return parseHttps(v,key).href}
function host(v){return parseHttps(v,"URL").hostname}
function day(v,key,now){
  fail(typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v),key+" must be YYYY-MM-DD");
  const d=new Date(v+"T00:00:00Z");fail(!isNaN(d)&&d.toISOString().slice(0,10)===v,key+" is not a date");
  fail(v<=now.toISOString().slice(0,10),key+" cannot be in the future");return v;
}
function texts(v,key,max=10){
  fail(Array.isArray(v)&&v.length>=1&&v.length<=max,key+" requires 1.."+max+" items");
  return [...new Set(v.map(s=>plain(s,key,150)))];
}
function normalizeManifest(manifest,opts={}){
  const now=opts.now??new Date();const draft=opts.draft===true;
  fail(manifest?.schemaVersion===1&&manifest.complete===true&&Array.isArray(manifest.records),"Require complete schemaVersion 1 manifest");
  fail(manifest.records.length>0&&manifest.records.length<=(opts.maxRecords??500),"Source record count invalid");
  const records=[],blocked=[],duplicates=[],seen=new Map(),urls=new Set();
  for (let i=0;i<manifest.records.length;i++){
    const r=manifest.records[i];
    try{
      const id=plain(r?.id,"id",100);fail(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id),"stable lowercase hyphenated ID required");
      const title=plain(r.title,"title",100),description=plain(r.description,"description",300,25),sourceName=plain(r.sourceName,"sourceName",80);
      const sourceUrl=https(r.sourceUrl,"sourceUrl"),officialUrl=https(r.details?.officialUrl,"officialUrl");
      fail(CATEGORIES.includes(r.category),"unknown category");
      const d=r.details;const verifiedAt=day(d.verifiedAt,"verifiedAt",now);
      const age=(Date.parse(now.toISOString().slice(0,10))-Date.parse(verifiedAt))/86400000;
      if(!draft)fail(age<=45,"vendor fact-check expired (45 days)");
      const model=plain(d.pricingModel,"pricingModel",40);
      // Public directory avoids numeric prices and unsupported free/paid guarantees.
      fail(model==="check provider","pricingModel must be check provider; no unverified numeric prices");
      const rd=r.review??{};
      if(!draft){
        fail(r.approved===true&&r.rightsConfirmed===true&&rd.status==="approved","explicit editorial and rights approval required");
        fail(rd.originalCopy===true&&rd.vendorSourceVerified===true,"original copy and vendor source must be checked by reviewer");
        fail(rd.assetRights==="none","third-party logos/screenshots are not allowed");
        const reviewedAt=day(rd.reviewedAt,"reviewedAt",now);fail(reviewedAt>=verifiedAt,"review must follow source check");
        fail(Array.isArray(rd.sourceHosts)&&rd.sourceHosts.includes(host(sourceUrl))&&rd.sourceHosts.includes(host(officialUrl)),"approved source and vendor hostname required");
      }
      const details={officialUrl,pricingModel:model,useCases:texts(d.useCases,"useCases",8),verifiedAt,editorNote:plain(d.editorNote,"editorNote",270,15)};
      let disclosure;
      if(d.affiliateUrl){
        fail(!draft&&rd.affiliateApproved===true&&opts.affiliateAllowed===true,"affiliate links require approval and site enablement");
        details.affiliateUrl=https(d.affiliateUrl,"affiliateUrl");
        fail(Array.isArray(rd.affiliateHosts)&&rd.affiliateHosts.includes(host(details.affiliateUrl)),"approved affiliate hostname required");
        disclosure="We may earn a commission if you purchase through this link.";
      }
      const rec={id,slug:id,title,description,category:r.category,tags:texts(r.tags,"tags",10),sourceName,sourceUrl,details,
        reviewStatus:draft?"research-draft":"approved",reviewedAt:draft?null:rd.reviewedAt,
        seoTitle:title+" — AI Tools Directory",metaDescription:description.slice(0,155),...(disclosure?{disclosure}:{})};
      if(seen.has(id)){
        fail(JSON.stringify(seen.get(id))===JSON.stringify(rec),"conflicting duplicate ID");
        duplicates.push({index:i,id});continue;
      }
      fail(!urls.has(officialUrl),"duplicate official URL");
      seen.set(id,rec);urls.add(officialUrl);records.push(rec);
    }catch(e){blocked.push({index:i,id:typeof r?.id==="string"?r.id.slice(0,100):null,reason:e.message})}
  }
  records.sort((a,b)=>a.title.localeCompare(b.title,"en"));
  return {catalog:{schemaVersion:1,site:"ai-tools",status:draft?"preview":"approved",records},report:{input:manifest.records.length,accepted:records.length,blocked,duplicates}};
}

// A complete human-reviewed listing is required; discovery metadata is not approval.
const c=$('Configure handoff').first().json,incoming=$input.first().json;
if(c.reviewBranch!=='ai-tools-review'||c.publishBranch!=='ai-tools'||c.repoOwner!=='dabaclovis'||c.repoName!=='my-workflow-content')throw Error('Repository and branches are pinned');
let rows,manifest,sha;
if(c.mode==='demo'){rows=incoming.rows;manifest=incoming.manifest}
else{
 rows=$('Collect reviewed rows').first().json.rows;
 if(incoming.statusCode!==200||incoming.body?.type!=='file'||incoming.body.encoding!=='base64'||typeof incoming.body.content!=='string'||!(/^[a-f0-9]{40}$/i.test(incoming.body.sha??'')))throw Error('Expected existing GitHub manifest file and SHA; refusing blind write');
 sha=incoming.body.sha;
 try{manifest=JSON.parse(Buffer.from(incoming.body.content,'base64').toString('utf8'))}catch{throw Error('Current approved manifest is not readable JSON')}
}
fail(Array.isArray(rows)&&rows.length<=c.maxBatch,'Invalid candidate batch');
const now=new Date(),opts={now,affiliateAllowed:false,maxRecords:500};
const current=normalizeManifest(manifest,opts);
if(current.report.blocked.length||current.report.duplicates.length||current.report.accepted!==manifest.records.length)throw Error('Current approved manifest has invalid, stale or duplicate entries; review it before appending');
const originals=manifest.records.slice(),next=originals.slice(),known=new Map(current.catalog.records.map(r=>[r.id,r]));
const toStage=[],blocked=[],appended=[],alreadyStaged=[],seenRows=new Set();
const repoKey=s=>https(s,'GitHub project URL').replace(/\/$/,'').toLowerCase();
const normTitle=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const repoPattern=/^https:\/\/github\.com\/[a-z0-9][a-z0-9-]{0,99}\/[a-z0-9_.-]{1,100}$/i;
function jsonObject(s,label){
 fail(typeof s==='string'&&s.length>0&&s.length<=16000,label+' must be a JSON object string (max 16 KB)');
 let o;try{o=JSON.parse(s)}catch{throw Error(label+' is not valid JSON')}
 fail(o&&typeof o==='object'&&!Array.isArray(o),label+' must be an object');return o;
}
function sanitizedRecord(raw,canonical){
 // Only the verified source-manifest schema is written; never copy private notes,
 // candidateJson, user identifiers, tokens, or arbitrary extra fields.
 const d=canonical.details;
 return {id:canonical.id,title:canonical.title,description:canonical.description,sourceName:canonical.sourceName,sourceUrl:canonical.sourceUrl,category:canonical.category,tags:canonical.tags,approved:true,rightsConfirmed:true,
 details:{officialUrl:d.officialUrl,pricingModel:d.pricingModel,useCases:d.useCases,verifiedAt:d.verifiedAt,editorNote:d.editorNote},
 review:{status:'approved',reviewedAt:canonical.reviewedAt,originalCopy:true,vendorSourceVerified:true,assetRights:'none',affiliateApproved:false,sourceHosts:[...new Set([host(canonical.sourceUrl),host(d.officialUrl)])]}};
}
for(const row of rows){
 try{
  fail(row&&Number.isSafeInteger(row.id)&&row.id>0,'Expected a saved n8n row ID');
  fail(row.reviewStatus==='reviewed','Row is not individually reviewed');
  fail(typeof row.candidateKey==='string'&&(c.mode==='demo'?/^demo-github-[1-9]\d*$/:/^github-[1-9]\d*$/).test(row.candidateKey),'Invalid candidate key or demo row in live mode');
  fail(!seenRows.has(row.candidateKey),'Duplicate candidate key in review batch');seenRows.add(row.candidateKey);
  const candidate=jsonObject(row.candidateJson,'candidateJson');
  fail(candidate.candidateKey===row.candidateKey&&candidate.reviewStatus==='pending'&&candidate.approved===false&&candidate.rightsConfirmed===false,'Discovery provenance and original pending status must be preserved');
  fail(typeof candidate.sourceUrl==='string'&&repoPattern.test(candidate.sourceUrl)&&repoKey(row.sourceUrl)===repoKey(candidate.sourceUrl),'Candidate project URL does not match the queue row');
  if(c.mode==='live')fail(!/^https:\/\/github\.com\/fixture-org\//i.test(candidate.sourceUrl),'Fictional fixtures may not enter live handoff');
  const raw=jsonObject(row.approvedListingJson,'approvedListingJson');
  fail(raw.approved===true&&raw.rightsConfirmed===true&&raw.review?.status==='approved'&&raw.review?.originalCopy===true&&raw.review?.vendorSourceVerified===true&&raw.review?.assetRights==='none'&&raw.review?.affiliateApproved===false,'Individual approval, source verification, original copy and rights attestations required');
  fail(!raw.details?.affiliateUrl,'Affiliate links remain disabled');
  fail(repoKey(raw.sourceUrl)===repoKey(candidate.sourceUrl),'Reviewed source must match the discovered GitHub project');
  fail(typeof raw.description==='string'&&raw.description!==candidate.draftDescription&&!/^This repository is indexed under\b/i.test(raw.description),'Replace the discovery placeholder with original, verified listing copy');
  const validated=normalizeManifest({schemaVersion:1,complete:true,records:[raw]},opts);
  fail(validated.report.accepted===1&&validated.report.blocked.length===0,validated.report.blocked[0]?.reason??'Listing failed editorial validation');
  const record=validated.catalog.records[0],existing=known.get(record.id);
  if(existing){
   fail(JSON.stringify(existing)===JSON.stringify(record),'Existing listing ID has different content; updates require a separate manual review');
   // Duplicate submitted rows for the same listing must not all be marked staged.
   fail(!toStage.some(x=>x.listingId===record.id),'Listing already appears in this batch');
   alreadyStaged.push({candidateKey:row.candidateKey,id:record.id});
  }else{
   fail(![...known.values()].some(r=>normTitle(r.title)===normTitle(record.title)||repoKey(r.sourceUrl)===repoKey(record.sourceUrl)||r.details.officialUrl===record.details.officialUrl),'Existing catalog title, source or official URL conflicts');
   next.push(sanitizedRecord(raw,record));known.set(record.id,record);
   appended.push({candidateKey:row.candidateKey,id:record.id,title:record.title});
  }
  toStage.push({id:row.id,candidateKey:row.candidateKey,approvedListingJson:row.approvedListingJson,listingId:record.id});
 }catch(e){blocked.push({candidateKey:typeof row?.candidateKey==='string'?row.candidateKey:null,reason:e.message})}
}
const merged={...manifest,records:next},final=normalizeManifest(merged,opts);
if(final.report.blocked.length||final.report.duplicates.length||final.report.accepted!==next.length)throw Error('Combined approved manifest failed the publisher validation; refusing entire batch');
const changed=appended.length>0;
const canStage=c.mode==='live'&&c.writeMode==='stage'&&c.ownerReviewConfirmed===true&&rows.length>0&&blocked.length===0;
const report={mode:c.mode,writeMode:c.writeMode,reviewedRows:rows.length,existingCount:originals.length,proposedCount:next.length,appended,alreadyStaged,blocked,changed,canStage,canPublish:false,runAt:now.toISOString(),targetBranch:c.reviewBranch};
let body=null;if(canStage&&changed){const raw=JSON.stringify(merged,null,2)+'\n';fail(Buffer.byteLength(raw,'utf8')<=900000,'Manifest exceeds safe GitHub Contents size');body={message:'Stage individually approved AI tool listings',content:Buffer.from(raw,'utf8').toString('base64'),sha,branch:c.reviewBranch}}
return [{json:{report,apiUrl:c.apiUrl,body,stagedRows:canStage?toStage:[]}}];
