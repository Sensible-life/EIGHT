const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const {useSessionRecording}=(()=>{
 const code=buildSync({entryPoints:['src/features/session/useSessionRecording.ts'],bundle:true,format:'cjs',platform:'node',write:false,external:['react']}).outputFiles[0].text;
 const module={exports:{}};
 const hooks={useRef:value=>({current:value}),useState:initial=>[initial,()=>{}],useCallback:fn=>fn,useEffect:fn=>{fn();}};
 new Function('require','module','exports',code)(name=>{assert.equal(name,'react');return hooks;},module,module.exports);
 return module.exports;
})();
(async()=>{
 const originalNow=Date.now;let clock=10000;Date.now=()=>clock;
 try {
  const saved=[],released=[],discarded=[];
  const player={current:{playing:false,position:8,playbackRate:1}};
  const hook=useSessionRecording({player,tracking:{beginTake(){},endTakeCapture(){},finishTake(){}},duration:180,mix:{piano:{volume:1}},playbackRate:1,loopRange:null,
   onSaveVideo:async take=>{saved.push(take);return {motifId:'motif',replaced:[]};},onRemoveVideo(){},audioTimeline:()=>({startedAt:10000,endedAt:30000,events:[],samples:[],layerSeconds:{},sound:{activeSeconds:{},observedSeconds:{}}}),
   onSaved(){},onDiscarded:id=>discarded.push(id),release:id=>released.push(id)});
  hook.handleVideoEvent({state:'started',take:'a',value:''});
  player.current.position=90;hook.updateRecordingPosition(90);
  player.current.position=42;player.current.playbackRate=.75;player.current.playing=true;clock=17000;
  assert.equal(hook.markPlaybackStarted(42),'a');
  clock=18000;assert.equal(hook.markPlaybackStarted(42.75),undefined,'anchor only once per take');
  player.current.position=48;hook.updateRecordingPosition(48);clock=25000;
  hook.handleVideoEvent({state:'stopped',take:'a',value:''});
  hook.handleVideoEvent({state:'saved',take:'a',value:'http://local/a.mp4'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(saved.length,1);assert.equal(saved[0].start,42,'timeline uses actual music start, no +2 seconds');
  assert.equal(saved[0].end,48);assert.equal(saved[0].videoOffset,7,'pre-music preparation excluded');
  assert.equal(saved[0].videoRate,.75,'speed selected after webcam start');
  assert.equal(saved[0].videoOffset+(saved[0].end-saved[0].start)/saved[0].videoRate,15,'7s prep + 8s dancing');
  player.current.playing=false;
  hook.handleVideoEvent({state:'started',take:'b',value:''});
  player.current.position=120;hook.updateRecordingPosition(120);
  hook.handleVideoEvent({state:'stopped',take:'b',value:''});
  hook.handleVideoEvent({state:'saved',take:'b',value:'http://local/b.mp4'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(saved.length,1,'seeking without playback cannot create an aligned take');
  assert.ok(discarded.includes('b'));assert.ok(released.includes('b'));
  console.log('PASS: webcam-first preparation, seek before Play, song anchor, pre-roll trim, selected speed and empty-take rejection');
 } finally {Date.now=originalNow;}
})().catch(e=>{console.error(e);process.exitCode=1;});
