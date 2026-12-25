import { iconCalendar, iconPlus, iconTrash } from '../../shared/ui/icons.js';
import { UI_FIELD_CLS, UI_FORM_GROUP_CLS, UI_FORM_ROW_CLS, UI_LABEL_CLS, uiButton } from '../../shared/ui/ui.js';

// ============================================================
// SEASONS
// ============================================================
async function renderSeasons() {
  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');
  if (actionsEl) actionsEl.innerHTML = '';
  const seasons = await txGetAll('seasons');
  seasons.sort((a,b) => b.start_year - a.start_year);

  // Count matches per season
  const allMatches = await txGetAll('matches');
  const matchCount = {};
  for (const m of allMatches) {
    if (m.season_id) matchCount[m.season_id] = (matchCount[m.season_id] || 0) + 1;
  }

  content.innerHTML = `<div class="mb-4 flex items-center justify-between gap-3">
    <h1 class="text-lg font-extrabold text-white tracking-tight">Seasons</h1>
    ${uiButton({ label: 'Add Season', icon: iconPlus(14), variant: 'primary', size: 'sm', onclick: 'showSeasonModal()' })}
  </div>` + (seasons.length ? `
  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
    ${seasons.map(s => {
      const mc = matchCount[s.id] || 0;
      const wins = allMatches.filter(m => m.season_id === s.id && m.home_score != null && m.home_score > m.away_score).length;
      const losses = allMatches.filter(m => m.season_id === s.id && m.home_score != null && m.home_score < m.away_score).length;
      return `
      <div class="rounded-2xl border border-border-subtle bg-card p-5 shadow-sm">
        <div class="flex justify-between items-start gap-2 mb-2">
          <div class="text-base font-bold text-white">${s.name}</div>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${s.is_current ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-elevated text-slate-400 border border-border-subtle'}">${s.is_current ? 'Current' : s.status || 'Past'}</span>
        </div>
        <div class="text-slate-400 text-xs mb-1 font-mono tabular-nums">${s.start_year || '?'}–${s.end_year || '?'}</div>
        ${s.description ? `<div class="text-slate-400 text-xs mb-1">${s.description}</div>` : ''}
        <div class="flex gap-3 text-xs mb-3 tabular-nums">
          <span class="text-slate-300">${mc} match${mc !== 1 ? 'es' : ''}</span>
          ${mc > 0 ? `<span class="text-emerald-400 font-semibold">${wins}W</span><span class="text-rose-400 font-semibold">${losses}L</span>` : ''}
        </div>
        <div class="flex gap-1.5 flex-wrap">
          ${uiButton({ label: 'Edit', variant: 'secondary', size: 'sm', onclick: `showSeasonModal('${s.id}')` })}
          ${!s.is_current ? uiButton({ label: 'Set Current', variant: 'success', size: 'sm', onclick: `setCurrentSeason('${s.id}')` }) : ''}
          <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer bg-red-600/90 hover:bg-red-500 text-white border border-transparent px-2.5 py-1 text-xs gap-1.5 rounded-md" onclick="deleteSeason('${s.id}','${s.name.replace(/'/g, "\\'")}',${mc})">${iconTrash(14)}<span>Delete</span></button>
        </div>
      </div>`;
    }).join('')}
  </div>` : `
  <section class="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
    <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
      ${iconCalendar(24)}
    </div>
    <div class="text-base font-extrabold text-white">No seasons yet</div>
    <div class="text-xs text-slate-400 mt-1">Create your first season to organize matches.</div>
    ${uiButton({ label: 'Add Season', icon: iconPlus(14), variant: 'primary', className: 'mt-3', onclick: 'showSeasonModal()' })}
  </section>`);
}

async function showSeasonModal(id = null) {
  let s = id ? await txGet('seasons', id) : null;
  showModal(`${id ? 'Edit' : 'Add'} Season`, `
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Season Name *</label>
      <input class="${UI_FIELD_CLS}" id="s-name" value="${s?.name||''}" placeholder="e.g. 2024/2025"></div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Start Year</label>
        <input class="${UI_FIELD_CLS}" id="s-start" type="number" value="${s?.start_year||new Date().getFullYear()}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">End Year</label>
        <input class="${UI_FIELD_CLS}" id="s-end" type="number" value="${s?.end_year||''}"></div>
    </div>
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Description</label>
      <input class="${UI_FIELD_CLS}" id="s-desc" value="${s?.description||''}" placeholder="Optional"></div>
    <div class="${UI_FORM_GROUP_CLS} flex items-center gap-2">
      <input type="checkbox" id="s-current" ${s?.is_current?'checked':''}>
      <label class="${UI_LABEL_CLS} !mb-0" for="s-current">Mark as current season</label>
    </div>
  `, async () => {
    const name = document.getElementById('s-name').value.trim();
    if (!name) { toast('Season name required', 'error'); return false; }
    const isCurrent = document.getElementById('s-current').checked;
    if (isCurrent) {
      const all = await txGetAll('seasons');
      for (const s2 of all) { if (s2.id !== id) { s2.is_current = false; await txPut('seasons', s2); } }
    }
    await txPut('seasons', {
      id: id || uuid(), name,
      start_year: parseInt(document.getElementById('s-start').value) || null,
      end_year:   parseInt(document.getElementById('s-end').value)   || null,
      description: document.getElementById('s-desc').value,
      is_current: isCurrent,
      created_at: s?.created_at || now(),
      updated_at: now(),
    });
    toast(`Season ${id ? 'updated' : 'created'}`, 'success');
    closeModal();
    await renderSeasons();
  });
}

async function setCurrentSeason(id) {
  const all = await txGetAll('seasons');
  for (const s of all) { s.is_current = (s.id === id); await txPut('seasons', s); }
  toast('Current season updated', 'success');
  await renderSeasons();
}

async function deleteSeason(id, name, matchCount) {
  const hasMatches = matchCount > 0;
  const confirmMsg = hasMatches
    ? `Delete season "${name}"?\n\nWarning: This season has ${matchCount} matches. Those matches will NOT be deleted — only the season link will be removed (season_id -> null).\n\nContinue?`
    : `Delete season "${name}"? This action cannot be undone.`;

  if (!confirm(confirmMsg)) return;

  // Unlink matches from this season (don't delete the match data)
  if (hasMatches) {
    const matches = await txGetAll('matches', 'season_id', id);
    for (const m of matches) {
      m.season_id = null;
      m.updated_at = now();
      await txPut('matches', m);
    }
  }

  await txDelete('seasons', id);
  await audit('season', id, 'delete', { name, match_count: matchCount });
  toast(`Season "${name}" deleted${hasMatches ? ` (${matchCount} matches unlinked)` : ''}`, 'success');
  await renderSeasons();
}


Object.assign(window, {
  renderSeasons,
  showSeasonModal,
  setCurrentSeason,
  deleteSeason,
});
export { renderSeasons };
