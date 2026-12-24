import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {normalizeManifest,validatePublicCatalog,CATEGORIES} from "../scripts/catalog-policy.mjs";
const root=path.resolve(new URL("..",import.meta.url).pathname);
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const config=JSON.parse(read("site.config.json")),manifest=JSON.parse(read("tests/fixture-manifest.json"));
if(process.env.CONTEXT && (process.env.CONTEXT!=="production" || (process.env.BRANCH && process.env.BRANCH!==config.productionBranch))) {config.status="preview";config.contactEnabled=false;}
const currentCatalog=JSON.parse(read("src/data/catalogs/ai-tools.json"));
let passed=0;const check=(name,fn)=>{fn();console.log("PASS",name);passed++};
const draft=normalizeManifest(manifest,{draft:true});const today=new Date().toISOString().slice(0,10);
const reviewed=JSON.parse(JSON.stringify(manifest));
for(const r of reviewed.records){
 r.approved=true;r.rightsConfirmed=true;r.details.verifiedAt=today;
 r.review={status:"approved",reviewedAt:today,originalCopy:true,vendorSourceVerified:true,assetRights:"none",affiliateApproved:false,sourceHosts:[new URL(r.sourceUrl).hostname,new URL(r.details.officialUrl).hostname]};
}
check("12 draft listings for preview, 6 categories",()=>{assert.equal(draft.report.blocked.length,0);assert.equal(draft.catalog.records.length,12);assert.equal(new Set(draft.catalog.records.map(r=>r.category)).size,6)});
check("owner approval is mandatory",()=>{const pending=normalizeManifest(manifest);assert.equal(pending.catalog.records.length,0);assert.equal(pending.report.blocked.length,12)});
const valid=normalizeManifest(reviewed);
check("approved source builds 12 records",()=>{assert.equal(valid.report.blocked.length,0);assert.equal(valid.catalog.records.length,12);assert.equal(valid.catalog.status,"approved")});
check("reject unsafe link",()=>{const a=structuredClone(reviewed);a.records[0].sourceUrl="javascript:alert(1)";assert.equal(normalizeManifest(a).report.blocked.length,1)});
check("reject ambiguous or non-public HTTPS links",()=>{for(const value of ["https://127.0.0.1/","https://2130706433/","https://0x7f000001/","https://localhost/","https://test.local/","https://user@example.com/","https://example.com:444/","https://example.com/%2e%2e/a","https://example.com/%ZZ","https://example.com\\evil","https://example.com/a b"]){const a=structuredClone(reviewed);a.records[0].sourceUrl=value;assert.equal(normalizeManifest(a).report.blocked.length,1,value)}});
check("reject copied assets",()=>{const a=structuredClone(reviewed);a.records[0].review.assetRights="licensed-logo";assert.equal(normalizeManifest(a).report.blocked.length,1)});
check("reject stale verification",()=>{const a=structuredClone(reviewed);a.records[0].details.verifiedAt="2000-01-01";assert.equal(normalizeManifest(a).report.blocked.length,1)});
check("reject unknown source host",()=>{const a=structuredClone(reviewed);a.records[0].review.sourceHosts=[];assert.equal(normalizeManifest(a).report.blocked.length,1)});
check("deduplicate exact and reject conflicts",()=>{const a=structuredClone(reviewed);a.records.push(structuredClone(a.records[0]));assert.equal(normalizeManifest(a).report.duplicates.length,1);a.records.at(-1).description+=" changed";assert.equal(normalizeManifest(a).report.blocked.length,1)});
check("reject affiliate links by default",()=>{const a=structuredClone(reviewed);a.records[0].details.affiliateUrl="https://example.com/ref";assert.equal(normalizeManifest(a).report.blocked.length,1)});
check("allow approved affiliate and add disclosure",()=>{const a=structuredClone(reviewed);const r=a.records[0];r.details.affiliateUrl="https://example.com/ref";r.review.affiliateApproved=true;r.review.affiliateHosts=["example.com"];const x=normalizeManifest(a,{affiliateAllowed:true});assert.equal(x.report.blocked.length,0);assert(x.catalog.records.find(y=>y.id===r.id).disclosure)});
check("production build rejects unapproved catalog",()=>{assert.throws(()=>validatePublicCatalog(draft.catalog,{...config,status:"live",privacyReviewed:true,policyReviewed:true,catalogReviewed:true,contactEnabled:true,operatorLegalName:"Demo test operator",contactEmail:"test@example.com",retentionDaysAfterResolution:90,retentionProcessConfirmed:true}),/Research draft/)});
check("approved catalog passes production validation with launch gates",()=>{validatePublicCatalog(valid.catalog,{...config,status:"live",privacyReviewed:true,policyReviewed:true,catalogReviewed:true,contactEnabled:true,operatorLegalName:"Demo test operator",contactEmail:"test@example.com",retentionDaysAfterResolution:90,retentionProcessConfirmed:true})});
const files=fs.readdirSync(path.join(root,"dist"),{recursive:true}).filter(x=>x.endsWith(".html"));
check("static HTML page count and search index match catalog",()=>{assert.equal(files.length,19+currentCatalog.records.length);assert.equal(JSON.parse(read("dist/search-index.json")).length,currentCatalog.records.length)});
check("internal links resolve, no unsafe protocols",()=>{
 for(const f of files){const html=read("dist/"+f);assert(!/href="javascript:/i.test(html));for(const m of html.matchAll(/href="(\/[^"#?]*)"/g)){
   const u=m[1];const rel=u==="/"?"index.html":u.endsWith("/")?u.slice(1)+"index.html":u.slice(1);
   assert(fs.existsSync(path.join(root,"dist",rel)),f+" broken link "+u);
 }}
});
check("all policy pages, sitemap and robots",()=>{for(const page of ["about","contact","privacy","terms","editorial-policy","affiliate-disclosure","copyright","sitemap"])assert(fs.existsSync(path.join(root,"dist",page,"index.html")));assert(read("dist/sitemap.xml").includes("https://aitools.brotherfall.com/tools/"+currentCatalog.records[0].slug+"/"));assert(read("dist/robots.txt").includes("Allow: /"));assert(!read("dist/robots.txt").includes("Disallow: /"));assert.equal(read("dist/robots.txt").includes("Sitemap: "+config.domain+"/sitemap.xml"),config.status==="live")});
check("unique page titles, descriptions, canonicals and social sharing metadata",()=>{
 const titles=new Set(),canonicals=new Set();
 for(const f of files){
  const html=read("dist/"+f);
  const title=html.match(/<title>(.*?)<\/title>/)?.[1];
  const description=html.match(/<meta name="description" content="([^"]*)"/)?.[1];
  const canonical=html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
  assert(title&&!titles.has(title),"duplicate or missing page title: "+f);titles.add(title);
  assert(description&&canonical?.startsWith(config.domain+"/")&&!canonicals.has(canonical),"missing metadata or duplicate canonical: "+f);canonicals.add(canonical);
  assert(html.includes('property="og:image" content="'+config.domain+'/assets/share-card.png"'));
  assert(html.includes('name="twitter:card" content="summary_large_image"'));
  assert(html.includes('property="og:image:alt"'));
  if(!["404.html",path.join("contact","thanks","index.html")].includes(f)){
   const structured=html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1];
   assert(structured,"missing JSON-LD: "+f);const schema=JSON.parse(structured);
   assert.equal(schema["@context"],"https://schema.org");assert(schema["@graph"].some(x=>x.url===canonical));
  }
 }
 const image=fs.readFileSync(path.join(root,"dist/assets/share-card.png"));assert.equal(image.readUInt32BE(16),1200);assert.equal(image.readUInt32BE(20),630);
});
check("sitemap includes unique public routes and excludes confirmation and 404",()=>{
 const xml=read("dist/sitemap.xml");const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(x=>x[1]);
 assert.equal(urls.length,files.length-2);assert.equal(new Set(urls).size,urls.length);
 assert(!urls.some(x=>x.endsWith("/contact/thanks/")||x.endsWith("/404.html")));
 for(const url of urls){const rel=new URL(url).pathname;assert(fs.existsSync(path.join(root,"dist",rel==="/"?"index.html":rel.slice(1)+"index.html")))}
 assert(read("dist/_headers").includes("Content-Type: application/xml; charset=utf-8"));
 assert(read("dist/_headers").includes("Content-Type: text/plain; charset=utf-8"));
});
check("email contact and privacy reflect deployment mode",()=>{
 const html=read("dist/contact/index.html"), privacy=read("dist/privacy/index.html");
 assert(!html.includes("<form"));assert(!html.includes('data-netlify="true"'));
 if(config.status==="preview"){assert(html.includes("Contact is disabled"));assert(!html.includes("mailto:"));assert(!html.includes(config.contactEmail))}
 else {
  assert(html.includes("mailto:"+config.contactEmail+"?subject="));assert(html.includes(config.contactEmail));assert(privacy.includes(config.operatorLegalName));
  assert(privacy.includes("Yahoo Mail"));assert(privacy.includes(config.retentionDaysAfterResolution+" days"));
  for(const topic of ["Suggest a tool","Listing correction","Copyright or trademark concern","Privacy request","General question"])assert(html.includes(encodeURIComponent("Brotherfall AI Tools: "+topic)));
 }
 assert(!privacy.includes("contact-form service"));
 assert(read("dist/contact/thanks/index.html").includes("No message has been submitted"));
});
check("launch gate rejects missing or unsafe email",()=>{
 const c={...config,status:"live",privacyReviewed:true,policyReviewed:true,catalogReviewed:true,contactEnabled:true,operatorLegalName:"Demo test operator",retentionDaysAfterResolution:90,retentionProcessConfirmed:true};
 for(const email of ["", "invalid", "a@example.com?bcc=x", "a@example.com\nBCC:x"])assert.throws(()=>validatePublicCatalog(valid.catalog,{...c,contactEmail:email}),/contact email/);
});
check("public pages indexable only in live mode; preview and utility pages noindex",()=>{
 const headers=read("dist/_headers");
 for(const f of files){
  const noindex=config.status==="preview"||f==="404.html"||f===path.join("contact","thanks","index.html");
  assert(read("dist/"+f).includes('name="robots" content="'+(noindex?"noindex, nofollow":"index, follow")+'"'),f);
 }
 assert.equal(headers.split("/sitemap.xml")[0].includes("X-Robots-Tag: noindex"),config.status==="preview");
 assert.equal(read("dist/index.html").includes('<div class="preview-banner">'),config.status==="preview");
 assert(headers.includes("Content-Security-Policy"));
});
check("approved manifest matches public catalog in production",()=>{
 if(config.status!=="live")return;
 const source=JSON.parse(read("src/data/approved-tools.json"));
 const result=normalizeManifest(source,{draft:currentCatalog.status==="preview",affiliateAllowed:config.affiliateEnabled});
 assert.equal(result.report.blocked.length,0);
 assert.deepEqual(result.catalog,currentCatalog);
});
check("n8n workflow graph, demo, approved source and stage-only branch",()=>{
 const w=JSON.parse(read("n8n/01-ai-tools-editorial-publisher.json"));assert.equal(w.active,false);assert.equal(read("n8n/validate-and-build-catalog.js").trimEnd(),w.nodes.find(n=>n.name==="Validate & build catalog").parameters.jsCode.trimEnd());const names=new Set(w.nodes.map(n=>n.name));for(const [from,c] of Object.entries(w.connections)){assert(names.has(from));for(const output of c.main)for(const n of output)assert(names.has(n.node))}
 const execute=(name,input=[],lookup={},override)=>{const n=w.nodes.find(n=>n.name===name);const out=json=>({json});return new Function("$input","$","Buffer","URL",override??n.parameters.jsCode)({first:()=>out(input[0]),all:()=>input.map(out)},n=>({first:()=>out(lookup[n])}),Buffer,undefined)[0].json};
 const c=execute("Configure workflow"),demo=execute("Demo fixture"),r=execute("Validate & build catalog",[demo],{"Configure workflow":c});assert.equal(r.catalog.records.length,1);assert.equal(r.report.duplicates.length,1);assert(!r.report.canWrite);
 const cfgCode=w.nodes.find(n=>n.name==="Configure workflow").parameters.jsCode;
 assert.throws(()=>execute("Configure workflow",[],{},cfgCode.replace('"writeMode":"preview"','"writeMode":"publish"')),/Only preview or stage/);
 const lc={...c,sourceMode:"live",writeMode:"stage",sourceRightsConfirmed:true};
 const rr=execute("Validate & build catalog",[{statusCode:200,body:reviewed}],{"Configure workflow":lc});assert(rr.report.canWrite);
 const source=JSON.parse(read("src/data/approved-tools.json"));const actual=execute("Validate & build catalog",[{statusCode:200,body:source}],{"Configure workflow":lc});assert.equal(actual.report.blocked.length,0);assert.deepEqual(actual.catalog,currentCatalog);
 const same=execute("Prepare conditional commit",[{statusCode:200,body:{type:"file",sha:"test-sha",encoding:"base64",content:Buffer.from(JSON.stringify(currentCatalog)).toString("base64")}}],{"Configure workflow":lc,"Validate & build catalog":actual});assert.equal(same.changed,false);
 const held=execute("Validate & build catalog",[{statusCode:200,body:manifest}],{"Configure workflow":lc});assert(!held.report.canWrite);
 const prepared=execute("Prepare conditional commit",[{statusCode:404}],{"Configure workflow":lc,"Validate & build catalog":rr});assert(prepared.changed);assert.equal(prepared.body.branch,"ai-tools-review");
});
console.log("Passed",passed,"checks.");

await import("./verify-discovery.mjs");

await import("./verify-handoff.mjs");
