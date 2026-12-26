const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),test=require('node:test');
test('search, category chips and checklist progress',()=>{
 const listeners=new Map(), el=(opts={})=>Object.assign({hidden:false,dataset:{},value:'',textContent:'',checked:false,addEventListener(n,f){listeners.set(this.id+':'+n,f)},setAttribute(k,v){this[k]=v},focus(){},scrollIntoView(){}},opts);
 const input=el({id:'input'}),clear=el({id:'clear'}),count=el({id:'count'}),form=el({id:'form'}),progress=el({id:'progress'}),ptext=el({id:'ptext'}),bundle=el({id:'bundle'}),anchor=el({id:'anchor'});
 const items=[el({dataset:{category:'Launch & Ops',searchItem:'Notion workspace'}}),el({dataset:{category:'Sales & Finance',searchItem:'Cash flow'}})];
 const chips=[el({id:'all',dataset:{filter:'all'}}),el({id:'finance',dataset:{filter:'Sales & Finance'}})];
 const boxes=[el({id:'check1'}),el({id:'check2'})],empty=el();
 const section={querySelector:s=>s==='.empty'?empty:items.find(i=>!i.hidden)};
 const lookup={'#siteSearch':input,'#clearSearch':clear,'#searchCount':count,'#searchForm':form,'#vault':bundle,'#tutorials':anchor,'#progress':progress,'#progressText':ptext};
 const doc={querySelector:s=>lookup[s],querySelectorAll:s=>({'[data-search-item]':items,'[data-filter]':chips,'[data-results-section]':[section],'.roadmap-list input':boxes}[s]||[]),getElementById:()=>null};
 vm.runInNewContext(fs.readFileSync('assets/app.js','utf8'),{document:doc,location:{hash:''},window:{addEventListener(){}}});
 assert.equal(count.textContent,'2 resources');
 input.value='notion';listeners.get('input:input')();assert.equal(items[1].hidden,true);assert.equal(count.textContent,'1 resource');assert.equal(bundle.hidden,true);
 input.value='no matches';listeners.get('input:input')();assert.equal(empty.hidden,false);
 listeners.get('clear:click')();assert.equal(count.textContent,'2 resources');assert.equal(bundle.hidden,false);
 listeners.get('finance:click')();assert.equal(items[0].hidden,true);assert.equal(chips[1]['aria-pressed'],'true');
 boxes[0].checked=true;listeners.get('check1:change')();assert.equal(progress.value,1);assert.equal(ptext.textContent,'1 of 2 steps complete');
});
test('n8n validates approved rows; never writes',()=>{
 const workflow=JSON.parse(fs.readFileSync('n8n/bizlaunch-hub-workflow.json')),code=workflow.nodes.find(n=>n.name==='Validate Catalog Preview').parameters.jsCode;
 const row={name:'Example provider',category:'Launch & Ops',desc:'Original example provider description',url:'https://example.com/',approved:'yes',affiliate:'yes'};
 const run=rows=>new Function('$input',code)({all:()=>rows.map(json=>({json}))})[0].json;
 let out=run([row]);assert.equal(out.report.canStage,true);assert.equal(out.report.canWrite,false);assert.equal(out.catalog[0].affiliate,true);
 out=run([row,{...row,url:'javascript:alert(1)'}]);assert.equal(out.report.canStage,false);assert.equal(out.report.blocked.length,1);
 out=run([{...row,approved:'no'}]);assert.equal(out.catalog.length,0);assert.equal(out.report.canStage,false);
});
