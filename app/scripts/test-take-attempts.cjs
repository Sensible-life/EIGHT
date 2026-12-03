const assert=require('node:assert/strict');
const {takeAttempts}=require('./load-ts.cjs')('src/analysis/takeAttempts.ts');
const e=(at,type,value,position=1,extra={})=>({at,type,value,position,...extra});
const result=takeAttempts([e(100,'recording','started',1,{start:0,end:4}),e(200,'recording','stopped',2),e(201,'discard',undefined),e(300,'recording','started',5),e(400,'recording','stopped',7),e(401,'saved',undefined)]);
assert.equal(result.length,2); assert.equal(result[0].outcome,'discarded'); assert.equal(result[0].start,0); assert.equal(result[0].end,4);
assert.equal(result[1].outcome,'saved'); assert.equal(result[1].start,5); assert.equal(result[1].end,7);
assert.equal(takeAttempts([e(100,'recording','started',2),e(200,'recording','stopped',2)]).length,0);
// Concurrent takes: B records while A is still saving; A's late save and a transfer error must not land on B.
const t=(at,type,value,position,take,extra={})=>e(at,type,value,position,{take,...extra});
const both=takeAttempts([t(100,'recording','started',10,'a'),t(200,'recording','stopped',20,'a'),t(210,'recording','started',30,'b'),
  t(220,'recording','error',0,'a'),t(230,'saved',undefined,30,'a'),t(300,'recording','stopped',40,'b'),t(310,'discard',undefined,40,'b')]);
assert.deepEqual(Array.from(both,x=>[x.start,x.end,x.outcome]),[[10,20,'saved'],[30,40,'discarded']]);
// A take whose camera failed while recording is an error and is not counted.
assert.deepEqual(Array.from(takeAttempts([t(100,'recording','started',10,'c'),t(150,'recording','error',12,'c')]),x=>x.outcome),['error']);
console.log('PASS: persisted saved/discarded take attempts and loop range, concurrent takes matched by id');
