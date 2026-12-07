const assert = require('node:assert/strict');
const vm = require('node:vm');
const esbuild = require('esbuild');
const code = esbuild.buildSync({entryPoints:['src/audio/watchPolling.ts'],bundle:true,write:false,format:'cjs',platform:'node'}).outputFiles[0].text;
const flush = async () => { for (let i=0;i<6;i++) await Promise.resolve(); };
function setup() {
  let id=0, interval;
  const timers=new Map(), gates=[];
  const scope={module:{exports:{}},exports:{},setInterval:fn=>{interval=fn;return ++id;},clearInterval:()=>{interval=null;},setTimeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:key=>timers.delete(key)};
  scope.exports=scope.module.exports;vm.runInNewContext(code,scope);
  const polling=scope.module.exports.startWatchPolling(()=>new Promise(resolve=>gates.push(resolve)));
  return {polling,gates,timers, periodic:()=>interval?.(), fire:()=>{const [key,fn]=timers.entries().next().value;timers.delete(key);fn();}};
}
(async()=>{
  const a=setup();
  assert.equal(a.gates.length,1,'initial sync');
  a.polling.wake();a.polling.wake();a.periodic();
  assert.equal(a.gates.length,1,'only one in-flight request even during wake bursts');
  a.gates[0](false);await flush();
  assert.equal(a.timers.size,1,'wake during response is retained');
  a.fire();assert.equal(a.gates.length,2);
  a.gates[1](true);await flush();
  assert.equal(a.timers.size,1,'processed commands publish new state without waiting 500ms');
  a.fire();a.gates[2](false);await flush();
  assert.equal(a.timers.size,0,'empty responses do not create a busy polling loop');
  a.polling.wake();assert.equal(a.gates.length,4,'idle wake starts immediately');
  a.polling.stop();a.gates[3](true);await flush();
  assert.equal(a.timers.size,0,'late reply cannot reschedule an unmounted session');
  a.polling.wake();a.periodic();assert.equal(a.gates.length,4);
  const b=setup();b.gates[0](false);await flush();
  b.periodic();assert.equal(b.gates.length,2,'periodic fallback survives missed notifications');
  b.gates[1](true);await flush();b.polling.stop();assert.equal(b.timers.size,0);
  console.log('PASS watch wake-up latency scheduling, serial requests, follow-up state, fallback and cleanup');
})().catch(error=>{console.error(error);process.exit(1);});
