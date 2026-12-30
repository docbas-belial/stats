// ============================================================
// VIDEO ANALYSIS — COURT CALIBRATION & LIVE 2D MINIMAP
// ============================================================
import { toast } from '../../shared/ui/ui.js';
import { courtLinesMarkup, tokenMarkup } from '../board/svg-renderer.js';
import { TELESTRATOR_VIEWBOX_H, TELESTRATOR_VIEWBOX_W } from './telestrator/constants.js';
import { getCirclePositionAtTime } from './telestrator/keyframes.js';
import {
  CALIBRATION_PRESETS,
  FIBA_HALF_H,
  FIBA_HALF_W,
  buildCalibrationSvgMarkup,
  buildDefaultScreenPoints,
  getHomographyAtTime,
  getSortedCalibrationKeyframes,
  projectScreenPctToFiba,
  removeCalibrationKeyframeNear,
  upsertCalibrationKeyframe,
} from './court-homography.js';
import { fmtTime } from './constants.js';

/** Create 4-point FIBA court calibration and live 2D minimap controller. */
export function createCourtController(ctx) {
  const { $, state: vaState, getAnnotations, persistLocal } = ctx;

  let activePtIdx = null;
  let pendingPoints = null; // Array<{ x, y }> while user clicks P1..P4

  function getCalibration() {
    if (!vaState.videoKey) return null;
    return vaState.calibrationsByVideo?.[vaState.videoKey] || null;
  }

  function setCalibration(next) {
    if (!vaState.videoKey) return;
    if (!vaState.calibrationsByVideo || typeof vaState.calibrationsByVideo !== 'object') {
      vaState.calibrationsByVideo = {};
    }
    if (!next) {
      delete vaState.calibrationsByVideo[vaState.videoKey];
    } else {
      vaState.calibrationsByVideo[vaState.videoKey] = next;
    }
    persistLocal();
    ctx.renderCutList?.();
  }

  function getLiveTime() {
    return typeof ctx.getLiveCurrentTime === 'function'
      ? ctx.getLiveCurrentTime()
      : (Number(vaState.currentTime) || 0);
  }

  function renderMinimap(homography, now) {
    const el = $('va-court-minimap');
    if (!el) return;
    const shouldShow = Boolean(vaState.showMinimap && homography && vaState.viewMode === 'active');
    el.classList.toggle('hidden', !shouldShow);
    if (!shouldShow) {
      el.innerHTML = '';
      return;
    }

    const circles = getAnnotations().filter((ann) => {
      if (ann?.type !== 'circle') return false;
      const start = Number(ann.startTime) || 0;
      const end = Number(ann.endTime) || start;
      const isFreezeBound = Boolean(ann.freezeId) || Math.abs(end - start) < 0.001;
      if (isFreezeBound) {
        const activeFreezeId = ctx.getActiveFreezeId?.() || null;
        if (activeFreezeId && (ann.freezeId === activeFreezeId || Math.abs(now - start) <= 0.5)) return true;
        return !vaState.isPlaying && Math.abs(now - start) <= 0.5;
      }
      return now >= start && now <= end;
    });

    const tokensSvg = circles.map((ann, idx) => {
      const pos = getCirclePositionAtTime(ann, now);
      const projected = projectScreenPctToFiba(homography.screenToFiba, pos.x, pos.y);
      if (!projected) return '';
      const kind = ann.role === 'defense' ? 'defense' : 'offense';
      const cleanName = String(ann.name || '').trim();
      const shortName = cleanName ? cleanName.split(/\s+/)[0].slice(0, 3).toUpperCase() : '';
      const label = String(ann.jersey || '').trim() || shortName || String(idx + 1);
      return tokenMarkup({
        id: ann.id || `mm_${idx}`,
        kind,
        label,
        x: projected.x,
        y: projected.y,
        rotation: kind === 'defense' ? 180 : 0,
      });
    }).join('');

    el.innerHTML = `
      <div class="w-full h-full rounded-md overflow-hidden bg-[#131922] relative">
        <svg viewBox="0 0 ${FIBA_HALF_W} ${FIBA_HALF_H}" class="block w-full h-full pointer-events-none select-none" preserveAspectRatio="xMidYMid meet">
          ${courtLinesMarkup('half')}
          <g>${tokensSvg}</g>
        </svg>
        <div class="absolute bottom-1 left-1.5 text-[9px] font-mono text-slate-300/80 pointer-events-none">FIBA 2D</div>
      </div>
    `;
  }

  function renderCourtOverlay() {
    const svg = $('va-court-svg');
    const dot = $('va-court-dot');
    const cal = getCalibration();
    const kfs = getSortedCalibrationKeyframes(cal);
    const hasCal = kfs.length > 0;
    const now = getLiveTime();
    const homography = hasCal ? getHomographyAtTime(cal, now) : null;

    if (dot) dot.classList.toggle('hidden', !hasCal);

    if (svg) {
      const showOverlay = vaState.courtMode && vaState.viewMode === 'active';
      svg.classList.toggle('hidden', !showOverlay);
      svg.classList.toggle('pointer-events-none', !showOverlay);
      svg.classList.toggle('pointer-events-auto', showOverlay);
      if (showOverlay) {
        svg.innerHTML = buildCalibrationSvgMarkup(homography, {
          pendingPoints,
          presetId: cal?.preset || 'paint',
          showHandles: true,
        });
        svg.classList.toggle('cursor-crosshair', Boolean(pendingPoints));
        svg.classList.toggle('cursor-default', !pendingPoints);
      } else {
        svg.innerHTML = '';
      }
    }

    renderMinimap(homography, now);
  }

  function updateCourtToolbarUI() {
    const cal = getCalibration();
    const kfs = getSortedCalibrationKeyframes(cal);
    const presetId = cal?.preset || 'paint';

    document.querySelectorAll('.va-court-preset-btn').forEach((btn) => {
      const active = btn.dataset.courtPreset === presetId;
      btn.className = active
        ? 'va-court-preset-btn h-7 px-2.5 rounded text-[11px] font-semibold bg-cyan-500 text-slate-950 transition-colors'
        : 'va-court-preset-btn h-7 px-2.5 rounded text-[11px] font-medium text-slate-300 hover:bg-elevated hover:text-slate-100 transition-colors';
    });

    const pickBtn = $('va-btn-court-pick');
    if (pickBtn) {
      pickBtn.textContent = pendingPoints ? 'Cancel Pick' : 'Pick 4 Pts';
      pickBtn.className = pendingPoints
        ? 'h-7 px-2 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-[11px] font-medium text-rose-300 transition-colors'
        : 'h-7 px-2 rounded bg-elevated hover:bg-slate-800 border border-border-subtle text-[11px] font-medium text-slate-200 transition-colors';
    }

    const mmBtn = $('va-btn-court-minimap');
    if (mmBtn) {
      const hasCal = kfs.length > 0;
      mmBtn.disabled = !hasCal;
      mmBtn.setAttribute('aria-pressed', String(Boolean(vaState.showMinimap && hasCal)));
      mmBtn.className = vaState.showMinimap && hasCal
        ? 'h-7 px-2 rounded bg-cyan-500/20 border border-cyan-500/50 text-[11px] font-semibold text-cyan-300 transition-colors'
        : 'h-7 px-2 rounded bg-elevated hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border border-border-subtle text-[11px] font-medium text-slate-200 transition-colors';
    }

    const kfBadge = $('va-court-kf-info');
    if (kfBadge) {
      if (!kfs.length) {
        kfBadge.textContent = 'Not calibrated';
      } else if (kfs.length === 1) {
        kfBadge.textContent = `1 key @ ${fmtTime(kfs[0].t)}`;
      } else {
        kfBadge.textContent = `${kfs.length} pan keys`;
      }
    }

    const delKeyBtn = $('va-btn-court-del-key');
    if (delKeyBtn) {
      delKeyBtn.classList.toggle('hidden', kfs.length <= 1);
    }

    const hintEl = $('va-court-hint');
    if (hintEl) {
      if (pendingPoints) {
        const meta = (CALIBRATION_PRESETS[presetId] || CALIBRATION_PRESETS.paint).points[pendingPoints.length];
        hintEl.textContent = meta
          ? `Click ${pendingPoints.length + 1}/4: ${meta.label}`
          : 'Click 4 court corners';
      } else if (kfs.length > 0) {
        hintEl.textContent = 'Drag P1–P4 to align wireframe';
      } else {
        hintEl.textContent = 'Select a preset to calibrate';
      }
    }
  }

  function ensureCalibration(presetId = 'paint') {
    const existing = getCalibration();
    if (existing && getSortedCalibrationKeyframes(existing).length > 0) return existing;
    const next = upsertCalibrationKeyframe(
      { preset: presetId, keyframes: [] },
      getLiveTime(),
      buildDefaultScreenPoints(presetId),
    );
    setCalibration(next);
    return next;
  }

  function setCourtMode(enabled) {
    vaState.courtMode = Boolean(enabled);
    if (vaState.courtMode && vaState.annotateMode) {
      ctx.setAnnotateMode?.(false);
    }
    if (!vaState.courtMode) {
      pendingPoints = null;
      activePtIdx = null;
    } else if (!getCalibration() && vaState.videoKey) {
      ensureCalibration('paint');
    }

    const btn = $('va-btn-court');
    const bar = $('va-court-bar');
    if (btn) {
      btn.setAttribute('aria-pressed', String(vaState.courtMode));
      btn.className = vaState.courtMode
        ? 'h-8 px-2.5 rounded-md bg-cyan-500 text-slate-950 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 relative'
        : 'h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5 relative';
    }
    if (bar) bar.classList.toggle('hidden', !vaState.courtMode);
    updateCourtToolbarUI();
    renderCourtOverlay();
  }

  function pointerToPct(svg, e) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)),
    };
  }

  function commitDraggedPoint(idx, pt) {
    const cal = getCalibration();
    const kfs = getSortedCalibrationKeyframes(cal);
    if (!cal || !kfs.length) return;
    const now = getLiveTime();
    let targetIdx = 0;
    if (kfs.length > 1) {
      let bestDist = Infinity;
      kfs.forEach((k, i) => {
        const d = Math.abs(k.t - now);
        if (d < bestDist) {
          bestDist = d;
          targetIdx = i;
        }
      });
    }
    const updatedPts = kfs[targetIdx].points.map((p, i) => (i === idx ? pt : p));
    const nextKfs = kfs.map((k, i) => (i === targetIdx ? { t: k.t, points: updatedPts } : k));
    setCalibration({ preset: cal.preset, keyframes: nextKfs });
  }

  function bindEvents() {
    const svg = $('va-court-svg');

    $('va-btn-court')?.addEventListener('click', () => {
      if (!vaState.videoKey) {
        toast('Load a video first to calibrate the court.', 'warning');
        return;
      }
      setCourtMode(!vaState.courtMode);
    });

    $('va-btn-court-done')?.addEventListener('click', () => setCourtMode(false));

    $('va-court-bar')?.addEventListener('click', (e) => {
      const presetBtn = e.target.closest('[data-court-preset]');
      if (!presetBtn) return;
      const preset = presetBtn.dataset.courtPreset;
      if (!CALIBRATION_PRESETS[preset]) return;
      pendingPoints = null;
      const next = upsertCalibrationKeyframe(
        { preset, keyframes: [] },
        getLiveTime(),
        buildDefaultScreenPoints(preset),
      );
      setCalibration(next);
      updateCourtToolbarUI();
      renderCourtOverlay();
    });

    $('va-btn-court-pick')?.addEventListener('click', () => {
      if (pendingPoints) {
        pendingPoints = null;
      } else {
        pendingPoints = [];
      }
      updateCourtToolbarUI();
      renderCourtOverlay();
    });

    $('va-btn-court-pin')?.addEventListener('click', () => {
      const cal = getCalibration();
      if (!cal) {
        ensureCalibration('paint');
        updateCourtToolbarUI();
        renderCourtOverlay();
        return;
      }
      const now = getLiveTime();
      const hom = getHomographyAtTime(cal, now);
      if (!hom) return;
      const next = upsertCalibrationKeyframe(cal, now, hom.screenPoints);
      setCalibration(next);
      toast(`Pan keyframe pinned at ${fmtTime(now)}`, 'success');
      updateCourtToolbarUI();
      renderCourtOverlay();
    });

    $('va-btn-court-del-key')?.addEventListener('click', () => {
      const cal = getCalibration();
      const kfs = getSortedCalibrationKeyframes(cal);
      if (!cal || kfs.length <= 1) return;
      const next = removeCalibrationKeyframeNear(cal, getLiveTime(), Infinity);
      if (getSortedCalibrationKeyframes(next).length >= 1) {
        setCalibration(next);
        toast('Nearest pan keyframe removed.', 'success');
        updateCourtToolbarUI();
        renderCourtOverlay();
      }
    });

    $('va-btn-court-minimap')?.addEventListener('click', () => {
      if (!getCalibration()) return;
      vaState.showMinimap = !vaState.showMinimap;
      updateCourtToolbarUI();
      renderCourtOverlay();
    });

    $('va-btn-court-reset')?.addEventListener('click', () => {
      pendingPoints = null;
      setCalibration(null);
      vaState.showMinimap = false;
      toast('Court calibration cleared.', 'info');
      updateCourtToolbarUI();
      renderCourtOverlay();
    });

    const onPointerDown = (e) => {
      if (!vaState.courtMode || !svg) return;
      const pt = pointerToPct(svg, e);

      if (pendingPoints) {
        e.preventDefault();
        pendingPoints.push(pt);
        if (pendingPoints.length >= 4) {
          const preset = getCalibration()?.preset || 'paint';
          const next = upsertCalibrationKeyframe(
            { preset, keyframes: [] },
            getLiveTime(),
            pendingPoints,
          );
          pendingPoints = null;
          setCalibration(next);
          vaState.showMinimap = true;
          toast('Court calibrated. Drag P1–P4 to refine wireframe.', 'success');
        }
        updateCourtToolbarUI();
        renderCourtOverlay();
        return;
      }

      const handle = e.target.closest('[data-court-pt]');
      if (!handle) return;
      e.preventDefault();
      activePtIdx = Number(handle.dataset.courtPt);
      if (Number.isNaN(activePtIdx)) {
        activePtIdx = null;
        return;
      }
      svg.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e) => {
      if (activePtIdx === null || !svg) return;
      const pt = pointerToPct(svg, e);
      commitDraggedPoint(activePtIdx, pt);
      renderCourtOverlay();
    };

    const onPointerUp = (e) => {
      if (activePtIdx === null) return;
      svg?.releasePointerCapture?.(e.pointerId);
      activePtIdx = null;
      updateCourtToolbarUI();
    };

    svg?.addEventListener('pointerdown', onPointerDown);
    svg?.addEventListener('pointermove', onPointerMove);
    svg?.addEventListener('pointerup', onPointerUp);
    svg?.addEventListener('pointercancel', onPointerUp);

    return () => {
      svg?.removeEventListener('pointerdown', onPointerDown);
      svg?.removeEventListener('pointermove', onPointerMove);
      svg?.removeEventListener('pointerup', onPointerUp);
      svg?.removeEventListener('pointercancel', onPointerUp);
    };
  }

  return {
    getCalibration,
    renderCourtOverlay,
    updateCourtToolbarUI,
    setCourtMode,
    bindEvents,
    viewBox: { w: TELESTRATOR_VIEWBOX_W, h: TELESTRATOR_VIEWBOX_H },
  };
}
