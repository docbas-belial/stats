import { loadMatchMetaMap } from '../../../shared/utils/match-utils.js';
import { renderReportStage, exportReportStage, ensureReportStyles } from '../tab-export/index.js';
import { formatGenderLabel, normalizeGenderForLevel } from '../../../shared/config/constants.js';
import { getFacetedFilterOptions, pruneScopeForTeam, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { getGlobalFilterScope, resetGlobalFilterScope, updateGlobalFilterScope } from '../../../shared/ui/active-team.js';
import { iconDownload, iconReset } from '../../../shared/ui/icons.js';
import { buildVrcReport, vrcSections, vrcYear } from './vrc-builder.js';
import {
  downloadFile,
  exportAllJSON,
  exportEventsCSV,
  exportMatchesCSV,
  exportPlayersCSV,
  exportSeasonStatsCSV,
  renderBackupTabHtml,
} from './csv-backup.js';

let _reportsSubtab = 'visual';
let _vrcSection = 'Team Overview';
let _vrcFormat = 'png';
let _vrcBoxMode = 'Total';
let _vrcCourtMode = 'dots';
let _vrcFilters = { year: '', competition: '', level: '', ageGroup: '', gender: '', team: '' };
let _vrcData = null;
let _vrcDataRev = -1;

function getVrcFacetRows(data = _vrcData) {
  if (!data?.completed) return [];
  return data.completed.flatMap(match => {
    const meta = data.metaByMatch[match.id] || {};
    const base = {
      year: vrcYear(match, meta),
      competition: meta.competition || match.competition || '',
      level: meta.level || match.level || '',
      ageGroup: meta.ageGroup || '',
      gender: meta.gender || '',
    };
    return [...new Set([match.home_team, match.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
}

const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

async function loadVisualReportData() {
  const [matches, players, rosters, pmsList, teamStatsList] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    txGetAll('team_match_stats'),
  ]);
  const completed = matches.filter(match => match.status === 'completed' || match.status === 'archived');
  const { gsMap: gsByMatch, metaByMatch } = await loadMatchMetaMap(completed, getSetting);
  const gsIdByMatchId = Object.fromEntries(completed.map(match => [match.id, gsByMatch[match.id]?.gsMatchId]).filter(([, id]) => id));
  _vrcData = { completed, allMatches: matches, players, rosters, pmsList, teamStatsList, gsByMatch, gsIdByMatchId, metaByMatch, defaultTeamName: await getSetting('team_name', 'My Team') };
  _vrcDataRev = typeof window !== 'undefined' && typeof window.getDbRevision === 'function' ? window.getDbRevision() : -1;
}

function renderVisualReportView() {
  const data = _vrcData;
  const select = (field, label, options, allLabel = `All ${label}s`, display = value => value, locked = false) => `
    <label class="flex flex-col gap-1">
      <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">${label}</span>
      <select data-vrc-filter="${field}" ${locked ? 'disabled title="Fixed level for the selected team"' : ''} class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand disabled:cursor-not-allowed disabled:opacity-75">
        ${locked ? '' : `<option value="">${allLabel}</option>`}
        ${options.map(value => `<option value="${safe(value)}" ${_vrcFilters[field] === value ? 'selected' : ''}>${safe(display(value))}</option>`).join('')}
      </select>
    </label>
  `;

  if (_vrcFilters.level !== 'Club') _vrcFilters.ageGroup = '';
  const facetRows = getVrcFacetRows(data);
  const facets = getFacetedFilterOptions(facetRows, {
    year: _vrcFilters.year,
    competition: _vrcFilters.competition,
    level: _vrcFilters.level,
    ageGroup: _vrcFilters.level === 'Club' ? _vrcFilters.ageGroup : '',
    gender: _vrcFilters.gender,
    team: _vrcFilters.team,
  });
  _vrcFilters.level = resolveAutoLevel(_vrcFilters.team, _vrcFilters.level, facets.level);
  const available = {
    year: facets.year.sort((a, b) => b.localeCompare(a)),
    competition: facets.competition.sort((a, b) => a.localeCompare(b)),
    level: facets.level,
    ageGroup: sortAgeGroups(facets.ageGroup),
    gender: facets.gender,
    team: facets.team.sort((a, b) => a.localeCompare(b)),
  };
  if (_vrcFilters.year && !available.year.includes(_vrcFilters.year)) _vrcFilters.year = '';
  if (_vrcFilters.competition && !available.competition.includes(_vrcFilters.competition)) _vrcFilters.competition = '';
  if (_vrcFilters.level && !available.level.includes(_vrcFilters.level)) _vrcFilters.level = '';
  if (_vrcFilters.level !== 'Club') _vrcFilters.ageGroup = '';
  if (_vrcFilters.level === 'Club' && _vrcFilters.ageGroup && !available.ageGroup.includes(_vrcFilters.ageGroup)) _vrcFilters.ageGroup = '';
  if (_vrcFilters.gender && !available.gender.includes(_vrcFilters.gender)) _vrcFilters.gender = '';
  if (_vrcFilters.team && !available.team.includes(_vrcFilters.team)) _vrcFilters.team = '';

  const pill = (label, key, active) => `
    <button type="button" data-vrc-section="${key}" class="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${active ? 'border-blue-500/60 bg-brand text-white' : 'border-border-subtle bg-elevated text-slate-300 hover:border-slate-600 hover:text-white'}">${label}</button>
  `;
  const isLevelLocked = Boolean(_vrcFilters.team) && available.level.length === 1;
  const hasAnyFilter = Boolean(_vrcFilters.year || _vrcFilters.competition || _vrcFilters.level || _vrcFilters.ageGroup || _vrcFilters.gender || _vrcFilters.team);
  const gridColsClass = _vrcFilters.level === 'Club' ? 'lg:grid-cols-6' : 'lg:grid-cols-5';

  return `
    <section class="flex flex-col gap-5">
      <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Report Filters</span>
          ${hasAnyFilter ? `<button type="button" data-vrc-reset class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800">${iconReset(13)}<span>Reset</span></button>` : ''}
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 ${gridColsClass}">
          ${select('year', 'Year', available.year)}
          ${select('competition', 'Competition', available.competition)}
          ${select('level', 'Level', available.level, 'All Levels', value => value, isLevelLocked)}
          ${_vrcFilters.level === 'Club' ? select('ageGroup', 'Age Group', available.ageGroup, 'All U8–U18') : ''}
          ${select('gender', 'Gender', available.gender, 'All Genders', formatGenderLabel)}
          ${select('team', 'Team', available.team)}
        </div>
      </div>

      <div class="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div class="flex flex-wrap items-center gap-1.5">
          ${vrcSections.map(section => pill(section, section, _vrcSection === section)).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" data-vrc-format="png" class="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${_vrcFormat === 'png' ? 'border-blue-500/60 bg-brand/20 text-brand-light' : 'border-border-subtle bg-elevated text-slate-300 hover:border-slate-600 hover:text-white'}">PNG Export (Dark Card)</button>
            <button type="button" data-vrc-format="pdf" class="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${_vrcFormat === 'pdf' ? 'border-blue-500/60 bg-brand/20 text-brand-light' : 'border-border-subtle bg-elevated text-slate-300 hover:border-slate-600 hover:text-white'}">PDF Export (A4 Print Sheet)</button>
          </div>
          <button type="button" data-vrc-download class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500">
            ${iconDownload(14)}
            <span>${_vrcFormat === 'pdf' ? 'Print / Save PDF' : 'Export PNG'}</span>
          </button>
        </div>
      </div>

      <div id="ysVrcStage" class="w-full overflow-x-auto"></div>
    </section>
  `;
}

async function updateVrcStage(content) {
  const stage = content.querySelector('#ysVrcStage');
  if (!stage) return;
  if (!_vrcFilters.team) {
    stage.innerHTML = '<div class="rounded-2xl border border-border-subtle bg-surface px-5 py-10 text-center text-[13px] text-slate-400">Choose a team to preview its report cards.</div>';
    return;
  }
  const data = await buildVrcReport({
    vrcData: _vrcData,
    vrcFilters: _vrcFilters,
    vrcSection: _vrcSection,
    vrcBoxMode: _vrcBoxMode,
    vrcCourtMode: _vrcCourtMode,
  });
  renderReportStage(stage, _vrcSection, data, _vrcFormat);
}

function handleVrcChange(event) {
  const field = event.target.dataset.vrcFilter;
  if (!field) return;
  if (field === 'team') {
    _vrcFilters = pruneScopeForTeam(getVrcFacetRows(), _vrcFilters, event.target.value);
  } else {
    _vrcFilters[field] = event.target.value;
    if (field === 'level') {
      if (_vrcFilters.level !== 'Club') _vrcFilters.ageGroup = '';
      _vrcFilters.gender = normalizeGenderForLevel(_vrcFilters.level, _vrcFilters.gender);
    }
  }
  updateGlobalFilterScope(_vrcFilters);
  renderReports();
}

function handleVrcClick(event) {
  const target = event.target.closest('[data-report-tab],[data-vrc-section],[data-vrc-format],[data-vrc-download],[data-vrc-box],[data-vrc-court],[data-vrc-reset]');
  if (!target) return;
  if (target.dataset.vrcReset !== undefined) {
    _vrcFilters = resetGlobalFilterScope();
    renderReports();
    return;
  }
  if (target.dataset.reportTab) { _reportsSubtab = target.dataset.reportTab; renderReports(); return; }
  if (target.dataset.vrcSection) { _vrcSection = target.dataset.vrcSection; renderReports(); return; }
  if (target.dataset.vrcFormat) { _vrcFormat = target.dataset.vrcFormat; renderReports(); return; }
  if (target.dataset.vrcBox) { _vrcBoxMode = target.dataset.vrcBox; renderReports(); return; }
  if (target.dataset.vrcCourt) { _vrcCourtMode = target.dataset.vrcCourt; renderReports(); return; }
  const stage = document.getElementById('ysVrcStage');
  exportReportStage(stage, _vrcFormat);
}

let _activeReportsContainer = null;

/** @param {HTMLElement | null} [targetEl] */
export async function renderReports(targetEl = null) {
  ensureReportStyles();
  if (targetEl) _activeReportsContainer = targetEl;
  const content = (_activeReportsContainer && _activeReportsContainer.isConnected)
    ? _activeReportsContainer
    : document.getElementById('content');
  if (!content) return;
  const dbRev = typeof window !== 'undefined' && typeof window.getDbRevision === 'function' ? window.getDbRevision() : -1;
  if (!_vrcData || (dbRev >= 0 && _vrcDataRev !== dbRev)) await loadVisualReportData();
  let usedPrefill = false;
  try {
    const prefillRaw = sessionStorage.getItem('ys_vrc_prefill_v1');
    if (prefillRaw) {
      sessionStorage.removeItem('ys_vrc_prefill_v1');
      const prefill = JSON.parse(prefillRaw);
      if (prefill && typeof prefill === 'object') {
        _vrcFilters = {
          year: prefill.year || '',
          competition: prefill.competition || '',
          level: prefill.level || '',
          ageGroup: prefill.ageGroup || '',
          gender: prefill.gender || '',
          team: prefill.team || '',
        };
        if (prefill.section && vrcSections.includes(prefill.section)) {
          _vrcSection = prefill.section;
        }
        _reportsSubtab = 'visual';
        usedPrefill = true;
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  if (!usedPrefill) {
    _vrcFilters = getGlobalFilterScope();
  }
  const [seasons] = await Promise.all([txGetAll('seasons')]);
  const data = _vrcData;
  const backup = renderBackupTabHtml(data, seasons);
  content.innerHTML = `<div class="mb-5 flex flex-wrap gap-2"><button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center rounded-lg px-4 py-2 text-[13px] font-semibold transition ${_reportsSubtab === 'visual' ? 'bg-brand text-white' : 'border border-border-subtle bg-elevated text-slate-200 hover:border-slate-600 hover:bg-card'}" data-report-tab="visual">Visual Report Cards</button><button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center rounded-lg px-4 py-2 text-[13px] font-semibold transition ${_reportsSubtab === 'backup' ? 'bg-brand text-white' : 'border border-border-subtle bg-elevated text-slate-200 hover:border-slate-600 hover:bg-card'}" data-report-tab="backup">Backup &amp; Data Export</button></div>${_reportsSubtab === 'visual' ? renderVisualReportView() : backup}`;
  content.onchange = handleVrcChange;
  content.onclick = handleVrcClick;
  if (_reportsSubtab === 'visual') {
    await updateVrcStage(content);
  }
}

Object.assign(window, {
  renderReports,
  exportAllJSON,
  exportPlayersCSV,
  exportMatchesCSV,
  exportEventsCSV,
  exportSeasonStatsCSV,
  downloadFile,
});
