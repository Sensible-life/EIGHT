const assert=require('node:assert/strict');
const {motionWindowSimilarity}=require('./load-ts.cjs')('src/tracking/repetition.ts');
// Two linked bones, with distinct shoulder and elbow motion (not arbitrary endpoint translations).
function window({reverse=false,rotation=0,phase=0,scale=1,part='arm_l',mirror=false,still=false,changeCount=false}={}) {
  const raw=Array.from({length:24},(_,i)=>{
    let u=(reverse?23-i:i)/23;
    let a=.8*Math.sin(2*Math.PI*(u+phase))+rotation;
    let b=a+.9+.5*Math.sin(4*Math.PI*(u+phase));
    if(still) {a=rotation;b=a+.9;}
    if(changeCount && i>=12 && i<18) {a+=2;b+=2;}
    const p=[Math.cos(a),Math.sin(a),Math.cos(a)+.8*Math.cos(b),Math.sin(a)+.8*Math.sin(b)];
    return p.map((x,k)=>x*scale*(mirror&&k%2===0?-1:1));
  });
  const initial=raw[0], amplitude=Math.max(.12,...raw.map(p=>Math.sqrt(p.reduce((s,x,k)=>s+(x-initial[k])**2,0)/4)));
  return {part,start:0,end:2,musicStart:4,musicEnd:6,amplitude,initial,points:raw.map(p=>p.map((x,k)=>(x-initial[k])/amplitude))};
}
const a=window(),score=(b)=>motionWindowSimilarity(a,b).score;
assert.ok(score(window())>.999);
assert.ok(score(window({scale:1.7}))>.999,'camera/body scale does not change motion');
assert.ok(score(window({part:'arm_r',mirror:true}))>.999,'opposite side only matches after explicit reflection');
assert.ok(score(window({rotation:Math.PI/2}))<.5,'same path in a markedly different pose must not match');
assert.ok(score(window({reverse:true}))<.5,'reverse sequence must not match');
assert.ok(score(window({phase:.25}))<.5,'different actions at the same count must not warp into a match');
assert.ok(score(window({changeCount:true}))<.5,'one wrong count is not hidden by the average');
assert.equal(motionWindowSimilarity(a,window({part:'leg_l'})),null);
assert.equal(motionWindowSimilarity(a,window({still:true})),null);
const bad=window();bad.points[2][0]=NaN;assert.equal(motionWindowSimilarity(a,bad),null);
const noisy=window();noisy.points=noisy.points.map((p,i)=>p.map((v,k)=>v+.003*Math.sin(i*9+k)));assert.ok(score(noisy)>.9);
const cmp=motionWindowSimilarity(a,window());assert.equal(cmp.counts.length,4);
for(const c of cmp.counts) {assert.ok(c.sample>=(c.count-1)*6 && c.sample<c.count*6);assert.ok(Math.abs(c.currentMusic-(4+2*c.sample/23))<.001);}
console.log('PASS: same action, body scale, mirror, reversed order, phase mismatch, wrong pose/count, stillness, noise and exact evidence samples');
// Real non-uniform beat grid, and sample timestamps that remain usable for frame evidence.
{
 const {RepetitionTracker}=require('./load-ts.cjs')('src/tracking/repetition.ts');
 const {standingImage,frame}=require('./tracking/helpers.cjs');
 const tracker=new RepetitionTracker(),beatWindows=[{start:0,end:2,beats:[0,.3,.9,1.2,2]},{start:2,end:4}];
 for(let i=0;i<=200;i++) {
  const t=i/100,img=standingImage();img[13][0]+=.04*Math.sin(t*3);img[15][0]+=.08*Math.sin(t*3);
  tracker.step(100+t,frame((100+t)*1000,img),1,true,{musicT:t,playing:true,rate:1,beatWindows});
 }
 const w=tracker.recordedWindows().find(w=>w.part==='arm_l');assert.ok(w);
 assert.ok(Math.abs(w.sampleMusic[6]-(.3+.6*(24/23-1)))<.001);
 assert.ok(Math.abs(w.sampleCamera[6]-(100+w.sampleMusic[6]))<.001);
 const packet={type:'record_event',state:'stopped',take:'a'.repeat(32),motionWindows:Array.from({length:160},()=>{
  const {sampleCamera,...rest}=w;return {...rest,videoTimes:sampleCamera.map(t=>Math.round((t-99)*1000)/1000)};
 })};
 assert.ok(JSON.stringify(packet).length<256000,'largest completed take fits relay budget');
}
console.log('PASS: non-uniform beat phase sampling, camera timestamps and full-take packet budget');

// Mild phase differences are tolerated by the count aggregate; never permute counts.
assert.ok(score(window({phase:.015}))>.5, 'small timing jitter should remain a candidate');
const spike=window(); spike.points[10][0]+=.8;
assert.ok(score(spike)>.5, 'one landmark outlier must not zero the whole sequence');
const {compareRecordedWindows}=require('./load-ts.cjs')('src/tracking/compareWindows.ts');
const reference=window(), current={...window(),musicStart:8,musicEnd:12,start:8,end:12};
const pair=compareRecordedWindows([current],[reference]);
assert.equal(pair.length,1);assert.ok(pair[0].similarity>.999);
assert.equal(pair[0].current.musicStart,8);assert.equal(pair[0].previous.musicStart,4);
assert.equal(compareRecordedWindows([current],[]).length,0);
assert.equal(compareRecordedWindows([current],[window({part:'leg_l'})]).length,0);
console.log('PASS: small timing jitter, isolated outlier and independent two-take comparison');
