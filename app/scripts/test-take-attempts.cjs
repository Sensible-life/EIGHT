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
const reviewEvents=[t(100,'recording','started',10,'r'),t(200,'recording','stopped',20,'r'),t(250,'saved',undefined,20,'r')];
assert.equal(takeAttempts(reviewEvents)[0].reviewedAt,undefined,'automatic save is not a user choice');
reviewEvents.push(t(300,'saved','review_confirmed',20,'r'));
assert.equal(takeAttempts(reviewEvents)[0].reviewedAt,300);
reviewEvents.push(t(350,'saved','review_confirmed',20,'r'));
assert.equal(takeAttempts(reviewEvents)[0].reviewedAt,300,'duplicate commands cannot manufacture another review');
assert.equal(both[1].reviewedAt,310,'discard is an explicit choice');
assert.equal(both[0].reviewedAt,undefined,'saving an older take does not release current review');
console.log('PASS: explicit watch Save/Discard distinguished from automatic file persistence');
const prepared=takeAttempts([t(100,'recording','started',8,'p',{start:0,end:16}),t(150,'seek',undefined,90,'p'),
 t(200,'recording','music_started',42,'p',{start:42,end:48}),t(300,'recording','stopped',42,'p'),t(350,'saved','review_confirmed',42,'p')]);
assert.equal(prepared[0].start,42);assert.equal(prepared[0].end,48,'loop range chosen after webcam start');
assert.equal(prepared[0].startedAt,100,'record identity remains tied to camera start');
console.log('PASS: preparation seeks do not become the take music range');
