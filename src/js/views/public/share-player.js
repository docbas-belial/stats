import { escapeHtml, toast } from '../../core/ui.js';
import {
  renderPlayerStatsBodyHtml,
  downloadElementAsJpg,
} from '../../services/player-report.js';

function ensureShareContainer() {
  let root = document.getElementById('share-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'share-root';
    root.style.cssText = 'min-height:100vh;background:var(--bg-base);padding:20px 14px;display:flex;justify-content:center;align-items:flex-start';
    document.body.appendChild(root);
  }
  return root;
}

export async function renderSharedPlayerReport(token) {
  const root = ensureShareContainer();
  root.innerHTML = `
    <div style="width:100%;max-width:640px;background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:28px;text-align:center;color:var(--text-muted)">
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
      player.number != null ? `#${player.number}` : '',
      pTeams.length ? pTeams.join(', ') : '',
    ].filter(Boolean);

    root.innerHTML = `
      <div id="share-report-card" style="width:100%;max-width:640px;background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:22px;box-shadow:0 16px 40px rgba(0,0,0,.35)">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px">
          <div>
            <div style="font-size:18px;font-weight:800;color:var(--text-primary);line-height:1.25">${escapeHtml(player.name)} — Stats</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:3px">${escapeHtml(subtitleParts.join(' · '))}</div>
          </div>
          <button type="button" id="share-download-jpg-btn" data-export-ignore="true" class="btn btn-secondary btn-sm" style="white-space:nowrap;flex-shrink:0">
            Download JPG
          </button>
        </div>

        <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;flex-wrap:wrap">
          <select class="form-select" id="share-year-sel" style="width:auto;min-width:105px;font-size:13px">
            <option value="">All Years</option>
            ${pYears.map(y => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('')}
          </select>
          <select class="form-select" id="share-comp-sel" style="width:auto;min-width:170px;font-size:13px">
            <option value="">All Competitions</option>
            ${pComps.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
          </select>
          <select class="form-select" id="share-team-sel" style="width:auto;min-width:160px;font-size:13px">
            <option value="">All Teams</option>
            ${pTeams.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
          </select>
        </div>

        <div id="share-stats-body">${renderPlayerStatsBodyHtml(entries, '', '', '')}</div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding-top:10px;border-top:1px solid var(--border);font-size:11px;color:var(--text-muted)">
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
      <div style="width:100%;max-width:480px;background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:28px;text-align:center">
        <div style="font-size:16px;font-weight:700;color:var(--text-primary);margin-bottom:6px">Player Report Not Available</div>
        <div style="font-size:13px;color:var(--text-muted)">${escapeHtml(err.message || 'This share link may be disabled or invalid.')}</div>
      </div>`;
  }
}
