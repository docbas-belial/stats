// ============================================================
// VIDEO ANALYSIS — TIMELINE, RANGE & CUT LIST CONTROLLER
// ============================================================
import { iconCourt, iconEdit, iconPlay, iconTrash, iconX } from '../../shared/ui/icons.js';
import { escapeHtml, toast } from '../../shared/ui/ui.js';
import { buildBoardPlayFromCut, sendPlayToBoard } from './board-bridge.js';
import { buildAnnotationBadgeLabel, getAnnotationsForCut, getToolIconSvg } from './video-telestrator.js';
import {
  MARKER_COLORS,
  TAG_BADGE_CLASSES,
  TIMELINE_ZOOM_LEVELS,
  fmtTime,
  parseTimeInput,
} from './constants.js';

/** Create timeline, range, and cut-list UI controller. */
export function createTimelineController(ctx) {
  const { $, state: vaState, getCuts, setCuts, getAnnotations, setAnnotations, persistLocal } = ctx;
  let isDraggingTimeline = false;
  let tickScrollRaf = 0;

  function updateTimeUI() {
    $('va-time-cur').textContent = fmtTime(vaState.currentTime);
    $('va-time-tot').textContent = fmtTime(vaState.duration);
    const pct = vaState.duration > 0 ? (vaState.currentTime / vaState.duration) * 100 : 0;
    $('va-timeline-playhead').style.left = `${Math.min(100, Math.max(0, pct))}%`;
    ctx.renderTelestratorOverlay?.();
  }

  function updateRangeUI() {
    const hasIn = vaState.inPoint !== null && vaState.inPoint !== undefined;
    const hasOut = vaState.outPoint !== null && vaState.outPoint !== undefined;
    const inInput = $('va-in-input');
    const outInput = $('va-out-input');
    const durEl = $('va-range-dur');
    const clearBtn = $('va-btn-clear-range');
    if (clearBtn) {
      const hasAny = hasIn || hasOut;
      clearBtn.classList.toggle('hidden', !hasAny);
      clearBtn.classList.toggle('inline-flex', hasAny);
    }
    if (inInput && document.activeElement !== inInput) {
      inInput.value = hasIn ? fmtTime(vaState.inPoint) : '';
    }
    if (outInput && document.activeElement !== outInput) {
      outInput.value = hasOut ? fmtTime(vaState.outPoint) : '';
    }
    if (!hasIn || !hasOut) {
      if (durEl) durEl.textContent = '0s';
      $('va-timeline-selection').style.left = '0%';
      $('va-timeline-selection').style.width = '0%';
      return;
    }
    const start = Math.min(vaState.inPoint, vaState.outPoint);
    const end = Math.max(vaState.inPoint, vaState.outPoint);
    const dur = Math.max(0, Math.round(end - start));
    if (durEl) durEl.textContent = `${dur}s`;

    if (vaState.duration > 0) {
      const left = (start / vaState.duration) * 100;
      const width = ((end - start) / vaState.duration) * 100;
      const selEl = $('va-timeline-selection');
      selEl.style.left = `${left}%`;
      selEl.style.width = `${Math.max(0.05, width)}%`;
      selEl.style.minWidth = '4px';
    }
  }

  function updateActiveClipChip(cut) {
    const chip = $('va-active-chip');
    const text = $('va-active-chip-text');
    if (!cut) {
      chip.classList.add('hidden');
      return;
    }
    chip.classList.remove('hidden');
    const jerseyLabel = !cut.jersey || cut.jersey === '-' ? '-' : `#${cut.jersey}`;
    text.textContent = `${jerseyLabel} · ${cut.tag} · ${fmtTime(cut.start)} - ${fmtTime(cut.end)}`;
  }

  function highlightActiveCutByTime() {
    const hit = getCuts().find(c => vaState.currentTime >= c.start && vaState.currentTime <= c.end);
    const newId = hit ? hit.id : null;
    if (newId !== vaState.activeClipId) {
      vaState.activeClipId = newId;
      updateActiveClipChip(hit || null);
      renderCutList();
    }
  }

  function getMaxTimelineZoom() {
    const dur = Math.max(1, vaState.duration || 0);
    return Math.max(30, Math.ceil(dur));
  }

  function getTimelineZoomSteps() {
    const maxZoom = getMaxTimelineZoom();
    const steps = [...TIMELINE_ZOOM_LEVELS];
    let z = 60;
    while (z < maxZoom) {
      steps.push(z);
      z *= 2;
    }
    if (steps[steps.length - 1] !== maxZoom) steps.push(maxZoom);
    return steps.filter(s => s <= maxZoom);
  }

  function setTimelineZoom(nextZoom) {
    const maxZoom = getMaxTimelineZoom();
    const zoom = Math.max(1, Math.min(maxZoom, Number(nextZoom) || 1));
    vaState.timelineZoom = zoom;
    const track = $('va-timeline-track');
    const scrollEl = $('va-timeline-scroll');
    if (track) track.style.width = `${zoom * 100}%`;
    if ($('va-zoom-level')) {
      const winSec = vaState.duration > 0 ? vaState.duration / zoom : 0;
      $('va-zoom-level').textContent = (winSec > 0 && winSec <= 10)
        ? `${winSec.toFixed(1).replace(/\.0$/, '')}s`
        : `${zoom}x`;
    }
    if ($('va-zoom-out')) $('va-zoom-out').disabled = zoom <= 1;
    if ($('va-zoom-in')) $('va-zoom-in').disabled = zoom >= maxZoom;
    if (scrollEl && track && vaState.duration > 0) {
      if (zoom === 1) {
        scrollEl.scrollLeft = 0;
      } else {
        const playheadX = (vaState.currentTime / vaState.duration) * track.clientWidth;
        scrollEl.scrollLeft = Math.max(0, playheadX - scrollEl.clientWidth / 2);
      }
    }
    renderTimelineTicks();
  }

  function renderTimelineTicks() {
    const container = $('va-timeline-ticks');
    if (!container) return;
    container.innerHTML = '';
    const dur = Math.max(1, vaState.duration || 0);
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600];
    const zoom = vaState.timelineZoom || 1;
    const scrollEl = $('va-timeline-scroll');
    const track = $('va-timeline-track');

    let visStart = 0;
    let visEnd = dur;
    if (scrollEl && track && track.clientWidth > 0 && scrollEl.clientWidth > 0) {
      visStart = Math.max(0, (scrollEl.scrollLeft / track.clientWidth) * dur);
      visEnd = Math.min(dur, ((scrollEl.scrollLeft + scrollEl.clientWidth) / track.clientWidth) * dur);
    }
    const visDuration = Math.max(0.5, visEnd - visStart || dur / zoom);
    const stepSec = steps.find(s => visDuration / s <= 10) || 3600;
    const firstTick = Math.max(0, Math.floor(visStart / stepSec) * stepSec);
    const lastTick = Math.min(dur, Math.ceil((visEnd + stepSec) / stepSec) * stepSec);

    for (let t = firstTick; t <= lastTick + 0.001; t += stepSec) {
      const pct = (t / dur) * 100;
      if (pct > 99.5 && t > 0) continue;
      const tickEl = document.createElement('div');
      tickEl.className = 'absolute bottom-0 top-0 border-l border-border-subtle/50 flex items-end pointer-events-none';
      tickEl.style.left = `${pct}%`;
      tickEl.innerHTML = `<span class="font-mono text-[10px] text-slate-500 pl-1.5 pb-1 select-none">${fmtTime(Math.round(t))}</span>`;
      container.appendChild(tickEl);
    }
  }

  function renderTimelineMarkers() {
    const container = $('va-timeline-markers');
    container.innerHTML = '';
    const cuts = getCuts();
    if (vaState.duration > 0) {
      cuts.forEach((cut) => {
        const start = Math.max(0, Math.min(vaState.duration, Number(cut.start) || 0));
        const end = Math.max(start, Math.min(vaState.duration, Number(cut.end) || 0));
        const left = (start / vaState.duration) * 100;
        const width = ((end - start) / vaState.duration) * 100;
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.title = `#${cut.jersey} · ${cut.tag} (${fmtTime(cut.start)}–${fmtTime(cut.end)})`;
        marker.className = 'absolute top-0 h-5 rounded-sm opacity-85 hover:opacity-100 transition-opacity border border-slate-950/50';
        marker.style.left = `${left}%`;
        marker.style.width = `${width}%`;
        marker.style.minWidth = '4px';
        marker.style.backgroundColor = MARKER_COLORS[cut.tag] || '#f59e0b';
        marker.addEventListener('click', (e) => {
          e.stopPropagation();
          ctx.playCut?.(cut.id);
        });
        container.appendChild(marker);
      });
    }
    $('va-timeline-count').textContent = `${cuts.length} marker${cuts.length === 1 ? '' : 's'}`;
  }

  function getFilteredCuts() {
    return getCuts().filter((cut) => {
      if (vaState.filterTag !== 'ALL' && cut.tag !== vaState.filterTag) return false;
      if (vaState.filterJersey.trim() !== '') {
        const q = vaState.filterJersey.replace('#', '').trim();
        if (!String(cut.jersey).includes(q)) return false;
      }
      return true;
    });
  }

  function renderCutList() {
    const cuts = getCuts();
    const filtered = getFilteredCuts();
    const container = $('va-cut-list');

    $('va-cut-badge').textContent = String(cuts.length);
    $('va-filter-info').textContent = `${filtered.length} of ${cuts.length} cuts`;

    if (!filtered.length) {
      container.innerHTML = '<div class="py-10 text-center text-xs text-slate-500">No cuts match the current filter.</div>';
    } else {
      const allAnnotations = getAnnotations();
      container.innerHTML = filtered
        .map((cut) => {
          const isActive = cut.id === vaState.activeClipId;
          const badgeCls = TAG_BADGE_CLASSES[cut.tag] || 'bg-slate-800 text-slate-300 border-slate-700';
          const dur = Math.max(0, Math.round(cut.end - cut.start));
          const cutAnns = getAnnotationsForCut(allAnnotations, cut);
          const annBadgesHtml = cutAnns.length
            ? `<div class="flex flex-wrap items-center gap-1 pt-1 border-t border-border-subtle/50">
                ${cutAnns.map(ann => `
                  <span class="inline-flex items-center rounded bg-elevated border ${
                    vaState.selectedAnnId === ann.id ? 'border-amber-court/70' : 'border-border-subtle'
                  } text-[10px] text-slate-200 overflow-hidden">
                    <button
                      type="button"
                      data-action="jump-ann"
                      data-id="${escapeHtml(cut.id)}"
                      data-ann-id="${escapeHtml(ann.id)}"
                      title="Jump to ${escapeHtml(buildAnnotationBadgeLabel(ann))} at ${fmtTime(ann.startTime)}"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 hover:bg-slate-700/80 transition-colors"
                    >
                      <span class="inline-flex shrink-0" style="color:${escapeHtml(ann.color || '#f59e0b')}">${getToolIconSvg(ann.type, 11)}</span>
                      <span>${escapeHtml(buildAnnotationBadgeLabel(ann))}</span>
                      <span class="font-mono text-[9px] text-slate-400">${fmtTime(ann.startTime)}</span>
                    </button>
                    <button
                      type="button"
                      data-action="del-ann"
                      data-id="${escapeHtml(cut.id)}"
                      data-ann-id="${escapeHtml(ann.id)}"
                      aria-label="Delete ${escapeHtml(buildAnnotationBadgeLabel(ann))}"
                      title="Delete ${escapeHtml(buildAnnotationBadgeLabel(ann))}"
                      class="inline-flex items-center justify-center px-1 py-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition-colors border-l border-border-subtle/60"
                    >${iconX(10)}</button>
                  </span>
                `).join('')}
              </div>`
            : '';
          return `
            <article
              data-id="${escapeHtml(cut.id)}"
              class="va-cut-card group rounded-lg border transition-colors p-2.5 cursor-pointer ${
                isActive
                  ? 'bg-elevated border-amber-court/60'
                  : 'bg-surface/70 hover:bg-elevated/70 border-border-subtle'
              }"
            >
              <div class="flex items-start gap-2">
                <input
                  type="checkbox"
                  data-action="toggle-check"
                  data-id="${escapeHtml(cut.id)}"
                  ${cut.selected ? 'checked' : ''}
                  class="mt-1 w-3.5 h-3.5 rounded border-border-subtle bg-surface accent-amber-500 cursor-pointer shrink-0"
                />
                <div class="flex-1 min-w-0 space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5 min-w-0">
                      <span class="font-mono inline-flex items-center justify-center min-w-[28px] h-5 px-1.5 rounded bg-elevated border border-border-subtle text-[11px] font-semibold text-slate-100 shrink-0">
                        ${!cut.jersey || cut.jersey === '-' ? '-' : `#${escapeHtml(cut.jersey)}`}
                      </span>
                      <span class="text-xs font-medium text-slate-100 truncate">${escapeHtml(cut.note || cut.tag)}</span>
                    </div>
                    <span class="inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0 ${badgeCls}">
                      ${escapeHtml(cut.tag)}
                    </span>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <div class="font-mono text-[11px] text-slate-400 tabular-nums">
                      ${fmtTime(cut.start)}–${fmtTime(cut.end)}
                      <span class="text-slate-600 mx-1">·</span>
                      <span class="text-slate-300">${dur}s</span>
                    </div>
                    <div class="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                      ${(() => {
                        const hasCal = Boolean(ctx.getCalibration?.()?.keyframes?.length);
                        const hasCircle = cutAnns.some(a => a?.type === 'circle');
                        const ready = hasCal && hasCircle;
                        return `<button type="button" data-action="send-board" data-id="${escapeHtml(cut.id)}" title="${ready ? 'Send tracked players to Strategy Board' : 'Calibrate court & add a Player Circle to send to Board'}" class="p-1 rounded transition-colors ${ready ? 'text-cyan-300 hover:bg-cyan-500/20 hover:text-cyan-200' : 'text-slate-500 hover:bg-slate-700/70 hover:text-slate-300'}">${iconCourt(13)}</button>`;
                      })()}
                      <button type="button" data-action="play" data-id="${escapeHtml(cut.id)}" title="Play cut" class="p-1 rounded hover:bg-slate-700/70 text-slate-300 hover:text-amber-court transition-colors">${iconPlay(13)}</button>
                      <button type="button" data-action="edit" data-id="${escapeHtml(cut.id)}" title="Edit cut" class="p-1 rounded hover:bg-slate-700/70 text-slate-400 hover:text-slate-100 transition-colors">${iconEdit(13)}</button>
                      <button type="button" data-action="delete" data-id="${escapeHtml(cut.id)}" title="Delete cut" class="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors">${iconTrash(13)}</button>
                    </div>
                  </div>
                  ${annBadgesHtml}
                </div>
              </div>
            </article>`;
        })
        .join('');
    }

    $('va-select-all').checked = filtered.length > 0 && filtered.every(c => c.selected);
    const selectedCuts = cuts.filter(c => c.selected);
    const totalSec = selectedCuts.reduce((acc, c) => acc + Math.max(0, c.end - c.start), 0);
    $('va-footer-summary').textContent = `${selectedCuts.length} selected · Total ${fmtTime(totalSec)}`;
  }

  function saveNewCut() {
    if (vaState.inPoint === null || vaState.outPoint === null) {
      toast('Set both IN and OUT points first.', 'error');
      return;
    }
    const start = Math.min(vaState.inPoint, vaState.outPoint);
    const end = Math.max(vaState.inPoint, vaState.outPoint);
    if (end - start < 1) {
      toast('Cut duration must be at least 1 second.', 'error');
      return;
    }
    const jersey = $('va-input-jersey').value.trim() || '-';
    const tag = $('va-input-tag').value;
    const jerseyLabel = jersey === '-' ? '' : `#${jersey} · `;
    const note = $('va-input-note').value.trim() || `${jerseyLabel}${tag}`;
    const next = [
      ...getCuts(),
      {
        id: `c_${Date.now()}`,
        jersey,
        tag,
        note,
        start: Math.round(start * 10) / 10,
        end: Math.round(end * 10) / 10,
        selected: true,
      },
    ].sort((a, b) => a.start - b.start);

    setCuts(next);
    vaState.inPoint = null;
    vaState.outPoint = null;
    updateRangeUI();
    $('va-input-note').value = '';
    persistLocal();
    renderCutList();
    renderTimelineMarkers();
    toast(`Saved cut (${jersey === '-' ? '-' : `#${jersey}`} · ${tag})`, 'success');
  }

  const closeEditModal = () => $('va-edit-modal').classList.add('hidden');

  function bindEvents() {
    $('va-btn-in').addEventListener('click', () => {
      const t = Math.round((ctx.getLiveCurrentTime?.() ?? vaState.currentTime) * 10) / 10;
      vaState.currentTime = t;
      vaState.inPoint = t;
      updateTimeUI();
      updateRangeUI();
      toast(`IN set at ${fmtTime(t)}`, 'info');
    });

    $('va-btn-out').addEventListener('click', () => {
      const t = Math.round((ctx.getLiveCurrentTime?.() ?? vaState.currentTime) * 10) / 10;
      vaState.currentTime = t;
      if (vaState.inPoint !== null && t <= vaState.inPoint) {
        updateTimeUI();
        toast('OUT must be after IN. Move forward or click Clear.', 'error');
        return;
      }
      vaState.outPoint = t;
      updateTimeUI();
      updateRangeUI();
      toast(`OUT set at ${fmtTime(t)}`, 'info');
    });

    const bindCustomTimeInput = (inputId, field) => {
      const el = $(inputId);
      if (!el) return;
      const apply = () => {
        const val = el.value.trim();
        if (!val) {
          vaState[field] = null;
          updateRangeUI();
          return;
        }
        const parsed = parseTimeInput(val);
        if (parsed === null) {
          toast('Use MM:SS or seconds (e.g. 12:30)', 'error');
          updateRangeUI();
          return;
        }
        vaState[field] = Math.min(vaState.duration || parsed, Math.round(parsed * 10) / 10);
        updateRangeUI();
      };
      el.addEventListener('change', apply);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          el.blur();
        }
      });
    };
    bindCustomTimeInput('va-in-input', 'inPoint');
    bindCustomTimeInput('va-out-input', 'outPoint');

    $('va-btn-save-cut').addEventListener('click', saveNewCut);
    $('va-btn-clear-range')?.addEventListener('click', () => {
      vaState.inPoint = null;
      vaState.outPoint = null;
      updateRangeUI();
      toast('IN/OUT cleared', 'info');
    });

    $('va-zoom-out')?.addEventListener('click', () => {
      const steps = getTimelineZoomSteps();
      const prev = [...steps].reverse().find(s => s < vaState.timelineZoom);
      if (prev != null) setTimelineZoom(prev);
    });
    $('va-zoom-in')?.addEventListener('click', () => {
      const steps = getTimelineZoomSteps();
      const next = steps.find(s => s > vaState.timelineZoom);
      if (next != null) setTimelineZoom(next);
    });

    $('va-timeline-scroll')?.addEventListener('scroll', () => {
      if (vaState.timelineZoom <= 1 || tickScrollRaf) return;
      tickScrollRaf = requestAnimationFrame(() => {
        tickScrollRaf = 0;
        renderTimelineTicks();
      });
    }, { passive: true });

    const scrubFromEvent = (e) => {
      const track = $('va-timeline-track');
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      ctx.seekTo?.(pct * vaState.duration);
    };
    $('va-timeline-track').addEventListener('mousedown', (e) => {
      isDraggingTimeline = true;
      scrubFromEvent(e);
    });

    const onMouseMove = (e) => {
      if (isDraggingTimeline) scrubFromEvent(e);
    };
    const onMouseUp = () => {
      isDraggingTimeline = false;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    $('va-btn-loop').addEventListener('click', () => {
      vaState.loopClip = !vaState.loopClip;
      const btn = $('va-btn-loop');
      btn.setAttribute('aria-pressed', String(vaState.loopClip));
      btn.className = vaState.loopClip
        ? 'h-6 px-2 rounded-md bg-amber-court/15 border border-amber-court/40 text-[11px] font-medium text-amber-court transition-colors'
        : 'h-6 px-2 rounded-md bg-surface border border-border-subtle text-[11px] text-slate-400 hover:text-slate-100 transition-colors';
      toast(vaState.loopClip ? 'Loop Clip enabled' : 'Loop Clip disabled', 'info');
    });

    $('va-btn-autoplay').addEventListener('click', () => {
      vaState.autoPlayList = !vaState.autoPlayList;
      $('va-btn-autoplay').setAttribute('aria-pressed', String(vaState.autoPlayList));
      $('va-autoplay-track').className = vaState.autoPlayList
        ? 'relative inline-flex h-4 w-7 items-center rounded-full bg-amber-court transition-colors'
        : 'relative inline-flex h-4 w-7 items-center rounded-full bg-slate-700 transition-colors';
      $('va-autoplay-thumb').className = vaState.autoPlayList
        ? 'inline-block h-3 w-3 transform rounded-full bg-white translate-x-3.5 transition-transform'
        : 'inline-block h-3 w-3 transform rounded-full bg-white translate-x-0.5 transition-transform';
      toast(vaState.autoPlayList ? 'Auto-Play List enabled' : 'Auto-Play List disabled', 'info');
    });

    $('va-filter-tag').addEventListener('change', (e) => {
      vaState.filterTag = e.target.value;
      renderCutList();
    });
    $('va-filter-jersey').addEventListener('input', (e) => {
      vaState.filterJersey = e.target.value;
      renderCutList();
    });
    $('va-select-all').addEventListener('change', (e) => {
      const checked = e.target.checked;
      const visibleIds = new Set(getFilteredCuts().map(c => c.id));
      setCuts(getCuts().map(c => (visibleIds.has(c.id) ? { ...c, selected: checked } : c)));
      persistLocal();
      renderCutList();
    });

    $('va-cut-list').addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        e.stopPropagation();
        const { action, id } = actionEl.dataset;
        if (action === 'toggle-check') {
          setCuts(getCuts().map(c => (c.id === id ? { ...c, selected: actionEl.checked } : c)));
          persistLocal();
          renderCutList();
        } else if (action === 'play') {
          ctx.playCut?.(id);
        } else if (action === 'send-board') {
          const cut = getCuts().find(c => c.id === id);
          const result = buildBoardPlayFromCut({
            cut,
            annotations: getAnnotations(),
            calibration: ctx.getCalibration?.() || null,
          });
          if (!result.ok) {
            toast(result.reason, 'warning');
          } else {
            toast(`Sending "${result.play.name}" (${result.play.frames.length} parts) to Board…`, 'success');
            sendPlayToBoard(result.play);
          }
        } else if (action === 'jump-ann') {
          const annId = actionEl.dataset.annId;
          const ann = getAnnotations().find(a => a.id === annId);
          if (ann) {
            vaState.activeClipId = id;
            vaState.selectedAnnId = ann.id;
            ctx.seekTo?.(Number(ann.startTime) || 0);
            const cut = getCuts().find(c => c.id === id);
            if (cut) updateActiveClipChip(cut);
            ctx.updateAnnotateToolbarUI?.();
            renderCutList();
            ctx.renderTelestratorOverlay?.();
          }
        } else if (action === 'del-ann') {
          const annId = actionEl.dataset.annId;
          if (annId) {
            setAnnotations(getAnnotations().filter(a => a.id !== annId));
            if (vaState.selectedAnnId === annId) vaState.selectedAnnId = null;
            ctx.clearFreezeHold?.();
            persistLocal();
            ctx.updateAnnotateToolbarUI?.();
            renderCutList();
            ctx.renderTelestratorOverlay?.();
            toast('Annotation deleted', 'info');
          }
        } else if (action === 'edit') {
          const cut = getCuts().find(c => c.id === id);
          if (!cut) return;
          $('va-edit-id').value = cut.id;
          $('va-edit-jersey').value = !cut.jersey || cut.jersey === '-' ? '' : cut.jersey;
          $('va-edit-tag').value = cut.tag;
          $('va-edit-note').value = cut.note;
          $('va-edit-modal').classList.remove('hidden');
        } else if (action === 'delete') {
          setCuts(getCuts().filter(c => c.id !== id));
          if (vaState.activeClipId === id) {
            vaState.activeClipId = null;
            updateActiveClipChip(null);
          }
          persistLocal();
          renderCutList();
          renderTimelineMarkers();
          toast('Cut deleted', 'info');
        }
        return;
      }
      const card = e.target.closest('.va-cut-card');
      if (card?.dataset.id) ctx.playCut?.(card.dataset.id);
    });

    $('va-btn-close-edit').addEventListener('click', closeEditModal);
    $('va-btn-cancel-edit').addEventListener('click', closeEditModal);
    $('va-edit-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('va-edit-id').value;
      const next = getCuts().map(c => (c.id === id
        ? {
            ...c,
            jersey: $('va-edit-jersey').value.trim() || '-',
            tag: $('va-edit-tag').value,
            note: $('va-edit-note').value.trim(),
          }
        : c));
      setCuts(next);
      persistLocal();
      renderCutList();
      renderTimelineMarkers();
      closeEditModal();
      toast('Cut updated', 'success');
    });

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }

  return {
    isDraggingTimeline: () => isDraggingTimeline,
    updateTimeUI,
    updateRangeUI,
    updateActiveClipChip,
    highlightActiveCutByTime,
    setTimelineZoom,
    renderTimelineTicks,
    renderTimelineMarkers,
    renderCutList,
    saveNewCut,
    closeEditModal,
    bindEvents,
  };
}
