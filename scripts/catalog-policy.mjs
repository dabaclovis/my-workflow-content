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
function https(v,key){
  let u;try{u=new URL(plain(v,key,2048))}catch{throw new Error(key+" must be an absolute URL")}
  fail(u.protocol==="https:"&&!u.username&&!u.password&&u.hostname!=="localhost"&&!u.hostname.includes(":")&&!/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(u.hostname),key+" must be a public HTTPS URL without credentials");
  return u.href;
}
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
        fail(Array.isArray(rd.sourceHosts)&&rd.sourceHosts.includes(new URL(sourceUrl).hostname)&&rd.sourceHosts.includes(new URL(officialUrl).hostname),"approved source and vendor hostname required");
      }
      const details={officialUrl,pricingModel:model,useCases:texts(d.useCases,"useCases",8),verifiedAt,editorNote:plain(d.editorNote,"editorNote",270,15)};
      let disclosure;
      if(d.affiliateUrl){
        fail(!draft&&rd.affiliateApproved===true&&opts.affiliateAllowed===true,"affiliate links require approval and site enablement");
        details.affiliateUrl=https(d.affiliateUrl,"affiliateUrl");
        fail(Array.isArray(rd.affiliateHosts)&&rd.affiliateHosts.includes(new URL(details.affiliateUrl).hostname),"approved affiliate hostname required");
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
export { CATEGORIES,CODES,normalizeManifest,validatePublicCatalog };
