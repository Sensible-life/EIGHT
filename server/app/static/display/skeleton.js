// The dancer's skeleton as the debug view and the panel's camera box draw it (no imports: node tests load this alone).

/** The points that say the whole body is in the picture: nose, both shoulders, both hips, both ankles (MediaPipe). */
export const BODY_POINTS = [0, 11, 12, 23, 24, 27, 28];

/** 'whole' when all seven are seen (visibility ≥ 0.5) inside the picture, 'none' with no pose, else 'partial'. */
export function bodyInFrame(lm) {
  if (!lm) return 'none';
  const inside = (p) => p && p[2] >= 0.5 && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
  return BODY_POINTS.every((i) => inside(lm[i])) ? 'whole' : 'partial';
}

/** One line per edge on a w×h picture; a line is faint when either end is barely seen. */
export function drawSkeleton(g, lm, w, h, edges) {
  g.lineWidth = Math.max(3, w / 160);
  g.lineCap = 'round';
  for (const [a, b] of edges) {
    const p = lm[a],
      q = lm[b];
    if (!p || !q) continue;
    g.strokeStyle = p[2] < 0.5 || q[2] < 0.5 ? '#b7a6f040' : '#b7a6f0';
    g.beginPath();
    g.moveTo(p[0] * w, p[1] * h);
    g.lineTo(q[0] * w, q[1] * h);
    g.stroke();
  }
}
