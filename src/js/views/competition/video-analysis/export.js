// ============================================================
// VIDEO ANALYSIS — EXPORT & BACKUP CONTROLLER
// ============================================================
import { toast } from '../../../core/ui.js';
import { exportLocalMp4Clips } from '../../../services/video-export.js';
import { buildExportScript, fmtTime } from './constants.js';

/** Create export modal, PowerShell script, local MP4, and JSON backup controller. */
export function createExportController(ctx) {
  const { $, state: vaState, getCuts, setCuts, getAnnotations, setAnnotations, persistLocal } = ctx;

  function updateExportUI() {
    const cuts = getCuts();
    const selected = cuts.filter(c => c.selected);
    const totalSec = selected.reduce((acc, c) => acc + Math.max(0, c.end - c.start), 0);
    const mbPerSec = vaState.exportRes === '1080p' ? 1.25 : 0.625;
    const estMb = selected.length ? Math.max(1, Math.round(totalSec * mbPerSec)) : 0;
    $('va-export-summary').textContent = `${selected.length} of ${cuts.length} selected · Total ${fmtTime(totalSec)} · Est. ~${estMb} MB`;

    $('va-res-720').className = vaState.exportRes === '720p'
      ? 'h-8 rounded text-xs font-mono font-semibold bg-amber-court text-slate-950 transition-colors'
      : 'h-8 rounded text-xs font-mono font-medium text-slate-400 hover:text-slate-100 transition-colors';
    $('va-res-1080').className = vaState.exportRes === '1080p'
      ? 'h-8 rounded text-xs font-mono font-semibold bg-amber-court text-slate-950 transition-colors'
      : 'h-8 rounded text-xs font-mono font-medium text-slate-400 hover:text-slate-100 transition-colors';

    $('va-mode-merge').className = vaState.exportMode === 'merge'
      ? 'h-8 rounded text-xs font-medium bg-elevated text-slate-100 transition-colors'
      : 'h-8 rounded text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors';
    $('va-mode-split').className = vaState.exportMode === 'split'
      ? 'h-8 rounded text-xs font-medium bg-elevated text-slate-100 transition-colors'
      : 'h-8 rounded text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors';

    $('va-script-output').textContent = buildExportScript({
      youtubeUrl: vaState.youtubeUrl,
      selectedCuts: selected,
      exportRes: vaState.exportRes,
      exportMode: vaState.exportMode,
    });
    const allAnnotations = getAnnotations();
    const hasSelectedAnnotations = selected.some(c =>
      allAnnotations.some(a => (Number(a.startTime) || 0) <= c.end && (Number(a.endTime) || a.startTime || 0) >= c.start),
    );
    $('va-script-ann-note')?.classList.toggle('hidden', !hasSelectedAnnotations);
  }

  function downloadJsonBackup() {
    const selected = getCuts().filter(c => c.selected);
    if (!selected.length) {
      toast('Select at least one cut to export.', 'error');
      return;
    }
    persistLocal();
    const allAnnotations = getAnnotations();
    const matchingAnnotations = allAnnotations.filter((ann) =>
      selected.some(c => (Number(ann.startTime) || 0) <= c.end && (Number(ann.endTime) || 0) >= c.start),
    );
    const payload = {
      app: 'Your Stats — Video Analysis',
      exportedAt: new Date().toISOString(),
      youtubeUrl: vaState.youtubeUrl,
      cuts: selected,
      annotations: matchingAnnotations,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yourstats-cuts-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Downloaded ${selected.length} selected cut${selected.length > 1 ? 's' : ''} (.json)`, 'success');
  }

  const switchExportTab = (tab) => {
    document.querySelectorAll('.va-export-tab').forEach((b) => {
      b.className = b.dataset.vaTab === tab
        ? 'va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-amber-court text-slate-100 whitespace-nowrap flex items-center gap-1.5'
        : 'va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-transparent text-slate-400 hover:text-slate-200 whitespace-nowrap flex items-center gap-1.5';
    });
    $('va-panel-script').classList.toggle('hidden', tab !== 'script');
    $('va-panel-local').classList.toggle('hidden', tab !== 'local');
    $('va-panel-json').classList.toggle('hidden', tab !== 'json');
  };

  const openExportModal = () => {
    updateExportUI();
    if (vaState.localFile) {
      const mb = (vaState.localFile.size / (1024 * 1024)).toFixed(1);
      $('va-local-mp4-status').textContent = `Ready: ${vaState.localFile.name} (${mb} MB)`;
      $('va-btn-render-mp4').disabled = vaState.isExportingMp4;
      switchExportTab('local');
    } else {
      switchExportTab('script');
    }
    $('va-export-modal').classList.remove('hidden');
  };

  const closeExportModal = () => $('va-export-modal').classList.add('hidden');

  function bindEvents() {
    $('va-btn-export-top').addEventListener('click', openExportModal);
    $('va-btn-export-footer').addEventListener('click', openExportModal);
    $('va-btn-close-export').addEventListener('click', closeExportModal);
    $('va-btn-save-json').addEventListener('click', downloadJsonBackup);
    $('va-btn-download-json').addEventListener('click', downloadJsonBackup);

    $('va-res-720').addEventListener('click', () => {
      vaState.exportRes = '720p';
      persistLocal();
      updateExportUI();
    });
    $('va-res-1080').addEventListener('click', () => {
      vaState.exportRes = '1080p';
      persistLocal();
      updateExportUI();
    });
    $('va-mode-merge').addEventListener('click', () => {
      vaState.exportMode = 'merge';
      persistLocal();
      updateExportUI();
    });
    $('va-mode-split').addEventListener('click', () => {
      vaState.exportMode = 'split';
      persistLocal();
      updateExportUI();
    });

    document.querySelectorAll('.va-export-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchExportTab(btn.dataset.vaTab));
    });

    $('va-btn-copy-script').addEventListener('click', async () => {
      const text = $('va-script-output').textContent || '';
      try {
        await navigator.clipboard.writeText(text);
        toast('PowerShell script copied', 'success');
      } catch {
        toast('Could not copy script to clipboard.', 'error');
      }
    });

    $('va-btn-download-ps1').addEventListener('click', () => {
      const text = $('va-script-output').textContent || '';
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `yourstats-export-${vaState.exportRes}-60fps.ps1`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Downloaded PowerShell export script (.ps1)', 'success');
    });

    $('va-local-mp4').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) ctx.loadLocalVideoFile?.(file);
    });

    $('va-btn-render-mp4').addEventListener('click', async () => {
      if (vaState.isExportingMp4) return;
      if (!vaState.localFile) {
        toast('Please choose a local video file first.', 'error');
        return;
      }
      const selectedCuts = getCuts().filter(c => c.selected);
      if (!selectedCuts.length) {
        toast('Select at least one cut to export.', 'error');
        return;
      }

      vaState.isExportingMp4 = true;
      $('va-btn-render-mp4').disabled = true;
      $('va-render-progress-wrap').classList.remove('hidden');
      const barEl = $('va-render-progress-bar');
      const textEl = $('va-render-progress-text');

      try {
        const outputs = await exportLocalMp4Clips({
          file: vaState.localFile,
          cuts: selectedCuts,
          annotations: getAnnotations(),
          exportRes: vaState.exportRes,
          exportMode: vaState.exportMode,
          onProgress: ({ message, percent, rawProgress }) => {
            if (typeof percent === 'number') barEl.style.width = `${percent}%`;
            if (message) textEl.textContent = message;
            else if (typeof rawProgress === 'number') {
              textEl.textContent = `Encoding… ${Math.round(rawProgress * 100)}%`;
            }
          },
        });

        for (let i = 0; i < outputs.length; i++) {
          const item = outputs[i];
          const dlUrl = URL.createObjectURL(item.blob);
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = item.filename;
          a.click();
          setTimeout(() => URL.revokeObjectURL(dlUrl), 10000);
          if (i < outputs.length - 1) {
            await new Promise(resolve => setTimeout(resolve, 250));
          }
        }
        toast(`Exported ${outputs.length} MP4 file${outputs.length > 1 ? 's' : ''}`, 'success');
      } catch (err) {
        textEl.textContent = `Export failed: ${err?.message || 'Unknown error'}`;
        toast(err?.message || 'MP4 export failed.', 'error');
      } finally {
        vaState.isExportingMp4 = false;
        $('va-btn-render-mp4').disabled = !vaState.localFile;
      }
    });

    $('va-import-json').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          if (Array.isArray(data.cuts)) {
            setCuts(data.cuts);
            if (Array.isArray(data.annotations)) {
              setAnnotations(data.annotations);
            }
            persistLocal();
            ctx.renderCutList?.();
            ctx.renderTimelineMarkers?.();
            ctx.renderTelestratorOverlay?.();
            updateExportUI();
            toast(`Imported ${data.cuts.length} cuts`, 'success');
          } else {
            toast('Invalid JSON backup format.', 'error');
          }
        } catch {
          toast('Failed to read JSON file.', 'error');
        }
      };
      reader.readAsText(file);
    });
  }

  return {
    updateExportUI,
    closeExportModal,
    bindEvents,
  };
}
