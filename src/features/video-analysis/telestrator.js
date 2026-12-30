// ============================================================
// VIDEO ANALYSIS — TELESTRATOR OVERLAY, FREEZE & AUTO-TRACK
// ============================================================
import { toast } from '../../shared/ui/ui.js';
import { txGetAll } from '../../shared/db/index.js';
import { trackLocalPlayerWithAI, trackMultiplePlayersWithAI } from './ai-tracker.js';
import {
  getCirclePositionAtTime,
  hitTestAnnotation,
  renderTelestratorSvgMarkup,
  replaceCircleKeyframesFrom,
  upsertCircleKeyframe,
} from './video-telestrator.js';
import { trackLocalPlayer } from './video-tracker.js';
import { SIGN_TOOL_TYPES, fmtTime } from './constants.js';

/** Create telestrator drawing, freeze-frame, and AI/pixel auto-track controller. */
export function createTelestratorController(ctx) {
  const { $, state: vaState, getAnnotations, setAnnotations, persistLocal } = ctx;

  let previewAnnotation = null;
  let trackAbortController = null;
  let drawStartPct = null;
  let activeHandleDrag = null; // { annId, handle: 'center' | 'p1' | 'p2' | 'curve' }
  let cachedMatches = null;
  let cachedPlayersById = null;
  let activeRoster = []; // Array<{ name, number }>

  function getLinkedMatchId() {
    if (!vaState.videoKey) return '';
    return vaState.linkedMatchByVideo?.[vaState.videoKey] || '';
  }

  function setLinkedMatchId(matchId) {
    if (!vaState.videoKey) return;
    if (!vaState.linkedMatchByVideo || typeof vaState.linkedMatchByVideo !== 'object') {
      vaState.linkedMatchByVideo = {};
    }
    if (!matchId) {
      delete vaState.linkedMatchByVideo[vaState.videoKey];
    } else {
      vaState.linkedMatchByVideo[vaState.videoKey] = matchId;
    }
    persistLocal();
  }

  function renderRosterDatalist() {
    const dl = document.getElementById('va-ann-roster-list');
    if (!dl) return;
    dl.innerHTML = activeRoster
      .map((p) => {
        const safeName = String(p.name || '').replace(/"/g, '&quot;');
        const label = p.number ? `#${p.number} ${safeName}` : safeName;
        return `<option value="${safeName}">${label}</option>`;
      })
      .join('');
  }

  async function loadMatchOptions() {
    const sel = document.getElementById('va-ann-match');
    if (!sel) return;
    try {
      if (!cachedMatches) {
        const all = await txGetAll('matches');
        cachedMatches = (Array.isArray(all) ? all : [])
          .filter(m => m?.id)
          .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
          .slice(0, 60);
      }
      const linked = getLinkedMatchId();
      sel.innerHTML = '<option value="">No match linked</option>' + cachedMatches.map((m) => {
        const home = String(m.home_team || 'Team').replace(/</g, '&lt;');
        const opp = String(m.opponent || 'Opp').replace(/</g, '&lt;');
        const date = m.date ? ` (${String(m.date).slice(0, 10)})` : '';
        return `<option value="${String(m.id).replace(/"/g, '&quot;')}">${home} vs ${opp}${date}</option>`;
      }).join('');
      sel.value = linked || '';
      if (linked) {
        await loadRosterForMatch(linked);
      } else {
        activeRoster = [];
        renderRosterDatalist();
      }
    } catch {
      activeRoster = [];
      renderRosterDatalist();
    }
  }

  async function loadRosterForMatch(matchId) {
    if (!matchId) {
      activeRoster = [];
      renderRosterDatalist();
      return;
    }
    try {
      if (!cachedPlayersById) {
        const players = await txGetAll('players');
        cachedPlayersById = new Map((Array.isArray(players) ? players : []).map(p => [p.id, p]));
      }
      const rosters = await txGetAll('match_rosters', 'match_id', matchId);
      activeRoster = (Array.isArray(rosters) ? rosters : [])
        .map((r) => {
          const p = cachedPlayersById.get(r.player_id);
          const name = String(p?.name || r.player_name || '').trim();
          const number = String(r.number ?? r.jersey_number ?? p?.number ?? '').trim();
          return name ? { name, number } : null;
        })
        .filter(Boolean)
        .sort((a, b) => (Number(a.number) || 999) - (Number(b.number) || 999) || a.name.localeCompare(b.name));
      renderRosterDatalist();
    } catch {
      activeRoster = [];
      renderRosterDatalist();
    }
  }

  function renderTelestratorOverlay() {
    const svg = document.getElementById('va-telestrator-svg');
    if (!svg) return;
    const selectedId = vaState.annotateMode ? vaState.selectedAnnId : null;
    const opts = {
      isPlaying: vaState.isPlaying,
      activeFreezeId: ctx.getActiveFreezeId?.() || null,
    };
    svg.innerHTML = renderTelestratorSvgMarkup(getAnnotations(), vaState.currentTime, previewAnnotation, selectedId, opts);
    ctx.renderCourtOverlay?.();
  }

  function updateAnnotateToolbarUI() {
    document.querySelectorAll('.va-ann-tool-btn').forEach((btn) => {
      const active = btn.dataset.vaTool === vaState.annotateTool;
      btn.className = active
        ? 'va-ann-tool-btn w-7 h-7 rounded inline-flex items-center justify-center transition-colors bg-amber-court text-slate-950'
        : 'va-ann-tool-btn w-7 h-7 rounded inline-flex items-center justify-center transition-colors text-slate-300 hover:bg-elevated hover:text-slate-100';
    });
    document.querySelectorAll('.va-ann-color-btn').forEach((btn) => {
      const active = btn.dataset.vaColor === vaState.annotateColor;
      btn.className = active
        ? 'va-ann-color-btn w-4 h-4 rounded-full border transition-transform border-white scale-110 ring-1 ring-white/60'
        : 'va-ann-color-btn w-4 h-4 rounded-full border transition-transform border-slate-600 hover:scale-110';
    });
    const selAnn = getAnnotations().find(a => a.id === vaState.selectedAnnId);
    const isCircleCtx = vaState.annotateTool === 'circle' || selAnn?.type === 'circle';
    const jerseyEl = document.getElementById('va-ann-jersey');
    if (jerseyEl) {
      jerseyEl.classList.toggle('hidden', !isCircleCtx);
      if (selAnn?.type === 'circle' && document.activeElement !== jerseyEl) {
        jerseyEl.value = selAnn.jersey || '';
      }
    }
    const nameEl = document.getElementById('va-ann-name');
    if (nameEl) {
      nameEl.classList.toggle('hidden', !isCircleCtx);
      if (selAnn?.type === 'circle' && document.activeElement !== nameEl) {
        nameEl.value = selAnn.name || '';
      }
    }
    const roleGroup = document.getElementById('va-ann-role-group');
    if (roleGroup) {
      roleGroup.classList.toggle('hidden', !isCircleCtx);
    }
    const activeRole = selAnn?.type === 'circle'
      ? (selAnn.role === 'defense' ? 'defense' : 'offense')
      : (vaState.annotateRole === 'defense' ? 'defense' : 'offense');
    document.querySelectorAll('.va-ann-role-btn').forEach((btn) => {
      const isDef = btn.dataset.vaRole === 'defense';
      const active = btn.dataset.vaRole === activeRole;
      if (active) {
        btn.className = isDef
          ? 'va-ann-role-btn h-6 px-1.5 rounded text-[10px] font-semibold bg-rose-600 text-white transition-colors'
          : 'va-ann-role-btn h-6 px-1.5 rounded text-[10px] font-semibold bg-blue-600 text-white transition-colors';
      } else {
        btn.className = 'va-ann-role-btn h-6 px-1.5 rounded text-[10px] font-semibold text-slate-400 hover:text-slate-200 transition-colors';
      }
    });
    const matchSel = document.getElementById('va-ann-match');
    if (matchSel) {
      matchSel.classList.toggle('hidden', !isCircleCtx);
      const linked = getLinkedMatchId();
      if (matchSel.value !== linked && cachedMatches) {
        matchSel.value = linked || '';
      }
    }
    const textEl = document.getElementById('va-ann-text');
    if (textEl) {
      const showTextInput = vaState.annotateTool === 'text' || selAnn?.type === 'text';
      textEl.classList.toggle('hidden', !showTextInput);
      if (selAnn?.type === 'text' && document.activeElement !== textEl) {
        textEl.value = selAnn.text || '';
      }
    }
    const delBtn = document.getElementById('va-btn-ann-delete');
    if (delBtn) {
      const hasSelected = Boolean(selAnn);
      delBtn.classList.toggle('hidden', !hasSelected);
    }
    const trackBtn = document.getElementById('va-btn-ann-track');
    if (trackBtn) {
      const isCircleSelected = selAnn?.type === 'circle';
      trackBtn.classList.toggle('hidden', !isCircleSelected && !vaState.isTracking);
      if (vaState.isTracking) {
        trackBtn.className = 'h-7 px-2 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-[11px] font-semibold text-rose-300 inline-flex items-center gap-1 transition-colors';
      } else {
        trackBtn.textContent = 'Auto-Track';
        trackBtn.className = vaState.localFile
          ? 'h-7 px-2 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[11px] font-medium text-sky-300 inline-flex items-center gap-1 transition-colors'
          : 'h-7 px-2 rounded bg-elevated border border-border-subtle text-[11px] font-medium text-slate-500 inline-flex items-center gap-1 transition-colors';
      }
    }
    const trackAllBtn = document.getElementById('va-btn-ann-track-all');
    if (trackAllBtn) {
      const tNow = Number(vaState.currentTime) || 0;
      const visibleCircles = getAnnotations().filter((a) => {
        if (a?.type !== 'circle') return false;
        const s = Number(a.startTime) || 0;
        const e = Number(a.endTime) || s;
        return tNow >= s - 0.1 && tNow <= e + 0.1;
      });
      const showAll = visibleCircles.length >= 2 && Boolean(vaState.localFile) && !vaState.isTracking;
      trackAllBtn.classList.toggle('hidden', !showAll);
      if (showAll) {
        trackAllBtn.textContent = `Track All (${visibleCircles.length})`;
      }
    }
    const svg = document.getElementById('va-telestrator-svg');
    if (svg && vaState.annotateMode) {
      svg.classList.toggle('cursor-crosshair', vaState.annotateTool !== 'select');
      svg.classList.toggle('cursor-default', vaState.annotateTool === 'select');
    }
  }

  function setAnnotateMode(enabled) {
    vaState.annotateMode = Boolean(enabled);
    if (vaState.annotateMode && vaState.courtMode) {
      ctx.setCourtMode?.(false);
    }
    if (!vaState.annotateMode) {
      vaState.selectedAnnId = null;
    }
    const btn = document.getElementById('va-btn-annotate');
    const bar = document.getElementById('va-annotate-bar');
    const svg = document.getElementById('va-telestrator-svg');
    if (btn) {
      btn.setAttribute('aria-pressed', String(vaState.annotateMode));
      btn.className = vaState.annotateMode
        ? 'h-8 px-2.5 rounded-md bg-amber-court text-slate-950 text-xs font-semibold transition-colors inline-flex items-center gap-1.5'
        : 'h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5';
    }
    if (bar) bar.classList.toggle('hidden', !vaState.annotateMode);
    if (svg) {
      svg.classList.toggle('pointer-events-none', !vaState.annotateMode);
      svg.classList.toggle('pointer-events-auto', vaState.annotateMode);
    }
    if (vaState.annotateMode) {
      updateAnnotateToolbarUI();
      loadMatchOptions();
    }
    renderTelestratorOverlay();
  }

  function bindEvents() {
    $('va-btn-annotate')?.addEventListener('click', () => setAnnotateMode(!vaState.annotateMode));
    $('va-btn-ann-done')?.addEventListener('click', () => setAnnotateMode(false));

    $('va-annotate-bar')?.addEventListener('click', (e) => {
      const toolBtn = e.target.closest('[data-va-tool]');
      if (toolBtn) {
        vaState.annotateTool = toolBtn.dataset.vaTool;
        updateAnnotateToolbarUI();
        return;
      }
      const colorBtn = e.target.closest('[data-va-color]');
      if (colorBtn) {
        vaState.annotateColor = colorBtn.dataset.vaColor;
        updateAnnotateToolbarUI();
        return;
      }
      const roleBtn = e.target.closest('[data-va-role]');
      if (roleBtn) {
        const nextRole = roleBtn.dataset.vaRole === 'defense' ? 'defense' : 'offense';
        vaState.annotateRole = nextRole;
        const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
        if (sel) {
          setAnnotations(getAnnotations().map(a => (a.id === sel.id ? { ...a, role: nextRole } : a)));
          persistLocal();
          renderTelestratorOverlay();
        }
        updateAnnotateToolbarUI();
      }
    });

    $('va-ann-jersey')?.addEventListener('input', (e) => {
      const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
      vaState.annotateJersey = val;
      e.target.value = val;
      const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
      if (sel) {
        setAnnotations(getAnnotations().map(a => (a.id === sel.id ? { ...a, jersey: val } : a)));
        renderTelestratorOverlay();
      }
    });
    $('va-ann-jersey')?.addEventListener('change', () => {
      const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
      if (sel) {
        persistLocal();
        ctx.renderCutList?.();
      }
    });

    $('va-ann-name')?.addEventListener('input', (e) => {
      const val = e.target.value.slice(0, 24);
      vaState.annotateName = val;
      const matched = activeRoster.find(p => p.name.toLowerCase() === val.trim().toLowerCase());
      const nextJersey = matched?.number ? matched.number.slice(0, 3) : null;
      if (nextJersey !== null) {
        vaState.annotateJersey = nextJersey;
        const jEl = $('va-ann-jersey');
        if (jEl) jEl.value = nextJersey;
      }
      const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
      if (sel) {
        setAnnotations(getAnnotations().map(a => (a.id === sel.id
          ? { ...a, name: val, ...(nextJersey !== null ? { jersey: nextJersey } : {}) }
          : a)));
        renderTelestratorOverlay();
      }
    });
    $('va-ann-name')?.addEventListener('change', () => {
      const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
      if (sel) {
        persistLocal();
        ctx.renderCutList?.();
      }
    });

    $('va-ann-match')?.addEventListener('change', async (e) => {
      const matchId = e.target.value || '';
      setLinkedMatchId(matchId);
      await loadRosterForMatch(matchId);
      if (matchId && activeRoster.length) {
        toast(`Loaded ${activeRoster.length} roster players`, 'success');
      }
    });

    $('va-ann-text')?.addEventListener('input', (e) => {
      const val = e.target.value.slice(0, 120);
      vaState.annotateText = val;
      const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'text');
      if (sel) {
        setAnnotations(getAnnotations().map(a => (a.id === sel.id ? { ...a, text: val } : a)));
        renderTelestratorOverlay();
      }
    });
    $('va-ann-text')?.addEventListener('change', () => {
      const sel = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'text');
      if (sel) {
        persistLocal();
        ctx.renderCutList?.();
      }
    });

    const syncDurationInput = (raw) => {
      const clamped = Math.min(60, Math.max(1, Math.round((Number(raw) || 4) * 2) / 2));
      vaState.annotateDuration = clamped;
      return clamped;
    };

    $('va-ann-dur')?.addEventListener('input', (e) => {
      if (e.target.value === '') return;
      syncDurationInput(e.target.value);
    });
    $('va-ann-dur')?.addEventListener('change', (e) => {
      const val = syncDurationInput(e.target.value);
      e.target.value = String(val);
    });

    $('va-btn-ann-freeze')?.addEventListener('click', () => {
      if (!vaState.videoKey) return;
      ctx.pausePlaybackNow?.();
      const freezeTime = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
      const dur = syncDurationInput($('va-ann-dur')?.value ?? vaState.annotateDuration);
      if ($('va-ann-dur')) $('va-ann-dur').value = String(dur);
      const freezeAnn = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'freeze',
        color: '#38bdf8',
        startTime: freezeTime,
        endTime: freezeTime,
        freezeDuration: dur,
      };
      const updatedAnns = getAnnotations().map((a) => {
        if (!SIGN_TOOL_TYPES.has(a.type)) return a;
        if (a.type === 'circle' && Array.isArray(a.keyframes) && a.keyframes.length > 1) return a;
        if (Math.abs((Number(a.startTime) || 0) - freezeTime) <= 0.5) {
          return {
            ...a,
            startTime: freezeTime,
            endTime: freezeTime,
            freezeId: freezeAnn.id,
          };
        }
        return a;
      });
      setAnnotations([...updatedAnns, freezeAnn]);
      persistLocal();
      ctx.renderCutList?.();
      renderTelestratorOverlay();
      toast(`Freeze frame added (${dur}s at ${fmtTime(freezeTime)})`, 'success');
    });

    $('va-btn-ann-track')?.addEventListener('click', async () => {
      if (vaState.isTracking) {
        trackAbortController?.abort();
        return;
      }
      if (!vaState.localFile) {
        toast('Auto-Track is only available for Local Video files.', 'error');
        return;
      }
      const targetAnn = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
      if (!targetAnn) {
        toast('Select or draw a Player Circle first.', 'info');
        return;
      }
      const videoEl = $('va-local-video');
      if (!videoEl || !videoEl.duration) {
        toast('Local video is not ready yet.', 'error');
        return;
      }

      const startT = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
      const startPos = getCirclePositionAtTime(targetAnn, startT);
      const trackDuration = Math.max(1, Number(vaState.annotateDuration) || 4);

      vaState.isTracking = true;
      trackAbortController = new AbortController();
      const trackBtn = $('va-btn-ann-track');
      if (trackBtn) trackBtn.textContent = 'AI Init...';
      updateAnnotateToolbarUI();

      // Preserve keyframes before `startT` and replace from `startT` onward ("Re-Track from Here").
      setAnnotations(getAnnotations().map(a =>
        (a.id === targetAnn.id ? replaceCircleKeyframesFrom(a, startT, []) : a),
      ));

      const applyTrackedKeyframe = (kf) => {
        setAnnotations(getAnnotations().map(a =>
          (a.id === targetAnn.id ? upsertCircleKeyframe(a, kf.t, kf.x, kf.y) : a),
        ));
        renderTelestratorOverlay();
      };

      try {
        const aiResult = await trackLocalPlayerWithAI({
          videoEl,
          startX: startPos.x,
          startY: startPos.y,
          startTime: startT,
          maxDurationSec: trackDuration,
          stepSec: 0.07,
          calibration: ctx.getCalibration?.() || null,
          signal: trackAbortController.signal,
          onModelProgress: (progress) => {
            if (!trackBtn || !vaState.isTracking || progress?.fromCache) return;
            trackBtn.textContent = progress?.ratio != null
              ? `AI ${Math.round(progress.ratio * 100)}%`
              : 'AI Load...';
          },
          onKeyframe: applyTrackedKeyframe,
          onProgress: (ratio) => {
            const pct = Math.round((Number(ratio) || 0) * 100);
            if (trackBtn && vaState.isTracking) trackBtn.textContent = `Stop ${pct}%`;
          },
        });
        setAnnotations(getAnnotations().map(a =>
          (a.id === targetAnn.id
            ? {
                ...replaceCircleKeyframesFrom(a, startT, aiResult.keyframes),
                ...(aiResult.warnings?.length ? { trackWarnings: aiResult.warnings } : { trackWarnings: [] }),
              }
            : a),
        ));
        renderTelestratorOverlay();
        persistLocal();
        ctx.renderCutList?.();
        const modeLabel = (aiResult.provider || 'wasm').toUpperCase();
        if (aiResult.trackedCount <= 1) {
          toast(`AI locked start position only (${modeLabel}). Try placing the circle directly under the player's feet.`, 'info');
        } else if (aiResult.warnings?.length) {
          const times = aiResult.warnings.slice(0, 3).map(w => fmtTime(w.t)).join(', ');
          toast(`Tracked ${aiResult.trackedCount} pts (${modeLabel}). Check overlap @ ${times}.`, 'warning');
        } else {
          toast(`AI tracked ${aiResult.trackedCount} keyframes (${modeLabel}). Drag any point to adjust.`, 'success');
        }
      } catch (aiErr) {
        if (aiErr?.name === 'AbortError') {
          persistLocal();
          ctx.renderCutList?.();
          toast('Auto-Track stopped. Partial keyframes saved.', 'info');
        } else {
          console.warn('[Auto-Track AI fallback]', aiErr);
          try {
            const reason = aiErr?.message ? ` (${aiErr.message})` : '';
            toast(`AI tracker unavailable${reason}; switching to basic pixel tracking.`, 'info');
            if (trackBtn && vaState.isTracking) trackBtn.textContent = 'Stop 0%';
            const kfs = await trackLocalPlayer({
              videoEl,
              startX: startPos.x,
              startY: startPos.y,
              startTime: startT,
              maxDurationSec: trackDuration,
              stepSec: 0.2,
              signal: trackAbortController.signal,
              onKeyframe: applyTrackedKeyframe,
              onProgress: (pct) => {
                if (trackBtn && vaState.isTracking) trackBtn.textContent = `Stop ${pct}%`;
              },
            });
            persistLocal();
            ctx.renderCutList?.();
            toast(`Tracked ${kfs.length} keyframes (basic). Drag any point to adjust.`, 'success');
          } catch (fallbackErr) {
            if (fallbackErr?.name === 'AbortError') {
              persistLocal();
              ctx.renderCutList?.();
              toast('Auto-Track stopped. Partial keyframes saved.', 'info');
            } else {
              toast(fallbackErr?.message || aiErr?.message || 'Auto-Track failed.', 'error');
            }
          }
        }
      } finally {
        vaState.isTracking = false;
        trackAbortController = null;
        vaState.annotateTool = 'select';
        ctx.seekTo?.(startT);
        updateAnnotateToolbarUI();
        renderTelestratorOverlay();
      }
    });

    $('va-btn-ann-track-all')?.addEventListener('click', async () => {
      if (vaState.isTracking) {
        trackAbortController?.abort();
        return;
      }
      if (!vaState.localFile) {
        toast('Track All is only available for Local Video files.', 'error');
        return;
      }
      const videoEl = $('va-local-video');
      if (!videoEl || !videoEl.duration) {
        toast('Local video is not ready yet.', 'error');
        return;
      }
      const startT = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
      const visibleCircles = getAnnotations().filter((a) => {
        if (a?.type !== 'circle') return false;
        const s = Number(a.startTime) || 0;
        const e = Number(a.endTime) || s;
        return startT >= s - 0.1 && startT <= e + 0.1;
      });
      if (visibleCircles.length < 2) {
        toast('Place at least 2 Player Circles on this frame to use Track All.', 'info');
        return;
      }

      const targets = visibleCircles.map((a) => {
        const pos = getCirclePositionAtTime(a, startT);
        return { id: a.id, startX: pos.x, startY: pos.y };
      });
      const trackDuration = Math.max(1, Number(vaState.annotateDuration) || 4);

      vaState.isTracking = true;
      trackAbortController = new AbortController();
      const trackBtn = $('va-btn-ann-track');
      if (trackBtn) trackBtn.textContent = 'AI Init...';
      updateAnnotateToolbarUI();

      setAnnotations(getAnnotations().map((a) => {
        const hit = targets.some(t => t.id === a.id);
        return hit ? replaceCircleKeyframesFrom(a, startT, []) : a;
      }));

      try {
        const multiRes = await trackMultiplePlayersWithAI({
          videoEl,
          targets,
          startTime: startT,
          maxDurationSec: trackDuration,
          stepSec: 0.06,
          calibration: ctx.getCalibration?.() || null,
          signal: trackAbortController.signal,
          onModelProgress: (progress) => {
            if (!trackBtn || !vaState.isTracking || progress?.fromCache) return;
            trackBtn.textContent = progress?.ratio != null
              ? `AI ${Math.round(progress.ratio * 100)}%`
              : 'AI Load...';
          },
          onTargetKeyframe: (annId, kf) => {
            setAnnotations(getAnnotations().map(a =>
              (a.id === annId ? upsertCircleKeyframe(a, kf.t, kf.x, kf.y) : a),
            ));
            renderTelestratorOverlay();
          },
          onProgress: (ratio) => {
            const pct = Math.round((Number(ratio) || 0) * 100);
            if (trackBtn && vaState.isTracking) trackBtn.textContent = `Stop ${pct}%`;
          },
        });

        const byId = new Map(multiRes.results.map(r => [r.id, r]));
        setAnnotations(getAnnotations().map((a) => {
          const res = byId.get(a.id);
          if (!res) return a;
          return {
            ...replaceCircleKeyframesFrom(a, startT, res.keyframes),
            trackWarnings: res.warnings || [],
          };
        }));
        renderTelestratorOverlay();
        persistLocal();
        ctx.renderCutList?.();

        const totalWarn = multiRes.results.reduce((sum, r) => sum + (r.warnings?.length || 0), 0);
        const warnTimes = multiRes.results
          .flatMap(r => (r.warnings || []).map(w => w.t))
          .sort((a, b) => a - b)
          .slice(0, 3)
          .map(t => fmtTime(t));
        const modeLabel = (multiRes.provider || 'wasm').toUpperCase();
        if (totalWarn > 0) {
          toast(`Tracked ${multiRes.results.length} players (${modeLabel}). Check overlap @ ${warnTimes.join(', ')}.`, 'warning');
        } else {
          toast(`Tracked ${multiRes.results.length} players in 1 pass (${modeLabel}).`, 'success');
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          persistLocal();
          ctx.renderCutList?.();
          toast('Multi-player tracking stopped. Partial keyframes saved.', 'info');
        } else {
          toast(err?.message || 'Multi-player tracking failed.', 'error');
        }
      } finally {
        vaState.isTracking = false;
        trackAbortController = null;
        vaState.annotateTool = 'select';
        ctx.seekTo?.(startT);
        updateAnnotateToolbarUI();
        renderTelestratorOverlay();
      }
    });

    $('va-btn-ann-undo')?.addEventListener('click', () => {
      const list = getAnnotations();
      if (!list.length) return;
      const removed = list[list.length - 1];
      if (vaState.selectedAnnId === removed.id) vaState.selectedAnnId = null;
      setAnnotations(list.slice(0, -1));
      persistLocal();
      updateAnnotateToolbarUI();
      renderTelestratorOverlay();
      ctx.renderCutList?.();
      toast('Removed last annotation', 'info');
    });

    $('va-btn-ann-delete')?.addEventListener('click', () => {
      if (!vaState.selectedAnnId) return;
      setAnnotations(getAnnotations().filter(a => a.id !== vaState.selectedAnnId));
      vaState.selectedAnnId = null;
      persistLocal();
      updateAnnotateToolbarUI();
      renderTelestratorOverlay();
      ctx.renderCutList?.();
      toast('Deleted selected annotation', 'info');
    });

    $('va-btn-ann-clear')?.addEventListener('click', () => {
      const list = getAnnotations();
      if (!list.length) return;
      vaState.selectedAnnId = null;
      setAnnotations([]);
      persistLocal();
      updateAnnotateToolbarUI();
      renderTelestratorOverlay();
      ctx.renderCutList?.();
      toast('Cleared all annotations for this video', 'info');
    });

    const svgOverlayEl = $('va-telestrator-svg');
    const getSvgPctPoint = (evt) => {
      const rect = svgOverlayEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return { x: 0, y: 0 };
      const x = Math.max(0, Math.min(100, ((evt.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(0, Math.min(100, ((evt.clientY - rect.top) / rect.height) * 100));
      return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
    };

    svgOverlayEl?.addEventListener('pointerdown', (e) => {
      if (!vaState.annotateMode || !vaState.videoKey) return;
      if (e.button !== 0) return;
      e.preventDefault();
      svgOverlayEl.setPointerCapture?.(e.pointerId);
      const pt = getSvgPctPoint(e);

      const handleEl = e.target.closest?.('[data-va-handle]');
      if (handleEl && vaState.selectedAnnId) {
        activeHandleDrag = { annId: vaState.selectedAnnId, handle: handleEl.dataset.vaHandle, lastPt: pt };
        return;
      }

      if (vaState.annotateTool === 'select') {
        const hit = hitTestAnnotation(getAnnotations(), pt.x, pt.y, vaState.currentTime, {
          isPlaying: vaState.isPlaying,
          activeFreezeId: ctx.getActiveFreezeId?.() || null,
        });
        vaState.selectedAnnId = hit ? hit.id : null;
        updateAnnotateToolbarUI();
        if (hit && (hit.type === 'circle' || hit.type === 'text')) {
          activeHandleDrag = { annId: hit.id, handle: 'center', lastPt: pt };
        } else if (hit && hit.type === 'box') {
          activeHandleDrag = { annId: hit.id, handle: 'box-move', lastPt: pt };
        }
        renderTelestratorOverlay();
        return;
      }

      if (vaState.annotateTool === 'text') {
        const textInputEl = $('va-ann-text');
        let labelText = (textInputEl?.value ?? vaState.annotateText ?? '').trim();
        if (!labelText) {
          const prompted = window.prompt('Enter text label:', '');
          if (!prompted || !prompted.trim()) return;
          labelText = prompted.trim().slice(0, 120);
          vaState.annotateText = labelText;
          if (textInputEl) textInputEl.value = labelText;
        }
        const rawStart = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
        const nearbyFreeze = getAnnotations().find(
          a => a.type === 'freeze' && Math.abs((Number(a.startTime) || 0) - rawStart) <= 0.5,
        );
        const startTime = nearbyFreeze ? (Number(nearbyFreeze.startTime) || rawStart) : rawStart;
        const maxEnd = vaState.duration > 0 ? vaState.duration : startTime + vaState.annotateDuration;
        const endTime = nearbyFreeze
          ? startTime
          : Math.min(maxEnd, Math.round((startTime + vaState.annotateDuration) * 100) / 100);
        const textAnn = {
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'text',
          text: labelText,
          startTime,
          endTime,
          ...(nearbyFreeze ? { freezeId: nearbyFreeze.id } : {}),
          x: pt.x,
          y: pt.y,
        };
        vaState.selectedAnnId = textAnn.id;
        setAnnotations([...getAnnotations(), textAnn]);
        persistLocal();
        updateAnnotateToolbarUI();
        ctx.renderCutList?.();
        renderTelestratorOverlay();
        return;
      }

      drawStartPct = pt;
      const rawStart = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
      const nearbyFreeze = SIGN_TOOL_TYPES.has(vaState.annotateTool)
        ? getAnnotations().find(a => a.type === 'freeze' && Math.abs((Number(a.startTime) || 0) - rawStart) <= 0.5)
        : null;
      const startTime = nearbyFreeze ? (Number(nearbyFreeze.startTime) || rawStart) : rawStart;
      const maxEnd = vaState.duration > 0 ? vaState.duration : startTime + vaState.annotateDuration;
      const endTime = nearbyFreeze
        ? startTime
        : Math.min(maxEnd, Math.round((startTime + vaState.annotateDuration) * 100) / 100);

      if (vaState.annotateTool === 'circle') {
        const cleanName = String(vaState.annotateName || '').trim().slice(0, 24);
        previewAnnotation = {
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'circle',
          color: vaState.annotateColor,
          jersey: vaState.annotateJersey,
          ...(cleanName ? { name: cleanName } : {}),
          role: vaState.annotateRole === 'defense' ? 'defense' : 'offense',
          startTime,
          endTime,
          ...(nearbyFreeze ? { freezeId: nearbyFreeze.id } : {}),
          x: pt.x,
          y: pt.y,
          rx: 2.8,
          ry: 1.9,
        };
      } else {
        previewAnnotation = {
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: vaState.annotateTool,
          color: vaState.annotateColor,
          startTime,
          endTime,
          ...(nearbyFreeze ? { freezeId: nearbyFreeze.id } : {}),
          x1: pt.x,
          y1: pt.y,
          x2: pt.x,
          y2: pt.y,
        };
      }
      renderTelestratorOverlay();
    });

    svgOverlayEl?.addEventListener('pointermove', (e) => {
      if (activeHandleDrag) {
        const pt = getSvgPctPoint(e);
        const { annId, handle, lastPt } = activeHandleDrag;
        const dx = lastPt ? pt.x - lastPt.x : 0;
        const dy = lastPt ? pt.y - lastPt.y : 0;
        activeHandleDrag.lastPt = pt;
        const next = getAnnotations().map((ann) => {
          if (ann.id !== annId) return ann;
          if (handle === 'center' && ann.type === 'circle') {
            const hasKfs = Array.isArray(ann.keyframes) && ann.keyframes.length > 0;
            if (hasKfs || Math.abs(vaState.currentTime - (Number(ann.startTime) || 0)) >= 0.2) {
              return upsertCircleKeyframe(ann, vaState.currentTime, pt.x, pt.y);
            }
            return { ...ann, x: pt.x, y: pt.y };
          }
          if (handle === 'center' && ann.type === 'text') {
            return { ...ann, x: pt.x, y: pt.y };
          }
          if (handle === 'box-move' && ann.type === 'box') {
            return {
              ...ann,
              x1: (Number(ann.x1) || 0) + dx,
              y1: (Number(ann.y1) || 0) + dy,
              x2: (Number(ann.x2) || 0) + dx,
              y2: (Number(ann.y2) || 0) + dy,
            };
          }
          if (handle === 'p1') return { ...ann, x1: pt.x, y1: pt.y };
          if (handle === 'p2') return { ...ann, x2: pt.x, y2: pt.y };
          if (handle === 'curve') return { ...ann, cx: pt.x, cy: pt.y };
          return ann;
        });
        setAnnotations(next);
        renderTelestratorOverlay();
        return;
      }

      if (!drawStartPct || !previewAnnotation) return;
      const pt = getSvgPctPoint(e);
      if (previewAnnotation.type === 'circle') {
        const dist = Math.hypot(pt.x - drawStartPct.x, pt.y - drawStartPct.y);
        if (dist > 1) {
          previewAnnotation.rx = Math.max(2.0, Math.min(12, Math.abs(pt.x - drawStartPct.x)));
          previewAnnotation.ry = Math.max(1.3, Math.min(8, previewAnnotation.rx * 0.65));
        }
      } else {
        previewAnnotation.x2 = pt.x;
        previewAnnotation.y2 = pt.y;
      }
      renderTelestratorOverlay();
    });

    const finishAnnotationDraw = () => {
      if (activeHandleDrag) {
        activeHandleDrag = null;
        persistLocal();
        ctx.renderCutList?.();
        renderTelestratorOverlay();
        return;
      }
      if (!drawStartPct || !previewAnnotation) return;
      const committed = previewAnnotation;
      drawStartPct = null;
      previewAnnotation = null;
      const isValidLine =
        committed.type === 'circle' ||
        Math.hypot((committed.x2 || 0) - (committed.x1 || 0), (committed.y2 || 0) - (committed.y1 || 0)) >= 1.5;

      if (isValidLine) {
        vaState.selectedAnnId = committed.id;
        setAnnotations([...getAnnotations(), committed]);
        persistLocal();
        updateAnnotateToolbarUI();
        ctx.renderCutList?.();
      }
      renderTelestratorOverlay();
    };

    svgOverlayEl?.addEventListener('pointerup', finishAnnotationDraw);
    svgOverlayEl?.addEventListener('pointercancel', () => {
      activeHandleDrag = null;
      drawStartPct = null;
      previewAnnotation = null;
      renderTelestratorOverlay();
    });

    return () => {
      trackAbortController?.abort();
    };
  }

  return {
    renderTelestratorOverlay,
    updateAnnotateToolbarUI,
    setAnnotateMode,
    bindEvents,
  };
}
