/* Search/filter the static, pre-rendered catalog. No tracking, network calls, or HTML injection. */
(() => {
  const form=document.getElementById("searchForm"), input=document.getElementById("searchInput");
  if(!form||!input)return;
  const clear=document.getElementById("clearSearch"), reset=document.getElementById("resetFiltersBtn");
  const filters=[...document.querySelectorAll("[data-category].filter")];
  const cards=[...document.querySelectorAll("[data-product]")];
  const results=document.getElementById("resultsCount"), empty=document.getElementById("emptyState");
  let active="*";
  const norm=s=>String(s??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  function render(){
    if(!cards.length)return;
    const tokens=norm(input.value).split(/\s+/).filter(Boolean);
    let count=0;
    for(const card of cards){
      const visible=(active==="*"||card.dataset.category===active)&&tokens.every(token=>norm(card.dataset.search).includes(token));
      card.hidden=!visible;if(visible)count++;
    }
    clear.hidden=!input.value;empty.hidden=count>0;results.textContent=count+" "+(count===1?"product":"products");
    for(const filter of filters){const selected=filter.dataset.category===active;filter.classList.toggle("selected",selected);filter.setAttribute("aria-pressed",String(selected));}
  }
  form.addEventListener("submit",event=>{event.preventDefault();render()});
  input.addEventListener("input",render);
  clear.addEventListener("click",()=>{input.value="";render();input.focus()});
  for(const filter of filters)filter.addEventListener("click",()=>{active=filter.dataset.category;render()});
  reset.addEventListener("click",()=>{active="*";input.value="";render();input.focus()});
  for(const img of document.querySelectorAll(".product-media img")){
    const fallback=()=>{img.closest(".product-media").hidden=true;img.closest(".product-card").classList.add("text-card");};
    img.addEventListener("error",fallback,{once:true});if(img.complete&&img.naturalWidth===0)fallback();
  }
  render();
})();
