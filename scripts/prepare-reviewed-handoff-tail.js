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
