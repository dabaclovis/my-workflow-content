// Client-side search. The static JSON index is loaded on HTTP; embedded index
// keeps the downloadable preview and local-file browsing usable without network.
(() => {
  let index=null;
  function readEmbedded(){const el=document.getElementById("search-index");try{return JSON.parse(el?.textContent||"[]")}catch{return []}}
  index=readEmbedded();
  if(location.protocol==="https:"||location.protocol==="http:"){
    fetch("/search-index.json",{credentials:"same-origin",cache:"force-cache"})
      .then(r=>{if(!r.ok)throw Error("index unavailable");return r.json()})
      .then(x=>{if(Array.isArray(x)){index=x;document.querySelectorAll(".directory-section").forEach(s=>s.dispatchEvent(new Event("index-ready")))}}).catch(()=>{});
  }
  function normalize(s){return String(s??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase()}
  window.attachDirectory=function(root=document){
    root.querySelectorAll(".directory-section").forEach(section=>{
      if(section.dataset.ready)return;section.dataset.ready="yes";
      const q=section.querySelector("[data-query]"),sort=section.querySelector("[data-sort]"),grid=section.querySelector(".card-grid"),status=section.querySelector(".results-status"),empty=section.querySelector(".empty");
      if(!q||!grid||!status)return;
      const cards=[...grid.querySelectorAll(".tool-card")];let active=section.dataset.defaultCategory||"all";
      const chips=[...section.querySelectorAll("[data-category-filter]")];
      let search=new URLSearchParams(location.search).get("q")||"";
      if(location.hash.startsWith("#/")&&location.hash.includes("?"))search=new URLSearchParams(location.hash.split("?")[1]).get("q")||search;
      if(search)q.value=search;
      function refresh(){
        const words=normalize(q.value).split(/\s+/).filter(Boolean);const idx=new Map(index.map(x=>[x.id,x]));
        const valid=[];
        for(const card of cards){
          const info=idx.get(card.dataset.id);
          const hay=normalize(info?.text||card.textContent);
          const okay=(active==="all"||card.dataset.category===active)&&words.every(w=>hay.includes(w));
          card.hidden=!okay;if(okay)valid.push(card);
        }
        const by=(a,b)=>{if(sort?.value==="verified"){const d=(b.dataset.verified||"").localeCompare(a.dataset.verified||"");if(d)return d}return a.dataset.title.localeCompare(b.dataset.title)};
        [...valid].sort(by).forEach(c=>grid.appendChild(c));cards.filter(c=>c.hidden).forEach(c=>grid.appendChild(c));
        status.textContent=valid.length+" tool"+(valid.length===1?"":"s")+" found";
        if(empty)empty.hidden=valid.length!==0;
        chips.forEach(c=>{const yes=c.dataset.categoryFilter===active;c.classList.toggle("active",yes);c.setAttribute("aria-pressed",String(yes))})
      }
      chips.forEach(c=>c.addEventListener("click",()=>{active=c.dataset.categoryFilter;refresh()}));
      q.addEventListener("input",refresh);sort?.addEventListener("change",refresh);
      section.querySelectorAll("[data-clear]").forEach(b=>b.addEventListener("click",()=>{q.value="";active=section.dataset.defaultCategory||"all";if(sort)sort.value="name";refresh();q.focus()}));
      section.addEventListener("index-ready",refresh);refresh();
    });
  };
  window.attachNavigation=function(){
    const b=document.querySelector(".mobile-button"),n=document.querySelector(".nav-links");
    if(b&&n&&!b.dataset.ready){b.dataset.ready="yes";b.addEventListener("click",()=>{const open=n.classList.toggle("open");b.setAttribute("aria-expanded",String(open))});n.addEventListener("click",e=>{if(e.target.closest("a")){n.classList.remove("open");b.setAttribute("aria-expanded","false")}})}
  };
  window.attachHeroSearch=function(root=document){root.querySelectorAll("[data-hero-search]").forEach(form=>{if(form.dataset.ready)return;form.dataset.ready="yes";form.addEventListener("submit",e=>{e.preventDefault();const q=form.querySelector("input").value.trim();const link=form.dataset.route||"/directory/";if(link.startsWith("#/"))location.hash=link.slice(1)+(q?"?q="+encodeURIComponent(q):"");else location.href=link+(q?"?q="+encodeURIComponent(q):"")})})};
  document.addEventListener("DOMContentLoaded",()=>{window.attachDirectory();window.attachNavigation();window.attachHeroSearch()});
})();
