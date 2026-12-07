const assert = require('node:assert/strict');
const { RepetitionTracker, repetitionRelation, summarizeRepetition } = require('../load-ts.cjs')('src/tracking/repetition.ts');
assert.equal(repetitionRelation(.499, 1), 'different');
assert.equal(repetitionRelation(.5, 1), 'same_candidate');
assert.equal(repetitionRelation(.846, .848), 'same_candidate');
assert.equal(repetitionRelation(.858, .954), 'same_candidate');
assert.equal(repetitionRelation(.8, 1.5), 'variation_candidate');
assert.equal(new RepetitionTracker().snapshot().threshold, .5);
{
 const interval=(start,end)=>({start,end,musicStart:start,musicEnd:end});
 const m=(part,similarity,previous=interval(0,4),mirrored=false)=>({part,similarity,mirrored,previous,current:interval(4,8),relation:'different',amplitudeRatio:1,durationRatio:1,postureDistance:0});
 assert.equal(summarizeRepetition([]),null);
 const s=summarizeRepetition([m('arm_l',.846,interval(0,4),true),m('arm_r',.858,interval(0,4),true)]);
 assert.equal(s.arms.meanSimilarity,.852); assert.equal(s.arms.similar,true); assert.deepEqual(Array.from(s.arms.mirroredParts),['arm_l','arm_r']); assert.equal(s.legs,null);
 assert.equal(summarizeRepetition([m('arm_l',.4),m('arm_r',.6)]).arms.similar,false);
 assert.equal(summarizeRepetition([m('arm_l',.49),m('arm_r',.49)]).arms.similar,false);
 const split=summarizeRepetition([m('arm_l',.9),m('arm_r',.8),m('leg_l',.1,interval(2,4))]);
 assert.equal(split.arms.parts.length,2); assert.equal(split.legs.similar,false);
}
const {standingImage, frame} = require('./helpers.cjs');
const windows = Array.from({length:20},(_,i)=>({start:i*2,end:(i+1)*2}));
const clock = t => ({ musicT:t, playing:true, rate:1, beatWindows:windows });
function run(shape, {scale=1, hidden=false, frames=181}={}) {
 const tracker=new RepetitionTracker();
 for(let i=0;i<=frames;i++) {
  const t=i/30, img=standingImage();
  const [x,y]=shape(t);
  img[13][0]+=x*.5; img[15][0]+=x; img[13][1]+=y*.5; img[15][1]+=y;
  if(scale!==1) for(const p of img) {p[0]=.5+(p[0]-.5)*scale;p[1]=.5+(p[1]-.5)*scale;}
  const vis=Array(33).fill(1); if(hidden && t>2) vis[15]=0;
  tracker.step(t,frame(t*1000,img,vis),1,true,clock(t));
 }
 return tracker.snapshot();
}
const same=run(t=>[.09*Math.sin(Math.PI*t),.07*(1-Math.cos(Math.PI*t))]);
const match=same.matches.find(x=>x.part==='arm_l');
assert.ok(match && match.similarity>=.9 && match.relation==='same_candidate',JSON.stringify(same));
const bigger=run(t=>{const a=t<=2?.05:.10; return [a*Math.sin(Math.PI*t),a*(1-Math.cos(Math.PI*t))]},{frames:120});
assert.ok(bigger.matches.some(x=>x.part==='arm_l' && x.relation==='variation_candidate'),JSON.stringify(bigger));
const changed=run(t=>t<=2?[.08*Math.sin(Math.PI*t),0]:[0,.08*Math.sin(Math.PI*t)],{frames:120});
assert.ok(changed.matches.some(x=>x.part==='arm_l' && x.similarity<.9),JSON.stringify(changed));
assert.ok(!run(t=>[.09*Math.sin(Math.PI*t),0],{hidden:true}).matches.some(x=>x.part==='arm_l'));
assert.ok(!run(()=>[0,0]).matches.length,'stillness is not a repeated movement');
{
 const tracker=new RepetitionTracker();
 for(let i=0;i<=120;i++) { const t=i/30; tracker.step(t,frame(t*1000),1,true,clock(t)); }
 const debug=tracker.debugSnapshot();
 assert.ok(debug.windows.some(w=>w.part==='arm_l' && w.reason==='movement_too_small' && w.amplitude===0));
 assert.equal(debug.steps,121);
 tracker.step(5,null,1,false,{...clock(5),playing:false});
 assert.equal(tracker.debugSnapshot().gaps.invalid_clock_or_tracking,1);
 tracker.reset(); assert.equal(tracker.debugSnapshot().steps,0);
}
{
 const compare=({hipsHidden=false, shouldersHidden=false, wristGap=0, poseGap=0, sideways=false}={})=>{
  const tracker=new RepetitionTracker();
  for(let i=0;i<=120;i++) {
   const t=i/30, img=standingImage(), vis=Array(33).fill(1), wave=Math.sin(Math.PI*t);
   img[13][0]+=.045*wave; img[15][0]+=.09*wave;
   img[25][0]+=.045*wave; img[27][0]+=.09*wave;
   if(hipsHidden) vis[23]=vis[24]=0;
   if(shouldersHidden) vis[11]=vis[12]=0;
   if(sideways) {img[11][0]=.501;img[12][0]=.499;}
   if(i>=75 && i<75+wristGap) vis[15]=0;
   const hidden=i>=75 && i<75+poseGap;
   tracker.step(t,hidden?null:frame(t*1000,img,vis),1,!hidden,clock(t));
  }
  return tracker.snapshot();
 };
 const arms=compare({hipsHidden:true});
 assert.ok(arms.matches.some(m=>m.part==='arm_l'), 'arms do not require hips');
 assert.ok(!arms.matches.some(m=>m.part.startsWith('leg_')));
 const legs=compare({shouldersHidden:true});
 assert.ok(legs.matches.some(m=>m.part==='leg_l'), 'legs do not require shoulders');
 assert.ok(!legs.matches.some(m=>m.part.startsWith('arm_')));
 assert.ok(compare({wristGap:3}).matches.some(m=>m.part==='arm_l'), 'short wrist occlusion is interpolated');
 assert.ok(compare({poseGap:3}).matches.some(m=>m.part==='arm_l'), 'short whole-pose occlusion is interpolated');
 assert.ok(!compare({wristGap:20}).matches.some(m=>m.part==='arm_l'), 'long occlusion is rejected');
 assert.ok(!compare({sideways:true}).matches.some(m=>m.part==='arm_l'), 'narrow profile shoulder width is rejected');
}
{
 const tracker=new RepetitionTracker();
 for(let i=0;i<90;i++) { const t=i/30, vis=Array(33).fill(1); if(i>20 && i<50) vis[15]=0; tracker.step(t,frame(t*1000,standingImage(),vis),1,true,clock(t)); }
 assert.ok(tracker.debugSnapshot().windows.some(w=>w.part==='arm_l' && w.reason==='insufficient_visible_fraction'));
}
assert.ok(run(t=>[.09*Math.sin(Math.PI*t),.07*(1-Math.cos(Math.PI*t))],{scale:1.4}).matches.some(x=>x.part==='arm_l'&&x.similarity>=.9));
console.log('PASS: normalized motion repetition, changes and occlusion');
{
 const tracker=new RepetitionTracker();
 for(let i=0;i<=120;i++) {
  const t=i/30, img=standingImage(), wave=.1*Math.sin(Math.PI*t);
  if(t<=2) { img[13][0]+=.5*wave; img[15][0]+=wave; }
  else { img[14][0]-=.5*wave; img[16][0]-=wave; }
  tracker.step(t,frame(t*1000,img),1,true,clock(t));
 }
 const mirror=tracker.snapshot().matches.find(m=>m.part==='arm_r');
 assert.ok(mirror?.mirrored && mirror.similarity>=.9,JSON.stringify(mirror));
}
{
 const { fourCountWindows, nearbyFourCounts } = require('../load-ts.cjs')('src/tracking/fourCount.ts');
 const beat = Array.from({length:17},(_,i)=>({t:.3+i*60/90, count:i%8+1}));
 const ranges=fourCountWindows(beat);
 assert.equal(ranges.length,4);
 assert.ok(Math.abs(ranges[0].end-ranges[0].start-4*60/90)<1e-6);
 assert.equal(nearbyFourCounts(ranges,3)[1].start,ranges[1].start);
 assert.equal(fourCountWindows(beat.filter((_,i)=>i!==2)).length,3);
}
{
 const tracker=new RepetitionTracker(), length=4*60/90, beatWindows=Array.from({length:10},(_,i)=>({start:i*length,end:(i+1)*length}));
 for(let i=0;i<=Math.ceil(length*2/.75*30)+1;i++) {
  const t=i/30, music=t*.75, phase=music/length*2*Math.PI, img=standingImage();
  img[13][0]+=.045*Math.sin(phase); img[15][0]+=.09*Math.sin(phase);
  img[13][1]+=.035*(1-Math.cos(phase)); img[15][1]+=.07*(1-Math.cos(phase));
  tracker.step(t,frame(t*1000,img),1,true,{musicT:music,playing:true,rate:.75,beatWindows});
 }
 const out=tracker.snapshot();
 const match=out.matches.find(x=>x.part==='arm_l');
 assert.ok(match && match.similarity>=.9,JSON.stringify(out));
 assert.ok(Math.abs(match.current.musicEnd-match.current.musicStart-length)<.002);
 assert.equal(out.windowCounts,4);
 tracker.step(100,frame(100000),1,true,{musicT:null,playing:false,beatWindows:[]});
 assert.equal(tracker.snapshot().status,'waiting_for_beat');
 assert.equal(tracker.snapshot().matches.length,0);
}
{
 const tracker=new RepetitionTracker(), windows=[{start:0,end:2},{start:2,end:4},{start:4,end:6}];
 for(let i=0;i<45;i++) {
  const t=i/30, img=standingImage();img[15][0]+=.1*Math.sin(Math.PI*t);
  tracker.step(t,frame(t*1000,img),1,true,{musicT:t,playing:true,rate:1,beatWindows:windows});
 }
 // Seeking midway to another count discards the partial window.
 for(let i=45;i<145;i++) {
  const t=i/30, m=3+(t-1.5), img=standingImage();img[15][0]+=.1*Math.sin(Math.PI*m);
  tracker.step(t,frame(t*1000,img),1,true,{musicT:m,playing:true,rate:1,beatWindows:windows});
 }
 assert.equal(tracker.snapshot().matches.length,0,'partial seek cannot be a complete reference');
}
{
 // Changing playback speed changes real elapsed time, not the original song's four-count boundaries.
 const tracker=new RepetitionTracker(), beatWindows=Array.from({length:8},(_,i)=>({start:i*2,end:(i+1)*2}));
 for(let i=0;i<=180;i++) {
  const t=i/30, music=t<=2?t:2+(t-2)*.75, rate=t<=2?1:.75, phase=music*Math.PI;
  const img=standingImage(); img[13][0]+=.045*Math.sin(phase); img[15][0]+=.09*Math.sin(phase);
  img[13][1]+=.035*(1-Math.cos(phase)); img[15][1]+=.07*(1-Math.cos(phase));
  tracker.step(t,frame(t*1000,img),1,true,{musicT:music,playing:true,rate,beatWindows});
 }
 const match=tracker.snapshot().matches.find(x=>x.part==='arm_l');
 assert.ok(match && match.similarity>=.9 && match.relation==='same_candidate',JSON.stringify(match));
}
