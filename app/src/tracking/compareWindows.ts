import { motionWindowSimilarity } from './motionSimilarity';
import { repetitionRelation, type MotionWindow, type RepeatMatch } from './repetition';

/** Inspector uses independently extracted takes, never a stream crossing from A into B. */
export function compareRecordedWindows(current: MotionWindow[], previous: MotionWindow[]): RepeatMatch[] {
  return current.flatMap(w => {
    const candidates = previous.map(old => ({ old, match: motionWindowSimilarity(w, old) }))
      .filter(x => x.match !== null).sort((a,b) => b.match!.score-a.match!.score);
    const best = candidates[0];
    if (!best?.match) return [];
    const { old, match }=best;
    const amplitudeRatio=w.amplitude/old.amplitude;
    return [{part:w.part, similarity:match.score, mirrored:match.mirrored,
      relation:repetitionRelation(match.score,amplitudeRatio),
      current:{start:w.start,end:w.end,musicStart:w.musicStart,musicEnd:w.musicEnd},
      previous:{start:old.start,end:old.end,musicStart:old.musicStart,musicEnd:old.musicEnd},
      amplitudeRatio,durationRatio:(w.end-w.start)/(old.end-old.start),postureDistance:match.posture,counts:match.counts}];
  });
}
