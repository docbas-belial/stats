/**
 * Telestrator keyframe interpolation & FFmpeg piecewise-linear expression helpers.
 */

/** Linearly interpolate a Player Circle's (x, y) position at time `t` from keyframes. */
export function getCirclePositionAtTime(ann, t) {
  const kfs = Array.isArray(ann?.keyframes) ? ann.keyframes : [];
  if (!kfs.length) {
    return { x: Number(ann?.x) || 0, y: Number(ann?.y) || 0 };
  }
  const time = Number(t) || 0;
  if (time <= kfs[0].t) return { x: kfs[0].x, y: kfs[0].y };
  const last = kfs[kfs.length - 1];
  if (time >= last.t) return { x: last.x, y: last.y };

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (time >= a.t && time <= b.t) {
      const span = b.t - a.t;
      const alpha = span > 0.001 ? (time - a.t) / span : 0;
      return {
        x: a.x + (b.x - a.x) * alpha,
        y: a.y + (b.y - a.y) * alpha,
      };
    }
  }
  return { x: last.x, y: last.y };
}

/** Insert or update a keyframe on a Player Circle annotation at time `t` (rounded to 0.01s). */
export function upsertCircleKeyframe(ann, t, x, y) {
  const time = Math.round((Number(t) || 0) * 100) / 100;
  const px = Math.round((Number(x) || 0) * 100) / 100;
  const py = Math.round((Number(y) || 0) * 100) / 100;
  const prevKfs = Array.isArray(ann.keyframes) ? [...ann.keyframes] : [];

  if (!prevKfs.length && Math.abs(time - (Number(ann.startTime) || 0)) >= 0.15) {
    prevKfs.push({
      t: Math.round((Number(ann.startTime) || 0) * 100) / 100,
      x: Number(ann.x) || 0,
      y: Number(ann.y) || 0,
    });
  }

  const idx = prevKfs.findIndex(k => Math.abs(k.t - time) <= 0.025);
  if (idx >= 0) {
    prevKfs[idx] = { t: time, x: px, y: py };
  } else {
    prevKfs.push({ t: time, x: px, y: py });
  }
  prevKfs.sort((a, b) => a.t - b.t);

  return {
    ...ann,
    x: prevKfs[0].x,
    y: prevKfs[0].y,
    startTime: Math.min(Number(ann.startTime) || time, prevKfs[0].t),
    endTime: Math.max(Number(ann.endTime) || time, prevKfs[prevKfs.length - 1].t),
    keyframes: prevKfs,
  };
}

/**
 * Replaces Player Circle keyframes at or after `fromTime` while preserving earlier keyframes
 * ("Re-Track from Here").
 */
export function replaceCircleKeyframesFrom(ann, fromTime, newKeyframes = []) {
  const cutoff = Math.round((Number(fromTime) || 0) * 100) / 100;
  const prevKfs = Array.isArray(ann.keyframes) ? [...ann.keyframes] : [];
  const kept = prevKfs.filter(k => k.t < cutoff - 0.025);

  if (!kept.length && cutoff - (Number(ann.startTime) || 0) >= 0.15) {
    kept.push({
      t: Math.round((Number(ann.startTime) || 0) * 100) / 100,
      x: Number(ann.x) || 0,
      y: Number(ann.y) || 0,
    });
  }

  const normalizedNew = (Array.isArray(newKeyframes) ? newKeyframes : []).map(k => ({
    t: Math.round((Number(k.t) || 0) * 100) / 100,
    x: Math.round((Number(k.x) || 0) * 100) / 100,
    y: Math.round((Number(k.y) || 0) * 100) / 100,
  }));

  const merged = [...kept, ...normalizedNew].sort((a, b) => a.t - b.t);
  if (!merged.length) {
    return { ...ann, keyframes: [] };
  }

  return {
    ...ann,
    x: merged[0].x,
    y: merged[0].y,
    startTime: Math.min(Number(ann.startTime) || merged[0].t, merged[0].t),
    endTime: Math.max(Number(ann.endTime) || merged[merged.length - 1].t, merged[merged.length - 1].t),
    keyframes: merged,
  };
}

/**
 * Downsample a sorted `[{ t, v }]` point array to at most `maxPoints` while
 * always preserving the first and last points so FFmpeg expressions stay compact.
 */
export function simplifyTimelinePoints(points, maxPoints = 24) {
  if (!Array.isArray(points) || points.length <= maxPoints || maxPoints < 2) {
    return Array.isArray(points) ? points : [];
  }
  const out = [points[0]];
  const innerCount = maxPoints - 2;
  const span = points.length - 1;
  for (let i = 1; i <= innerCount; i++) {
    const idx = Math.round((i / (innerCount + 1)) * span);
    if (idx > 0 && idx < span && out[out.length - 1] !== points[idx]) {
      out.push(points[idx]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Build a piecewise-linear FFmpeg expression over clip-relative time `t`
 * from sorted `[{ t, v }]` points.
 */
export function buildPiecewiseLinearExpr(points, defaultVal = 0) {
  const pts = simplifyTimelinePoints(points, 24);
  if (!pts.length) return String(Math.round(defaultVal));
  if (pts.length === 1) return String(Math.round(pts[0].v));
  let expr = String(Math.round(pts[pts.length - 1].v));
  for (let i = pts.length - 2; i >= 0; i--) {
    const a = pts[i];
    const b = pts[i + 1];
    const dt = b.t - a.t;
    const seg = dt > 0.001
      ? `(${a.v.toFixed(1)}+(${(b.v - a.v).toFixed(1)})*(t-${a.t.toFixed(2)})/${dt.toFixed(3)})`
      : String(Math.round(a.v));
    expr = `if(lt(t,${b.t.toFixed(2)}),${seg},${expr})`;
  }
  const first = pts[0];
  return `if(lt(t,${first.t.toFixed(2)}),${Math.round(first.v)},${expr})`;
}
