// Explain only quantities actually computed by motionSimilarity; these labels are diagnostic, not ground truth.
const pct = n => `${Math.round(n * 100)}%`;
const level = n => n >= .75 ? 'high' : n >= .5 ? 'moderate' : 'low';
export function explainMatch(match) {
  const counts = match.counts ?? [];
  if (counts.length !== 4) return { summary: 'Count-level diagnostics are unavailable for this comparison.', counts: [] };
  const mean = counts.reduce((s, c) => s + c.score, 0) / 4;
  const weakest = counts.reduce((a,b)=>b.score<a.score?b:a);
  return {
    summary: `Final ${pct(match.similarity)}: four-count average ${pct(mean)} × square root of the weakest whole count (${weakest.count}: ${pct(weakest.score)}). A single bad frame no longer forces zero. ${match.mirrored ? 'The opposite limb was reflected horizontally before comparison.' : 'The same side was compared without reflection.'} Fixed musical phases are compared; no arbitrary time warping is used.`,
    counts: counts.map(c => ({ ...c,
      explanation: `Pose ${pct(c.pose)} (${level(c.pose)}): body-normalized bone orientations and joint positions over this count; representative paired frame ${pct(c.framePose)}. Motion ${pct(c.motion)} (${level(c.motion)}): agreement of relative direction and speed; when both sides are nearly still, this component can be high without showing an active match. Count score ${pct(c.score)} = pose^0.6 × motion^0.4.`,
    })),
  };
}

const reasons = {
  too_few_visible_frames: 'Too few usable frames', insufficient_visible_fraction: 'Fewer than 85% of frames have usable joints',
  missing_boundary_visibility: 'Required joints were missing near a range boundary', visibility_gap: 'A visibility gap exceeded 0.25 seconds',
  movement_too_small: 'Movement was below the minimum threshold', accepted: 'Window accepted',
};
export function explainUnavailable(part, diagnostics, tracker) {
  return ['A', 'B'].map((side, index) => {
    const take = diagnostics[side], info = take.parts[part], anchor = part.startsWith('arm') ? take.shoulderAnchorsVisible : take.hipAnchorsVisible;
    const window = tracker.windows.find(w => w.part === part && Math.abs(w.start - index * 4) < .01);
    const cause = window ? (reasons[window.reason] ?? window.reason) : 'No completed window; check tracking gaps or the selected range';
    return `Take ${side}: ${cause}. Limb joints visible ${info.usable}/${take.poseConverted}; ${part.startsWith('arm') ? 'shoulder' : 'hip'} anchors visible ${anchor}/${take.poseConverted}. Visibility alone does not guarantee in-frame, stable scale, or a complete window.`;
  });
}
