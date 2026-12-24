import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {normalizeManifest,validatePublicCatalog} from "./catalog-policy.mjs";
import { e,nav,footer,makePages } from "./pages.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const cfg=JSON.parse(read("site.config.json"));
// Netlify branch deploys and deploy previews must not index or accept messages.
if(process.env.CONTEXT && (process.env.CONTEXT!=="production" || (process.env.BRANCH && process.env.BRANCH!==cfg.productionBranch))) { cfg.status="preview"; cfg.contactEnabled=false; }
if(!["preview","live"].includes(cfg.status)||cfg.domain!=="https://aitools.brotherfall.com"||!cfg.operatorDisplayName)throw Error("Review site config");
const dist=path.join(root,"dist");
const publicCatalog="src/data/catalogs/ai-tools.json";
if(!fs.existsSync(path.join(root,publicCatalog))){
  if(cfg.status!=="preview")throw Error("No approved catalog; run editorial workflow first");
  const seed=normalizeManifest(JSON.parse(read("src/data/approved-tools.json")),{draft:true});
  if(seed.report.blocked.length)throw Error(JSON.stringify(seed.report));
  fs.writeFileSync(path.join(root,publicCatalog),JSON.stringify(seed.catalog,null,2)+"\n");
}
const catalog=validatePublicCatalog(JSON.parse(read(publicCatalog)),cfg);
const records=catalog.records;
const pages=makePages(records,cfg);
const css=read("src/assets/style.css"),js=read("src/assets/search.js");
const index=records.map(r=>({id:r.id,slug:r.slug,title:r.title,category:r.category,verifiedAt:r.details.verifiedAt,text:[r.title,r.description,r.category,r.sourceName,...r.tags,...r.details.useCases].join(" ")}));
const jsonScript=JSON.stringify(index).replaceAll("<","\\u003c").replaceAll(">","\\u003e").replaceAll("&","\\u0026");
const banner=cfg.status==="preview"?'<div class="preview-banner">Preview · Review deployment. Search works; contact is disabled.</div>':"";
const write=(p,x)=>{const f=path.join(dist,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,x)};
fs.rmSync(dist,{recursive:true,force:true});fs.mkdirSync(dist,{recursive:true});
write("assets/style.css",css);write("assets/search.js",js);
fs.copyFileSync(path.join(root,"src/assets/favicon.png"),path.join(dist,"assets/favicon.png"));
fs.copyFileSync(path.join(root,"src/assets/share-card.png"),path.join(dist,"assets/share-card.png"));
const socialImage=cfg.domain+"/assets/share-card.png";
const socialAlt="Brotherfall AI Tools — discover tools by task and category";
const safeJson=obj=>JSON.stringify(obj).replaceAll("<","\\u003c").replaceAll(">","\\u003e").replaceAll("&","\\u0026");
function schemaFor(route,page,title,canonical){
 const webSite={"@type":"WebSite","@id":cfg.domain+"/#website",name:cfg.name,url:cfg.domain+"/"};
 const webPage={"@type":route==="/directory/"||route.startsWith("/categories/")?"CollectionPage":"WebPage","@id":canonical+"#webpage",url:canonical,name:title,description:page.desc,isPartOf:{"@id":webSite["@id"]},inLanguage:"en"};
 const graph=[webPage];
 if(route==="/")graph.unshift(webSite);
 else {const items=[{"@type":"ListItem",position:1,name:"Home",item:cfg.domain+"/"}];if(route.startsWith("/tools/"))items.push({"@type":"ListItem",position:2,name:"Browse AI tools",item:cfg.domain+"/directory/"});else if(route.startsWith("/categories/")&&route!=="/categories/")items.push({"@type":"ListItem",position:2,name:"Categories",item:cfg.domain+"/categories/"});items.push({"@type":"ListItem",position:items.length+1,name:page.title,item:canonical});graph.push({"@type":"BreadcrumbList",itemListElement:items});}
 return safeJson({"@context":"https://schema.org","@graph":graph});
}
write("search-index.json",JSON.stringify(index,null,2)+"\n");
for(const [route,page] of pages){
 const noindex=cfg.status==="preview"||page.noindex;
 const canonical=cfg.domain+route;
 const title=route==="/"?"AI Tools Directory | Brotherfall":(page.seoTitle||page.title)+" | Brotherfall";
 const structuredData=page.noindex?"":`<script type="application/ld+json">${schemaFor(route,page,title,canonical)}</script>`;
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title><meta name="description" content="${e(page.desc)}"><meta name="robots" content="${noindex?"noindex, nofollow":"index, follow"}"><link rel="canonical" href="${e(canonical)}"><meta property="og:type" content="website"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(page.desc)}"><meta property="og:url" content="${e(canonical)}"><meta property="og:site_name" content="${e(cfg.name)}"><meta property="og:image" content="${e(socialImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${e(socialAlt)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${e(title)}"><meta name="twitter:description" content="${e(page.desc)}"><meta name="twitter:image" content="${e(socialImage)}"><meta name="twitter:image:alt" content="${e(socialAlt)}">${structuredData}<meta name="theme-color" content="#143e35"><link rel="icon" href="/assets/favicon.png" type="image/png"><link rel="stylesheet" href="/assets/style.css"></head><body>${banner}${nav()}<main id="main">${page.body}</main>${footer(cfg)}<script id="search-index" type="application/json">${jsonScript}</script><script src="/assets/search.js" defer></script></body></html>`;
 write(route==="/"?"index.html":route.endsWith(".html")?route.slice(1):route.slice(1)+"index.html",html);
}
const urls=[...pages].filter(([,p])=>!p.noindex).map(([route])=>`  <url><loc>${e(cfg.domain+route)}</loc></url>`).join("\n");
write("sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
// The preview is intentionally noindex. Allow crawling so engines can read that directive,
// rather than masking it with a robots.txt disallow. Only advertise the sitemap in live mode.
write("robots.txt",cfg.status==="preview"?"User-agent: *\nAllow: /\n":"User-agent: *\nAllow: /\nSitemap: "+cfg.domain+"/sitemap.xml\n");
write("_headers",`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
${cfg.status==="preview"?"  X-Robots-Tag: noindex, nofollow\n":""}
/sitemap.xml
  Content-Type: application/xml; charset=utf-8
  Cache-Control: public, max-age=0, must-revalidate
/robots.txt
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=0, must-revalidate
/assets/share-card.png
  Content-Type: image/png
  Cache-Control: public, max-age=86400
/search-index.json
  Cache-Control: public, max-age=300
/contact/thanks/
  X-Robots-Tag: noindex, nofollow
/404.html
  X-Robots-Tag: noindex, nofollow
`);
const previewPath=process.argv.includes("--preview-artifact")?process.argv[process.argv.indexOf("--preview-artifact")+1]:null;
if(previewPath){
 // Self-contained artifact. Every internal page is reachable via a hash route.
 // Forms and affiliate publishing remain disabled even if the source config is live.
 const pcfg={...cfg,status:"preview",contactEnabled:false,affiliateEnabled:false};
 const pp=makePages(records,pcfg);
 const convert=html=>html.replace(/href="\/(?!\/)([^"]*)"/g,'href="#/$1"').replace(/data-route="\/(?!\/)([^"]*)"/g,'data-route="#/$1"').replace(/action="\/(?!\/)([^"]*)"/g,'action="#/$1"');
 const templates=[...pp].map(([route,p])=>`<template data-page="${e(route)}" data-title="${e(p.title)}">${convert(p.body)}</template>`).join("");
 const router=`function route(){const hash=location.hash;const path=hash.startsWith("#/")?hash.slice(1).split("?")[0]:"/";const t=[...document.querySelectorAll("template[data-page]")].find(x=>x.dataset.page===path)||document.querySelector('template[data-page="/404.html"]');const main=document.getElementById("main");main.replaceChildren(t.content.cloneNode(true));document.title=t.dataset.title+" | Brotherfall AI Tools";window.attachDirectory(main);window.attachHeroSearch(main);window.scrollTo({top:0,behavior:"instant"});document.querySelectorAll(".nav-links a").forEach(a=>{if(a.getAttribute("href")==="#"+path)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")})}document.addEventListener("DOMContentLoaded",()=>{window.attachNavigation();route()});addEventListener("hashchange",()=>{if(location.hash.startsWith("#/"))route()});`;
 const favicon=fs.readFileSync(path.join(root,"src/assets/favicon.png")).toString("base64");
 const standalone=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Brotherfall AI Tools — Interactive Preview</title><meta name="robots" content="noindex,nofollow"><link rel="icon" type="image/png" href="data:image/png;base64,${favicon}"><style>${css}</style></head><body><div class="preview-banner">Interactive preview · All pages and search work locally. Contact is disabled.</div>${convert(nav())}<main id="main"></main>${convert(footer(pcfg))}${templates}<script id="search-index" type="application/json">${jsonScript}</script><script>${js}</script><script>${router}</script></body></html>`;
 fs.writeFileSync(path.resolve(previewPath),standalone);
}
console.log(`Built ${pages.size} static pages, ${records.length} tool records, 6 categories (${cfg.status}).`);
