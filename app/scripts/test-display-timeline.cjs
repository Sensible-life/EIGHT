const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const vm = require('node:vm');
const elements = new Map();
function element() {
  return {children:[],textContent:'',style:{},classes:new Set(),
    setAttribute(){},getComputedTextLength(){return 20;},
    append(...children){this.children.push(...children);},
    classList:{toggle(){}}};
}
const document = {documentElement:{}, createElementNS:element,
  getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);}};
const getComputedStyle = () => ({getPropertyValue(name){
  if(name.startsWith('--label-rows'))return '0 20 40 60 80';
  if(name.startsWith('--label-'))return '0 0 100 100';
  return {'--eight-now':'0.7','--eight-full-at':'0.15','--eight-used':'#ff00ff','--eight-unused':'#0000ff','--eight-middle':'#888888'}[name] ?? '';
}});
function load(file){
  const code=esbuild.buildSync({entryPoints:[file],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text;
  const scope={module:{exports:{}},document,getComputedStyle,console};scope.exports=scope.module.exports;
  vm.runInNewContext(code,scope);return scope.module.exports;
}
const {createLabels}=load('../server/app/static/display/labels.js');
const {paintEight}=load('../server/app/static/display/eight-colors.js');
const {drawLabels}=createLabels({isVisible:()=>true,getWords:()=>({names:{arm_l:'Left arm'},kinds:{reach:'Reach'},toward:{},speed:{},size:{},texture:{},timing:{},targets:{},zone:{},level:{},depth:{},unseen:'Unseen'})});
const live={arm_l:{kind:'reach'}};
const label=()=>elements.get('labels').children[0].children[3].textContent;
drawLabels(live,null,[]);
assert.equal(label(),'Reach');
const timeline={shares:{arm_l:.75,arm_r:.25}};
drawLabels(live,null,[],false,timeline);
assert.equal(label(),'75.0%','timeline labels use the same saved distribution as the colors');
paintEight({timelineUsage:timeline,parts:live,body:{limbs:{arm_l:0,arm_r:0,leg_l:1,leg_r:0}}});
assert.equal(elements.get('c-arm_l').style.stopColor,'rgb(255,0,255)');
assert.equal(elements.get('c-leg_l').style.stopColor,'var(--eight-middle)','unseen is not unused');
drawLabels(live,null,[],false,null);
assert.equal(label(),'—','removing the final clip cannot show live movement as timeline evidence');
paintEight({timelineUsage:null,parts:live,body:{upper:1,lower:0}});
assert.equal(elements.get('c-arm_l').style.stopColor,'var(--eight-middle)');
console.log('PASS: display labels and colors share timeline authority, including empty timeline and unknown limbs');
