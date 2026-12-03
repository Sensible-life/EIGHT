// Practice and inspector recordings share one camera and must not overlap.
let owner = null;
export function acquireCapture(id) { if (owner !== null) return false; owner = id; return true; }
export function releaseCapture(id) { if (owner === id) owner = null; }
