// Private candidate intake only. Never turns discoveries into approved manifest records.
// No network calls, URL constructor, external modules, AI model, copied vendor descriptions or assets.
const c=$('Configure discovery').first().json;
const incoming=$input.first().json;
function check(v,m){if(!v)throw Error(m)}
function bodyOf(response,label){
  check(response?.statusCode===200,label+' request did not succeed');
  let b=response.body;
  if(typeof b==='string'){try{b=JSON.parse(b)}catch{throw Error(label+' response is not JSON')}}
  check(b&&typeof b==='object'&&!Array.isArray(b),label+' response is malformed');
  return b;
}
const manifest=c.mode==='demo'?incoming.manifest:bodyOf($('Fetch approved manifest').first().json,'Approved manifest');
const search=c.mode==='demo'?incoming.search:bodyOf(incoming,'GitHub search');
check(manifest?.schemaVersion===1&&manifest.complete===true&&Array.isArray(manifest.records)&&manifest.records.length>0&&manifest.records.length<=500,'Approved manifest must be a complete schemaVersion 1 snapshot');
check(manifest.records.every(r=>r&&typeof r.title==='string'&&typeof r.id==='string'&&typeof r.sourceUrl==='string'&&typeof r.details?.officialUrl==='string'&&r.approved===true&&r.rightsConfirmed===true&&r.review?.status==='approved'),'Approved manifest contains incomplete or unapproved records');
check(search?.incomplete_results===false&&Array.isArray(search.items)&&search.items.length<=c.searchPageSize,'Search returned incomplete or malformed results; retry later');
const now=Date.now(),today=new Date(now).toISOString().slice(0,10);
const cutoff=Date.parse(c.pushedSince+'T00:00:00Z');
const licenses=new Set(['MIT','Apache-2.0','BSD-2-Clause','BSD-3-Clause','ISC','MPL-2.0','GPL-2.0','GPL-2.0-only','GPL-2.0-or-later','GPL-3.0','GPL-3.0-only','GPL-3.0-or-later','AGPL-3.0','AGPL-3.0-only','AGPL-3.0-or-later','LGPL-2.1','LGPL-2.1-only','LGPL-3.0','LGPL-3.0-only','Unlicense','EUPL-1.2']);
const topicsMap={
 'ai-agents':'Automation','agents':'Automation','workflow-automation':'Automation','automation':'Automation','agentic-ai':'Automation',
 'coding-assistant':'Coding','code-generation':'Coding','developer-tools':'Coding','llm-code':'Coding','ide':'Coding',
 'image-generation':'Design & images','image-editing':'Design & images','diffusion':'Design & images','computer-vision':'Design & images','text-to-image':'Design & images',
 'video-generation':'Video & media','text-to-video':'Video & media','speech-to-text':'Video & media','text-to-speech':'Video & media','audio':'Video & media','video':'Video & media',
 'writing':'Writing & productivity','productivity':'Writing & productivity','document-processing':'Writing & productivity','note-taking':'Writing & productivity',
 'rag':'Assistants & research','retrieval-augmented-generation':'Assistants & research','chatbot':'Assistants & research','llm':'Assistants & research','large-language-models':'Assistants & research','search':'Assistants & research','research-assistant':'Assistants & research','ai-assistant':'Assistants & research'
};
const exclusions=new Set(['awesome','awesome-list','dataset','datasets','tutorial','tutorials','course','courses','research-paper','papers','reading-list','benchmark','benchmarks','model-weights']);
const key=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Minimal conservative HTTPS link parsing; do not resolve or follow candidate links.
// Reject credentials, non-DNS hosts, ports, whitespace, percent-encoded paths, query/fragment.
function publicLink(v){
  if(typeof v!=='string'||v.length>500)return '';
  const m=/^https:\/\/([a-z0-9.-]+)(\/[a-z0-9._~!$&()*+,;=:@/\-]*)?$/i.exec(v.trim());
  if(!m)return '';
  const h=m[1].toLowerCase(),parts=h.split('.');
  if(h.length>253||parts.length<2||!parts.every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))||!/^[a-z][a-z0-9-]*$/.test(parts.at(-1))||/\.(localhost|local|internal|lan|home|test|invalid|onion|example)$/.test(h))return '';
  const p=m[2]??'/';
  if(p.split('/').some(x=>x==='.'||x==='..'))return '';
  return 'https://'+h+p;
}
function urlKey(v){
 const s=publicLink(v);if(!s)return '';
 const normalized=s.replace(/\/+$/,'').replace(/^https:\/\/www\./,'https://');
 return /^https:\/\/github\.com\//i.test(normalized)?normalized.toLowerCase():normalized;
}
const listedNames=new Set(manifest.records.flatMap(r=>[key(r.id),key(r.title)])),listedUrls=new Set(manifest.records.flatMap(r=>[urlKey(r.sourceUrl),urlKey(r.details.officialUrl)]).filter(Boolean));
const seenIds=new Set(),seenURLs=new Set(),seenNames=new Set(),candidates=[],skipped={};
const skip=reason=>{skipped[reason]=(skipped[reason]??0)+1};
for(const r of search.items){
 if(!r||typeof r!=='object'||!Number.isSafeInteger(r.id)||r.id<1){skip('malformed');continue}
 if(seenIds.has(r.id)){skip('duplicateDiscovery');continue}seenIds.add(r.id);
 if(r.private!==false||r.archived!==false||r.disabled!==false||r.fork!==false||r.owner?.type!=='Organization'){skip('nonPublicInactiveForkOrPersonal');continue}
 if(typeof r.full_name!=='string'||! /^[a-z0-9][a-z0-9-]{0,99}\/[a-z0-9_.-]{1,100}$/i.test(r.full_name)||r.name!==r.full_name.split('/')[1]){skip('malformed');continue}
 const repoUrl='https://github.com/'+r.full_name;
 if(urlKey(r.html_url)!==urlKey(repoUrl)||!publicLink(repoUrl)){skip('sourceMismatch');continue}
 const topics=Array.isArray(r.topics)?[...new Set(r.topics.filter(t=>typeof t==='string').map(t=>t.toLowerCase()))]:[];
 if(topics.some(t=>exclusions.has(t))||/(^|[-_.])(awesome|dataset|tutorial|course|paper|benchmark)([-_.]|$)/i.test(r.name)){skip('notToolCandidate');continue}
 const hints=Object.keys(topicsMap).filter(t=>topics.includes(t));
 if(!hints.length){skip('noToolTopicSignal');continue}
 const spdx=r.license?.spdx_id;
 if(!licenses.has(spdx)){skip('missingOrUnrecognizedLicenseSignal');continue}
 const pushed=Date.parse(r.pushed_at);
 if(!Number.isFinite(pushed)||pushed<cutoff||pushed>now+300000||(typeof r.stargazers_count!=='number')||r.stargazers_count<c.minimumStars){skip('activityOrPopularityFilter');continue}
 const homepage=publicLink(r.homepage),title=r.name.replace(/[-_]+/g,' ').trim(),nameKey=key(title);
 const candidateLinks=[urlKey(repoUrl),urlKey(homepage)].filter(Boolean);
 if(!nameKey||listedNames.has(nameKey)||candidateLinks.some(u=>listedUrls.has(u))){skip('existingCatalog');continue}
 if(seenNames.has(nameKey)||candidateLinks.some(u=>seenURLs.has(u))){skip('duplicateDiscovery');continue}
 if(candidates.length>=c.maxCandidates){skip('batchLimit');continue}
 const category=topicsMap[hints[0]];
 // Topic-based orientation, not a claim of capabilities, quality, or permission to reuse content.
 const draftDescription='This repository is indexed under the '+hints.slice(0,3).join(', ')+' GitHub topic'+(hints.length>1?'s':'')+'. Review the official documentation to determine whether it provides a usable tool for '+category.toLowerCase()+'.';
 const candidate={candidateKey:(c.mode==='demo'?'demo-github-':'github-')+r.id,title,sourceUrl:repoUrl,categoryHint:category,draftDescription,homepageHint:homepage,topicHints:hints.slice(0,8),licenseSignal:spdx,lastPushDate:new Date(pushed).toISOString().slice(0,10),discoveredAt:today,reviewStatus:'pending',approved:false,rightsConfirmed:false,notes:'Verify project identity and what it does; confirm source rights and write an original factual listing. The code license signal does not clear names, logos, images, commercial use or other content.'};
 candidates.push(candidate);seenNames.add(nameKey);candidateLinks.forEach(u=>seenURLs.add(u));
}
const report={mode:c.mode,queueMode:c.queueMode,source:'GitHub repository search',input:search.items.length,approvedCatalogCount:manifest.records.length,candidates:candidates.length,skipped,canQueue:c.mode==='live'&&c.queueMode==='queue'&&c.sourceUseConfirmed===true&&candidates.length>0,canPublish:false,runAt:new Date(now).toISOString()};
return [{json:{report,candidates}}];
