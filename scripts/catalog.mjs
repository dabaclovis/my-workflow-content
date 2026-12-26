// The n8n catalog is a reviewed editorial snapshot, not a product-advertising API cache.
const ASIN = /^[A-Z0-9]{10}$/;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const text = (v, name, min, max) => {
  check(typeof v === "string", name + " must be text");
  const s = v.trim().replace(/\s+/g, " ");
  check(s.length >= min && s.length <= max && !/[<>\u0000-\u001f]/.test(s), name + " is invalid");
  return s;
};
const url = (v, name) => {
  check(typeof v === "string" && v.length <= 2048 && !/[\s\\<>]/.test(v), name + " is invalid");
  let u; try { u = new URL(v); } catch { throw new Error(name + " is not a URL"); }
  check(u.protocol === "https:" && !u.username && !u.password && !u.port, name + " must be HTTPS");
  return u;
};
function imagePair(image, source) {
  const i = url(image,"image URL"), s = url(source,"image source");
  if (i.hostname === "upload.wikimedia.org" && /^\/wikipedia\/commons\/[^?#]+\.(?:jpe?g|png|webp)$/i.test(i.pathname)
      && s.hostname === "commons.wikimedia.org" && /^\/wiki\/File:/i.test(s.pathname)) {
    try {
      const normalize = x => decodeURIComponent(x).replace(/_/g," ").normalize("NFC");
      const original = i.pathname.includes("/thumb/") ? i.pathname.split("/").at(-2) : i.pathname.split("/").at(-1);
      if (normalize(original) === normalize(s.pathname.replace(/^\/wiki\/File:/i,""))) return "wikimedia";
    } catch { return null; }
  }
  const a = i.hostname === "live.staticflickr.com" && /^\/\d+\/(\d+)_[a-z0-9]+(?:_[a-z0-9]+)?\.(?:jpe?g|png|webp)$/i.exec(i.pathname);
  const b = ["flickr.com","www.flickr.com"].includes(s.hostname) && /^\/photos\/[^/]+\/(\d+)\/?$/.exec(s.pathname);
  return a && b && a[1] === b[1] ? "flickr" : null;
}
function date(v, name) {
  check(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v), name+" must be YYYY-MM-DD");
  const d = new Date(v+"T00:00:00Z");
  check(Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v && d.getTime() <= Date.now()+86400000, name+" invalid");
  return v;
}
export function validateCatalog(data, config) {
  check(data?.schemaVersion === 1 && data.site === "affiliate-products" && Array.isArray(data.records), "Invalid affiliate-products catalog schema");
  check(data.records.length <= 500, "Too many catalog rows");
  const ids = new Set(), slugs = new Set();
  return data.records.map((r, index) => {
    const d = r?.details, asin = d?.asin;
    check(ASIN.test(asin||"") && r.id === "amazon::"+asin && r.slug === "amazon-"+asin.toLowerCase(), "Row "+index+": invalid ASIN/id/slug");
    check(!ids.has(asin) && !slugs.has(r.slug), "Duplicate product "+asin);
    ids.add(asin); slugs.add(r.slug);
    const title = text(r.title,"Title",2,160), description = text(r.description,"Description",10,800);
    check(description !== "Product details awaiting editorial review." && !/^Amazon product [A-Z0-9]{10}$/.test(title), "Unreviewed draft "+asin);
    const category = text(r.category||"General","Category",1,70);
    check(Array.isArray(r.tags) && r.tags.length <= 12,"Invalid tags");
    const tags = r.tags.map(t=>text(t,"Tag",1,60));
    const v = url(d.affiliateUrl,"Affiliate link");
    const dest = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:\/|$)/i.exec(v.pathname);
    check(["amazon.com","www.amazon.com"].includes(v.hostname) && dest?.[1]?.toUpperCase() === asin &&
      v.searchParams.getAll("tag").length === 1 && v.searchParams.get("tag") === config.trackingTag, "Invalid affiliate link "+asin);
    const verifiedAt = date(d.verifiedAt,"Verified date");
    check(!("price" in d) && !("rating" in d) && !("discountPercent" in d), "Unapproved dynamic merchandising data");
    let image = null;
    if (d.image) {
      const i = d.image;
      const provider = imagePair(i.url,i.sourceUrl);
      check(provider && (!i.provider || i.provider === provider), "Invalid approved image source "+asin);
      const l = url(i.licenseUrl,"License URL");
      check(["creativecommons.org","www.creativecommons.org"].includes(l.hostname) &&
        /^\/(?:licenses\/(?:by|by-sa)\/(?:2\.0|2\.5|3\.0|4\.0)|publicdomain\/(?:zero|mark)\/1\.0)\/?$/.test(l.pathname) &&
        !l.search && !l.hash, "Unsupported image reuse license "+asin);
      image = {url:i.url,sourceUrl:i.sourceUrl,licenseUrl:i.licenseUrl,license:text(i.license,"Image license",2,80),
        credit:text(i.credit,"Image credit",2,300),changes:text(i.changes||"none","Changes",1,100),verifiedAt:date(i.verifiedAt,"Image verification date")};
    }
    return {id:r.id,slug:r.slug,asin,title,description,category,tags,affiliateUrl:d.affiliateUrl,verifiedAt,image};
  });
}
export const escape = (v) => String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[x]);
export function canIndex(config, records, env) {
  return config.launchApproved === true && records.length > 0 && env.CONTEXT === "production" && env.BRANCH === config.productionBranch;
}
