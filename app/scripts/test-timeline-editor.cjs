// Timeline edits behind the choreography editor: recording placement order, trims, split, reorder, restore.
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const T = load('src/editor/timeline.ts');
const V = load('src/editor/timelineView.ts');
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} != ${b}`);
const clip = (id, start, duration, sourceStart = 0, motifId = id) => ({ id, motifId, start, sourceStart, duration });
const ends = clips => Array.from(clips, c => [c.id, +c.start.toFixed(3), +(c.start + c.duration).toFixed(3), +c.sourceStart.toFixed(3)]);

// Saves can finish out of order: the take recorded last owns overlapping time.
{
  const recorded = { old: 100, mid: 200, new: 300 };
  const at = id => recorded[id];
  let clips = T.placeRecordedTake([], clip('new', 10, 10), 300, at); // the newest take finished saving first
  clips = T.placeRecordedTake(clips, clip('old', 5, 20), 100, at); // an older take saved later
  assert.deepEqual(ends(clips), [['old', 5, 10, 0], ['new', 10, 20, 0], ['old-1', 20, 25, 15]], 'older take only fills free time');
  clips = T.placeRecordedTake(clips, clip('mid', 15, 10), 200, at);
  assert.deepEqual(ends(clips), [['old', 5, 10, 0], ['new', 10, 20, 0], ['mid', 20, 25, 5]], 'middle take replaces the older one, not the newer');
  const imported = T.placeRecordedTake([clip('imported', 0, 30)], clip('new', 10, 5), 300, at);
  assert.deepEqual(ends(imported), [['imported', 0, 10, 0], ['new', 10, 15, 0], ['new-split-0', 15, 30, 15]], 'clips without a recording time count as older');
  assert.equal(T.placeRecordedTake([clip('new', 0, 30)], clip('old', 5, 5), 100, at).length, 1, 'fully covered by a newer take: nothing placed');
}
// Adding from the picker: at the playhead or the next free time, shortened to the gap; nothing else moves.
{
  const track = [clip('a', 0, 10), clip('b', 20, 10)];
  assert.deepEqual(ends([T.insertClip(track, clip('n', 0, 15), 5, 40)]), [['n', 10, 20, 0]], 'inside a: starts after it, fills the gap');
  assert.deepEqual(ends([T.insertClip(track, clip('n', 0, 15), 25, 40)]), [['n', 30, 40, 0]], 'cut at the end of the music');
  assert.deepEqual(ends([T.insertClip(track, clip('n', 0, 3), 12, 40)]), [['n', 12, 15, 0]], 'fits whole');
  assert.equal(T.insertClip(track, clip('n', 0, 3), 39.95, 40), null, 'no room left');
}
// Removing a take puts the fragments it replaced back, only where the timeline is free.
{
  const before = [clip('a', 0, 30)];
  const after = T.replaceTimelineRange(before, clip('take', 10, 5));
  const removed = after.filter(c => c.motifId !== 'take');
  const restored = T.fillFreeSpace(removed, before);
  assert.deepEqual(ends(restored), [['a', 0, 10, 0], ['a-r1', 10, 15, 10], ['take-split-0', 15, 30, 15]]);
  assert.equal(new Set(restored.map(c => c.id)).size, restored.length, 'unique clip ids');
  // Only what the take replaced comes back: a clip deleted elsewhere meanwhile stays deleted.
  const replaced = T.clipsWithin([clip('a', 0, 12, 0), clip('b', 12, 10, 3)], 10, 15);
  assert.deepEqual(ends(replaced), [['a', 10, 12, 10], ['b', 12, 15, 3]]);
  const later = T.placeRecordedTake([clip('a', 0, 12, 0), clip('b', 12, 10, 3)], clip('take', 10, 5), 300, () => undefined)
    .filter(c => c.motifId !== 'a'); // the user deleted clip a in the editor after recording
  const back = T.fillFreeSpace(later.filter(c => c.motifId !== 'take'), replaced, c => c.motifId !== 'a');
  assert.deepEqual(Array.from(back, c => [c.motifId, c.start, c.start + c.duration]), [['b', 12, 15], ['b', 15, 22]], 'b comes back whole; deleted clip a is not resurrected');
  const blocked = T.fillFreeSpace([clip('b', 10, 5)], [clip('a', 0, 30)], c => c.motifId !== 'gone');
  assert.deepEqual(ends(blocked), [['a', 0, 10, 0], ['b', 10, 15, 0], ['a-r1', 15, 30, 15]], 'never covers what is there now');
  assert.equal(T.fillFreeSpace([], [clip('a', 0, 5)], () => false).length, 0, 'deleted sources are skipped');
}
// Left handle: right edge and music alignment stay; stops at the previous clip and the source start.
{
  const clips = [clip('a', 0, 4), clip('b', 10, 5, 3)]; // b's source starts 3 s before its timeline start (anchor 7)
  const t = T.trimClipStart(clips, clips[1], 12);
  assert.deepEqual([t.start, t.sourceStart, t.duration], [12, 5, 3]);
  const back = T.trimClipStart(clips, clips[1], 2);
  assert.deepEqual([back.start, back.sourceStart, back.duration], [7, 0, 8], 'cannot reach before the recorded material');
  const wall = T.trimClipStart([clip('a', 0, 9), clips[1]], clips[1], 2);
  assert.deepEqual([wall.start, wall.sourceStart], [9, 2], 'stops at the previous clip');
  close(T.trimClipStart(clips, clips[1], 99).duration, T.MIN_CLIP, 'never shorter than the minimum');
}
// Right handle: next clip, source end and music end.
{
  const clips = [clip('a', 0, 4, 1), clip('b', 10, 5)];
  assert.equal(T.trimClipEnd(clips, clips[0], 20, 30, 60).duration, 10, 'next clip');
  assert.equal(T.trimClipEnd(clips, clips[0], 20, 6, 60).duration, 5, 'source end');
  assert.equal(T.trimClipEnd(clips, clips[1], 99, 100, 18).duration, 8, 'music end');
  close(T.trimClipEnd(clips, clips[0], -5, 30, 60).duration, T.MIN_CLIP);
}
// Split keeps both halves on the music; too close to an edge is refused.
{
  const split = T.splitClip([clip('a', 2, 10, 1)], 'a', 5, 'a2');
  assert.deepEqual(ends(split), [['a', 2, 5, 1], ['a2', 5, 12, 4]]);
  assert.equal(T.splitClip([clip('a', 2, 10)], 'a', 2.05, 'x'), null);
  assert.equal(T.splitClip([clip('a', 2, 10)], 'missing', 5, 'x'), null);
}
// Reorder: same first start and the same gaps; nothing overlaps; the track span is unchanged.
{
  const clips = [clip('a', 2, 3), clip('b', 7, 4), clip('c', 12, 1)]; // gaps 2 and 1
  const moved = T.reorderClips(clips, 2, 0);
  assert.deepEqual(ends(moved), [['c', 2, 3, 0], ['a', 5, 8, 0], ['b', 9, 13, 0]]);
  assert.deepEqual(ends(T.reorderClips(clips, 0, 0)), ends(clips));
  assert.deepEqual(ends(T.reorderClips(clips, 0, 9)), ends(clips), 'out of range is a no-op');
}
// Source video time: offset (pre-roll) and slow-music rate.
close(T.videoTimeAt(clip('a', 10, 5, 2), { videoOffset: 1.5, videoRate: 0.5 }, 11), 1.5 + (2 + 1) / 0.5);
console.log('PASS: newest-recording placement, restore on removal, trims, split, reorder, source video time');

// View math
{
  const bounds = V.zoomBounds(240, 400);
  close(bounds.min, 400 * 0.8 / 240, 'whole song fits'); assert.equal(bounds.max, V.ZOOM_MAX);
  assert.equal(V.clampZoom(9999, bounds), V.ZOOM_MAX);
  close(V.timeAtX(10, 50, 400, 200), 10, 'playhead is the middle');
  close(V.timeAtX(10, 50, 400, 300), 12);
  close(V.xAtTime(10, 50, 400, 12), 300);
  assert.equal(V.rulerStep(48), 2); assert.equal(V.rulerStep(320), 0.25); assert.equal(V.rulerStep(1), 120);
  assert.equal(V.rulerLabel(65, 5), '01:05'); assert.equal(V.rulerLabel(1.5, 0.5), '00:01.5'); assert.equal(V.clockLabel(237.9), '03:57');
  assert.equal(V.stripTile({ count: 10, interval: 1 }, 3.4), 3); assert.equal(V.stripTile({ count: 10, interval: 1 }, 99), 9); assert.equal(V.stripTile({ count: 0, interval: 1 }, 3), 0);
  assert.equal(V.reorderTarget(-30, 64, 8, 5), 0); assert.equal(V.reorderTarget(72 * 2 + 10, 64, 8, 5), 2); assert.equal(V.reorderTarget(9999, 64, 8, 5), 4);
  const clips = [clip('a', 0, 4), clip('b', 6, 4)];
  assert.equal(V.hitTest(clips, null, 7, 0.3).clip.id, 'b');
  assert.equal(V.hitTest(clips, 'b', 6.2, 0.3).kind, 'handle-start');
  assert.equal(V.hitTest(clips, 'b', 9.9, 0.3).kind, 'handle-end');
  assert.equal(V.hitTest(clips, 'b', 5, 0.3), null, 'gap');
}
console.log('PASS: zoom bounds, playhead mapping, ruler labels, filmstrip tiles, reorder slots, hit testing');
