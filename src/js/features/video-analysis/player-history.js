import { iconClock, iconPlay, iconTrash } from '../../../shared/ui/icons.js';
import { escapeHtml } from '../../../shared/ui/ui.js';
import { fmtTime, formatHistoryDate } from './constants.js';

export function renderHistoryView(vaState, $) {
  const listEl = $('va-history-list');
  const countEl = $('va-history-count');
  const entries = Object.values(vaState.history || {}).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
  );
  if (countEl) countEl.textContent = String(entries.length);

  if (!entries.length) {
    listEl.innerHTML = `
      <div class="col-span-full py-12 text-center space-y-2">
        <div class="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-elevated border border-border-subtle text-slate-400">
          ${iconClock(18)}
        </div>
        <p class="text-xs font-medium text-slate-200">No analyzed videos yet</p>
        <p class="text-[11px] text-slate-400">Load a YouTube link or local video file to start building your history.</p>
      </div>`;
    return;
  }

  listEl.innerHTML = entries
    .map((entry) => {
      const cuts = vaState.cutsByVideo[entry.videoKey] || [];
      const totalSec = cuts.reduce((acc, c) => acc + Math.max(0, (c.end || 0) - (c.start || 0)), 0);
      const isYt = entry.sourceType === 'youtube';
      const badgeCls = isYt
        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
        : 'bg-sky-500/15 text-sky-300 border-sky-500/30';
      const badgeLabel = isYt ? 'YouTube' : 'Local File';
      const sizeText = !isYt && entry.fileSize ? ` · ${(entry.fileSize / (1024 * 1024)).toFixed(1)} MB` : '';
      return `
        <article class="rounded-xl bg-surface/80 border border-border-subtle p-3.5 flex flex-col justify-between gap-3">
          <div class="space-y-1.5 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-medium ${badgeCls}">
                ${badgeLabel}
              </span>
              <span class="text-[10px] font-mono text-slate-400">${escapeHtml(formatHistoryDate(entry.updatedAt))}</span>
            </div>
            <h3 class="text-xs font-semibold text-slate-100 truncate" title="${escapeHtml(entry.title || entry.videoKey)}">
              ${escapeHtml(entry.title || entry.videoKey)}
            </h3>
            <p class="text-[11px] font-mono text-slate-400">
              ${cuts.length} clip${cuts.length === 1 ? '' : 's'} · ${fmtTime(totalSec)}${sizeText}
            </p>
          </div>
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
            <button
              type="button"
              data-history-action="delete"
              data-key="${escapeHtml(entry.videoKey)}"
              class="h-7 px-2.5 rounded-md bg-elevated hover:bg-rose-500/20 border border-border-subtle text-[11px] font-medium text-slate-300 hover:text-rose-300 transition-colors inline-flex items-center gap-1"
            >
              ${iconTrash(12)}
              <span>Delete</span>
            </button>
            <button
              type="button"
              data-history-action="open"
              data-key="${escapeHtml(entry.videoKey)}"
              class="h-7 px-3 rounded-md bg-amber-court hover:bg-amber-400 text-[11px] font-semibold text-slate-950 transition-colors inline-flex items-center gap-1"
            >
              ${iconPlay(12)}
              <span>Open</span>
            </button>
          </div>
        </article>`;
    })
    .join('');
}
