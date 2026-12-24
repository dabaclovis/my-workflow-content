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
// Sanitizes public catalog; used by static generator as a second gate.
function validatePublicCatalog(catalog,config,now=new Date()){
  fail(catalog?.schemaVersion===1&&catalog.site==="ai-tools"&&["approved","preview"].includes(catalog.status)&&Array.isArray(catalog.records),"Invalid catalog");
  fail(catalog.records.length>0&&catalog.records.length<=500,"Catalog must contain 1–500 records");
  const seen=new Set(),vendorUrls=new Set(),live=config.status==="live";
  if(live){
    fail(config.catalogReviewed&&config.policyReviewed&&config.privacyReviewed&&config.contactEnabled,"Launch approvals and monitored contact are required");
    fail(typeof config.operatorLegalName==="string"&&config.operatorLegalName.trim().length>=2&&Number.isInteger(config.retentionDaysAfterResolution)&&config.retentionDaysAfterResolution>0&&config.retentionProcessConfirmed===true,"Confirm legal operator and implemented retention process");
    fail(typeof config.contactEmail==="string" && /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(config.contactEmail) && config.contactEmail.length<=254,"A valid monitored contact email is required");
    fail(catalog.status==="approved","Research draft catalog cannot be published");
  }
  for(const r of catalog.records){
    fail(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.id)&&r.slug===r.id&&!seen.has(r.id),"Invalid duplicate or unsafe slug");
    seen.add(r.id);plain(r.title,"title",100);plain(r.description,"description",300,25);plain(r.sourceName,"sourceName",80);
    fail(CATEGORIES.includes(r.category),"invalid category");texts(r.tags,"tags");https(r.sourceUrl,"sourceUrl");const official=https(r.details?.officialUrl,"officialUrl");fail(!vendorUrls.has(official),"duplicate official URL");vendorUrls.add(official);
    const verified=day(r.details.verifiedAt,"verifiedAt",now);
    fail(r.details.pricingModel==="check provider","No unverified pricing");texts(r.details.useCases,"useCases",8);plain(r.details.editorNote,"editorNote",270,15);
    fail(r.reviewStatus==="approved"||r.reviewStatus==="research-draft","review state invalid");
    if(live){fail(r.reviewStatus==="approved","Only approved listings may publish");const rd=day(r.reviewedAt,"reviewedAt",now);fail(rd>=verified,"Review before fact check");fail((Date.parse(now.toISOString().slice(0,10))-Date.parse(verified))/86400000<=45,"Source verification stale: "+r.id)}
    if(r.details.affiliateUrl){fail(config.affiliateEnabled===true&&r.reviewStatus==="approved","Affiliate links disabled");https(r.details.affiliateUrl,"affiliateUrl");plain(r.disclosure,"disclosure",200)}
  }
  return catalog;
}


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
return [{json:{catalog:result.catalog,report:{...result.report,site:c.site,sourceMode:c.sourceMode,writeMode:c.writeMode,runAt:new Date().toISOString(),canWrite,reasons}}}];
