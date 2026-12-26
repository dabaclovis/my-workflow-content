import {readFile,mkdir,writeFile,copyFile,rm} from "node:fs/promises";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
import {validateCatalog,canIndex,escape} from "./catalog.mjs";
import {homepage,policyPages,policy,pageShell} from "./pages.mjs";
const root=fileURLToPath(new URL("..",import.meta.url)), out=join(root,"dist");
const c=JSON.parse(await readFile(join(root,"site.config.json"),"utf8"));
const records=validateCatalog(JSON.parse(await readFile(join(root,"src/data/catalogs/affiliate-products.json"),"utf8")),c);
const indexable=canIndex(c,records,process.env);
if(c.launchApproved && process.env.CONTEXT==="production"&&records.length===0)throw new Error("Cannot launch with an empty approved catalog");
await rm(out,{recursive:true,force:true});await mkdir(join(out,"assets"),{recursive:true});
const write=async (path,content)=>{await mkdir(resolve(out,path,".."),{recursive:true});await writeFile(join(out,path),content);};
await write("index.html",homepage(c,records,indexable));
for(const page of policyPages)await write(page.path+"/index.html",policy(c,page,indexable));
await write("404.html",pageShell({config:c,title:"Page not found",description:"The requested page could not be found.",path:"/404.html",indexable:false,content:'<main class="container policy-wrap" id="main"><article class="policy"><h1>Page not found</h1><p>The page may have moved or no longer exists.</p><a class="secondary-btn" href="/">Return to the catalog</a></article></main>'}));
for(const [src,name] of [["src/styles/main.css","main.css"],["src/js/app.js","app.js"],["src/assets/favicon.png","favicon.png"],["src/assets/share-card.png","share-card.png"]])await copyFile(join(root,src),join(out,"assets",name));
const routes=["/",...policyPages.map(p=>"/"+p.path+"/")];
await write("sitemap.xml",'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+(indexable?routes.map(p=>'<url><loc>'+escape(c.url+p)+'</loc></url>').join(""):"")+'</urlset>\n');
await write("robots.txt","User-agent: *\nAllow: /\n"+(indexable?"Sitemap: "+c.url+"/sitemap.xml\n":"# Preview: pages carry noindex, follow.\n"));
const headers = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  X-Frame-Options: DENY",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
  "  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://live.staticflickr.com https://upload.wikimedia.org; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  ...(indexable?[]:["  X-Robots-Tag: noindex, follow"]),
  "/assets/*",
  "  Cache-Control: public, max-age=3600"
];
await write("_headers",headers.join("\n")+"\n");
console.log(JSON.stringify({site:c.name,records:records.length,pages:routes.length,indexable,output:"dist"},null,2));
