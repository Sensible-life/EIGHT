const assert = require('node:assert/strict');
const path = require('node:path');
const {buildSync} = require('esbuild');
const root = path.join(__dirname, '../../server/app/static/display');
const nodes = new Map();
const node = id => {
  if (!nodes.has(id)) nodes.set(id, {textContent:'',value:'off',disabled:false,hidden:false,
    options:['off','baseline','intervention'].map(value=>({value,textContent:value})),
    classList:{toggle(){},contains(){return true},add(){}}});
  return nodes.get(id);
};
global.document = {getElementById:node};
global.getComputedStyle = () => ({getPropertyValue:()=>''});
global.addEventListener = () => {};
const load = name => {
  const output = buildSync({entryPoints:[path.join(root,name)],bundle:true,format:'cjs',write:false}).outputFiles[0].text;
  const module = {exports:{}}; new Function('module','exports',output)(module,module.exports); return module.exports;
};
const {createStudyPanel} = load('study.js');
const sent = []; let renders = 0;
const panel = createStudyPanel({send:p=>sent.push(p),onChange:()=>renders++});
assert.equal(node('study-apply').disabled,true);
panel.connected(true);
assert.deepEqual(sent.pop(),{type:'study_status'});
panel.receive({type:'study_state',value:{phase:'intervention',count:1,required:1,range:{start:65,end:73},events:[{event:'phase_started'}]}});
assert.equal(panel.active,true);
assert.match(node('study-status').textContent,/01:05.00–01:13.00/);
assert.equal(renders,1);
assert.match(node('study-status').textContent,/1\/1/,'UT shows the actual one-take threshold');
node('study-phase').value='baseline';node('study-apply').onclick();
assert.deepEqual(sent.pop(),{type:'study_phase',phase:'baseline'});
node('study-new').onclick();assert.equal(sent.pop().newRun,true);
const {createIntervention} = load('intervention.js');
let shown;
const controller=createIntervention({send(){},showGuide:a=>shown=a,getAutomatic:()=>null,
  getWords:()=>({anotherIdea:'Another',intervention:'Show',why:'Why',hideReason:'Hide'}),allowTrigger:()=>!panel.active});
controller.setConnected(true);
assert.equal(node('intervention-trigger').disabled,true,'manual button cannot bypass study timing');
controller.receive({type:'manual_intervention',agent:{state:'offered',proposal:{id:'a',title:'Try a pathway',reason:'Timing and evidence'}}});
assert.equal(shown.proposal.id,'a');
panel.receive({type:'study_state',value:{phase:'off',events:[]}});controller.render();
assert.equal(node('intervention-trigger').disabled,false);
// Resolve every relative import of the real entry point, not just the tested modules.
buildSync({entryPoints:[path.join(root,'main.js')],bundle:true,write:false,platform:'browser',external:['/static/tracking.js']});
console.log('PASS: facilitator controls, minute/second range, phase replay, button gating and display import graph');
// The decision panel uses the exact server audit and treats evidence text as text.
const element=tag=>({tag,children:[],textContent:'',append(...items){this.children.push(...items);},replaceChildren(){this.children=[];}});
global.document.createElement=element;
const {renderDecision}=load('decision-panel.js');
const decisionRoot=element('div');
renderDecision(decisionRoot,null);
assert.match(decisionRoot.children[0].textContent,/No content decision/);
const audit={version:'evidence_rank_v1',status:'selected',projectId:'p',selectedKey:'body:arm_l',triggerReasons:['time_since_last_take'],missing:['<script>not executable</script>'],candidates:[{key:'body:arm_l',score:.62,related:false,selection:'selected',factors:{reliability:.8,exploration:.5,history:.4,music:.5,preference:-.024,recentPenalty:0}}]};
renderDecision(decisionRoot,audit);
const all=n=>[n,...n.children.flatMap(all)];
assert.ok(all(decisionRoot).some(n=>n.tag==='td' && n.textContent==='0.62'));
assert.ok(all(decisionRoot).some(n=>n.tag==='p' && n.textContent.includes('<script>not executable</script>')));
assert.equal(JSON.parse(all(decisionRoot).find(n=>n.tag==='pre').textContent).selectedKey,'body:arm_l');
console.log('PASS: exact decision audit, scoring columns, missing evidence and safe text rendering');
