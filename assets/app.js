(() => {
  'use strict';
  const input=document.querySelector('#siteSearch'),clear=document.querySelector('#clearSearch'),count=document.querySelector('#searchCount');
  const items=[...document.querySelectorAll('[data-search-item]')],chips=[...document.querySelectorAll('[data-filter]')];
  let category='all';
  const norm=x=>String(x||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  function update(){
    if(!input)return;
    const tokens=norm(input.value).split(/\s+/).filter(Boolean);
    let visible=0;
    for(const item of items){
      const allowed=category==='all'||item.dataset.category===category;
      item.hidden=!(allowed&&tokens.every(t=>norm(item.dataset.searchItem).includes(t)));
      if(!item.hidden)visible++;
    }
    for(const section of document.querySelectorAll('[data-results-section]')){
      section.querySelector('.empty').hidden=!!section.querySelector('[data-search-item]:not([hidden])');
    }
    const bundle=document.querySelector('#vault');if(bundle)bundle.hidden=!!tokens.length||category!=='all';
    count.textContent=visible+' '+(visible===1?'resource':'resources');
    clear.hidden=!input.value;
    for(const chip of chips)chip.setAttribute('aria-pressed',String(chip.dataset.filter===category));
  }
  if(input){
    input.addEventListener('input',update);
    document.querySelector('#searchForm').addEventListener('submit',e=>{e.preventDefault();update();document.querySelector('#tutorials').scrollIntoView({block:'start'});});
    clear.addEventListener('click',()=>{input.value='';update();input.focus();});
    chips.forEach(chip=>chip.addEventListener('click',()=>{category=chip.dataset.filter;update();}));
    update();
  }
  const boxes=[...document.querySelectorAll('.roadmap-list input')], progress=document.querySelector('#progress');
  function checkProgress(){
    if(!progress)return;
    const n=boxes.filter(b=>b.checked).length;
    progress.value=n;progress.max=boxes.length;
    document.querySelector('#progressText').textContent=n+' of '+boxes.length+' steps complete';

  }
  boxes.forEach(b=>b.addEventListener('change',checkProgress));checkProgress();
  function openHash(){const id=location.hash.slice(1);if(!id)return;const el=document.getElementById(id);if(el&&el.tagName==='DETAILS')el.open=true;}
  window.addEventListener('hashchange',openHash);openHash();
})();
