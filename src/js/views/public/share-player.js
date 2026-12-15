import { escapeHtml, toast, uiButton } from '../../core/ui.js';
import {
  renderPlayerStatsBodyHtml,
  downloadElementAsJpg,
} from '../../services/player-report.js';

function ensureShareContainer() {
  let root = document.getElementById('share-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'share-root';
    root.className = 'min-h-screen bg-surface px-3.5 py-5 flex justify-center items-start';
    document.body.appendChild(root);
  }
  return root;
}

export async function renderSharedPlayerReport(token) {
  const root = ensureShareContainer();
  root.innerHTML = `
    <div class="w-full max-w-[640px] bg-card border border-subtle rounded-[14px] p-7 text-center text-slate-400">
      Loading player report…
    </div>`;

  try {
    const res = await fetch(`/api/player-report?token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
    });
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload?.error || 'Player report is unavailable');
    }

    const { player, filters, entries: rawEntries } = payload;
    const entries = (rawEntries || []).map(e => ({
      m: {
        id: e.matchId,
        date: e.date,
        created_at: e.date,
        competition: e.competition,
      },
      team: e.team,
      row: e.row,
    }));

    const pYears = filters?.years || [];
    const pComps = filters?.competitions || [];
    const pTeams = filters?.teams || [];
    const subtitleParts = [
      player.position || '',
      pTeams.length ? pTeams.join(', ') : '',
    ].filter(Boolean);

    root.innerHTML = `
      <div id="share-report-card" class="w-full max-w-[640px] bg-card border border-subtle rounded-[14px] p-5.5 shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
        <div class="flex justify-between items-start gap-3 mb-3.5">
          <div>
            <div class="text-lg font-extrabold text-white leading-tight">${escapeHtml(player.name)} — Stats</div>
            <div class="text-xs text-slate-400 mt-0.5">${escapeHtml(subtitleParts.join(' · '))}</div>
          </div>
          ${uiButton({ label: 'Download JPG', variant: 'secondary', size: 'sm', className: 'whitespace-nowrap shrink-0', attrs: 'id="share-download-jpg-btn" data-export-ignore="true"' })}
        </div>

        <div class="flex items-center gap-2 mb-3.5 flex-wrap">
          <select class="form-select w-auto min-w-[105px] text-[13px]" id="share-year-sel">
            <option value="">All Years</option>
            ${pYears.map(y => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('')}
          </select>
          <select class="form-select w-auto min-w-[170px] text-[13px]" id="share-comp-sel">
            <option value="">All Competitions</option>
            ${pComps.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
          </select>
          <select class="form-select w-auto min-w-[160px] text-[13px]" id="share-team-sel">
            <option value="">All Teams</option>
            ${pTeams.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
          </select>
        </div>

        <div id="share-stats-body">${renderPlayerStatsBodyHtml(entries, '', '', '')}</div>

        <div class="flex justify-between items-center mt-3.5 pt-2.5 border-t border-subtle text-[11px] text-slate-400">
          <span>Powered by Your Stats</span>
          <span>Live Player Report</span>
        </div>
      </div>`;

    document.title = `${player.name} — Player Stats`;

    const yearSel = document.getElementById('share-year-sel');
    const compSel = document.getElementById('share-comp-sel');
    const teamSel = document.getElementById('share-team-sel');
    const bodyEl = document.getElementById('share-stats-body');

    const refresh = () => {
      bodyEl.innerHTML = renderPlayerStatsBodyHtml(
        entries,
        compSel?.value || '',
        teamSel?.value || '',
        yearSel?.value || '',
      );
    };
    yearSel?.addEventListener('change', refresh);
    compSel?.addEventListener('change', refresh);
    teamSel?.addEventListener('change', refresh);

    const jpgBtn = document.getElementById('share-download-jpg-btn');
    jpgBtn?.addEventListener('click', async () => {
      const card = document.getElementById('share-report-card');
      const prevText = jpgBtn.textContent;
      jpgBtn.disabled = true;
      jpgBtn.textContent = 'Generating…';
      try {
        const scope = [yearSel?.value, compSel?.value, teamSel?.value].filter(Boolean).join('_');
        await downloadElementAsJpg(card, player.name, scope);
        toast('JPG downloaded!', 'success');
      } catch (err) {
        console.error('[Share] JPG export error:', err);
        toast('Failed to generate JPG', 'error');
      } finally {
        jpgBtn.disabled = false;
        jpgBtn.textContent = prevText;
      }
    });
  } catch (err) {
    root.innerHTML = `
      <div class="w-full max-w-[480px] bg-card border border-subtle rounded-[14px] p-7 text-center">
        <div class="text-base font-bold text-white mb-1.5">Player Report Not Available</div>
        <div class="text-[13px] text-slate-400">${escapeHtml(err.message || 'This share link may be disabled or invalid.')}</div>
      </div>`;
  }
}
