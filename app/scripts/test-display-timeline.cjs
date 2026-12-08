const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const vm = require('node:vm');
const elements = new Map();
function element() {
  return {children:[],textContent:'',style:{},attrs:{},
    setAttribute(k,v){this.attrs[k]=String(v);},getComputedTextLength(){return 20;},
    append(...children){this.children.push(...children);},
    classList:{toggle(){}}};
}
const document = {documentElement:{}, createElementNS:element,
  getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);}};
const getComputedStyle = () => ({getPropertyValue(name){
  if(name==='--label-name-offset')return '-7 21';
  if(name==='--label-pct-offset')return '17 -7';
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
let words={names:{arm_l:'Left Arm',arm_r:'Right Arm',leg_l:'Left Leg',leg_r:'Right Leg'}};
let visible=true;
const {drawLabels,showShares}=createLabels({isVisible:()=>visible,getWords:()=>words});
const groups=elements.get('labels').children;
assert.equal(groups.length,4,'four labels, one per limb (no torso label: it is not in the design)');
const [line,dot,name]=groups[0].children;
drawLabels(true);
assert.deepEqual(groups.map((g)=>g.children[2].textContent),['Left Arm','Right Arm','Left Leg','Right Leg'],'each label is its limb name only');
assert.equal(name.attrs.y,'93','an arm name sits 7 px above its line');
assert.equal(groups[2].children[2].attrs.y,'121','a leg name sits 21 px below its line');
assert.equal(line.attrs.points,'128,100 100,100 0,0','the line runs from the dot to the bend, then on under the name, as long as the name');
assert.equal(dot.attrs.cx,'0');
words={names:{arm_l:'왼팔',arm_r:'오른팔',leg_l:'왼다리',leg_r:'오른다리'}};
drawLabels();
assert.equal(name.textContent,'왼팔','a new language changes the names');
// each label's share (the same value that paints the 8), across the line from its name
const pctOf=(i)=>groups[i].children[3];
assert.equal(pctOf(0).attrs.y,'117','an arm % sits under its line, across from the name');
assert.equal(pctOf(2).attrs.y,'93','a leg % sits over its line, across from the name');
assert.equal(pctOf(0).attrs['text-anchor'],name.attrs['text-anchor'],'the % lines up with its name');
assert.equal(pctOf(0).attrs.x,name.attrs.x);
showShares({arm_l:.34,arm_r:.18,leg_l:.21,leg_r:.27});
assert.deepEqual(groups.map((_,i)=>pctOf(i).textContent),['34%','18%','21%','27%'],'the share, whole percent');
showShares({arm_l:.5,arm_r:.5});
assert.deepEqual(groups.map((_,i)=>pctOf(i).textContent),['50%','50%','',''],'a limb with no value shows nothing');
showShares(null);
assert.deepEqual(groups.map((_,i)=>pctOf(i).textContent),['','','',''],'nobody tracked: no numbers');
visible=false;showShares({arm_l:.4,arm_r:.3,leg_l:.2,leg_r:.1});visible=true;drawLabels(true);
assert.equal(pctOf(0).textContent,'40%','turning the labels on shows the latest numbers');
const timeline={shares:{arm_l:.75,arm_r:.25}},live={arm_l:{kind:'reach'}};
paintEight({timelineUsage:timeline,parts:live,body:{limbs:{arm_l:0,arm_r:0,leg_l:1,leg_r:0}}});
assert.equal(elements.get('c-arm_l').style.stopColor,'rgb(255,0,255)','the timeline paints the 8, not the live dancer');
assert.equal(elements.get('c-leg_l').style.stopColor,'var(--eight-middle)','unseen is not unused');
paintEight({timelineUsage:null,parts:live,body:{upper:1,lower:0}});
assert.equal(elements.get('c-arm_l').style.stopColor,'var(--eight-middle)','removing the final clip cannot show live movement as timeline evidence');
console.log('PASS: display labels are the limb names as designed, each with its share across the line; the 8 colors keep timeline authority, including empty timeline and unknown limbs');
