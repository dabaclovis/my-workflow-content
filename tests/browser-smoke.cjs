// Local optional browser test: requires playwright and a Chromium executable.
// Run: node tests/browser-smoke.cjs /absolute/path/to/preview.html
const {chromium}=require("playwright");const {pathToFileURL}=require("node:url");const path=require("node:path");const assert=require("node:assert/strict");
(async()=>{
 const url=pathToFileURL(path.resolve(process.argv[2]||"../Brotherfall-AI-Tools-Preview.html")).href;
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(url);await page.locator(".hero h1").waitFor();assert.equal(await page.locator(".tool-card:visible").count(),12);
 await page.screenshot({path:"../hero-desktop-review.png",fullPage:true});
 await page.locator("#hero-search").fill("coding");await page.locator("[data-hero-search] button").click();await page.locator("main h1").waitFor();
 assert.equal(await page.locator(".results-status").textContent(),"2 tools found");console.log("PASS hero search routes to matching directory results");
 await page.locator("[data-clear]").first().click();assert.equal(await page.locator(".results-status").textContent(),"12 tools found");
 await page.getByRole("button",{name:"Design & images",exact:true}).click();assert.equal(await page.locator(".results-status").textContent(),"2 tools found");console.log("PASS category filters");
 await page.locator(".tool-card:visible").first().getByRole("link",{name:"View details →"}).click();await page.locator(".detail-card h1").waitFor();assert(await page.getByRole("link",{name:"Official website ↗"}).isVisible());
 assert(await page.getByRole("link",{name:"Read supporting source ↗"}).isVisible());console.log("PASS tool details and official source links");
 await page.getByRole("link",{name:"Privacy policy",exact:true}).click();await page.locator("main h1").waitFor();assert.equal(await page.locator("main h1").textContent(),"Privacy policy");
 await page.getByRole("link",{name:"Contact / suggest a tool"}).click();await page.locator("main h1").waitFor();assert(await page.getByRole("status").filter({hasText:"Contact is disabled"}).isVisible());assert.equal(await page.locator('main a[href^="mailto:"]').count(),0);console.log("PASS privacy navigation and disabled preview contact");
 await page.setViewportSize({width:390,height:844});await page.goto(url);await page.locator(".hero h1").waitFor();await page.screenshot({path:"../hero-mobile-review.png",fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.getByRole("button",{name:"Menu ☰"}).click();assert(await page.getByRole("link",{name:"Browse tools",exact:true}).first().isVisible());console.log("PASS mobile layout and navigation");
 assert.deepEqual(errors,[]);console.log("PASS no browser JavaScript errors");await browser.close()
})().catch(e=>{console.error(e);process.exit(1)});
