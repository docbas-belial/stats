import { state } from '../../../shared/config/state.js';
import { UI_FIELD_CLS, UI_FORM_GROUP_CLS, UI_FORM_ROW_CLS, UI_LABEL_CLS } from '../../../shared/ui/ui.js';
import { filterMatches } from './list.js';

let _renderMatchesHandler = null;

function _registerMatchesRenderer(fn) {
  _renderMatchesHandler = fn;
}

async function deleteMatch(matchId, opponent, date) {
  if (!confirm(`Delete the match vs ${opponent} (${date || '?'})?\n\nAll events, roster entries, and match stats will also be permanently deleted.\n\nContinue?`)) return;

  // Delete related records (game_events no longer stored)
  const [rosters] = await Promise.all([
    txGetAll('match_rosters', 'match_id', matchId),
  ]);
  for (const r of rosters) await txDelete('match_rosters', r.id);
  await txDelete('matches', matchId);
  await audit('match', matchId, 'delete', { opponent, date });

  toast(`Match vs ${opponent} deleted.`, 'success');

  window._allMatches = (window._allMatches || []).filter(m => m.id !== matchId);
  await filterMatches();
}

async function showNewMatchModal(id = null) {
  let m = id ? await txGet('matches', id) : null;
  const seasons = await txGetAll('seasons');
  const currentSeason = seasons.find(s => s.is_current);
  showModal(`${id ? 'Edit' : 'Schedule'} Match`, `
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Date & Time</label>
        <input class="${UI_FIELD_CLS}" id="m-date" type="datetime-local" value="${m?.date?.slice(0, 16) || new Date().toISOString().slice(0, 16)}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Opponent *</label>
        <input class="${UI_FIELD_CLS}" id="m-opp" value="${m?.opponent || ''}" placeholder="Opponent team name"></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Competition</label>
        <input class="${UI_FIELD_CLS}" id="m-comp" value="${m?.competition || ''}" placeholder="e.g. NBL, Friendly"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Season</label>
        <select class="${UI_FIELD_CLS}" id="m-season">
          <option value="">No season</option>
          ${seasons.map(s => `<option value="${s.id}" ${(m?.season_id === s.id || (id == null && currentSeason?.id === s.id)) ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Venue</label>
        <input class="${UI_FIELD_CLS}" id="m-venue" value="${m?.venue || ''}" placeholder="Gym / arena name"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Category</label>
        <select class="${UI_FIELD_CLS}" id="m-cat">
          <option value="regular" ${m?.category === 'regular' ? 'selected' : ''}>Regular Season</option>
          <option value="friendly" ${m?.category === 'friendly' ? 'selected' : ''}>Friendly</option>
          <option value="scrimmage" ${m?.category === 'scrimmage' ? 'selected' : ''}>Scrimmage</option>
          <option value="playoff" ${m?.category === 'playoff' ? 'selected' : ''}>Playoff</option>
          <option value="tournament" ${m?.category === 'tournament' ? 'selected' : ''}>Tournament</option>
        </select></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Quarter Duration (min)</label>
        <input class="${UI_FIELD_CLS}" id="m-qdur" type="number" value="${m?.quarter_duration || 10}" min="5" max="15"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Status</label>
        <select class="${UI_FIELD_CLS}" id="m-status">
          <option value="scheduled" ${m?.status === 'scheduled' || !m ? 'selected' : ''}>Scheduled</option>
          <option value="completed" ${m?.status === 'completed' ? 'selected' : ''}>Completed</option>
        </select></div>
    </div>
    ${m?.status === 'completed' || m?.status === 'live' ? `
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Home Score (Us)</label>
        <input class="${UI_FIELD_CLS}" id="m-hscore" type="number" value="${m?.home_score ?? ''}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Away Score (Opp)</label>
        <input class="${UI_FIELD_CLS}" id="m-ascore" type="number" value="${m?.away_score ?? ''}"></div>
    </div>` : ''}
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Notes</label>
      <textarea class="${UI_FIELD_CLS} min-h-[84px] resize-y" id="m-notes">${m?.notes || ''}</textarea></div>
  `, async () => {
    const opponent = document.getElementById('m-opp').value.trim();
    if (!opponent) { toast('Opponent name required', 'error'); return false; }
    const teamName = await getSetting('team_name', 'My Team');
    const obj = {
      id: id || uuid(),
      date: document.getElementById('m-date').value || now(),
      home_team: teamName,
      opponent,
      competition: document.getElementById('m-comp').value || null,
      season_id: document.getElementById('m-season').value || null,
      venue: document.getElementById('m-venue').value || null,
      category: document.getElementById('m-cat').value || 'regular',
      quarter_duration: parseInt(document.getElementById('m-qdur').value) || 10,
      status: document.getElementById('m-status').value || 'scheduled',
      home_score: parseInt(document.getElementById('m-hscore')?.value) ?? null,
      away_score: parseInt(document.getElementById('m-ascore')?.value) ?? null,
      notes: document.getElementById('m-notes').value || null,
      created_at: m?.created_at || now(),
      updated_at: now(),
    };
    if (isNaN(obj.home_score)) obj.home_score = null;
    if (isNaN(obj.away_score)) obj.away_score = null;
    await txPut('matches', obj);
    await audit('match', obj.id, id ? 'update' : 'create', { opponent });
    toast(`Match ${id ? 'updated' : 'scheduled'}`, 'success');
    closeModal();
    const fn = _renderMatchesHandler || (typeof window !== 'undefined' ? window.renderMatches : null);
    if (typeof fn === 'function') await fn();
  });
}

async function startLiveMatch(matchId) {
  state.liveMatch = await txGet('matches', matchId);
  if (!state.liveMatch) return;
  state.liveMatch.status = 'live';
  state.liveMatch.current_period = state.liveMatch.current_period || 1;
  await txPut('matches', state.liveMatch);
  await navigate('video-analysis');
}

async function openBoxScore(matchId) {
  state.selectedMatchId = matchId;
  state.bsView = 'detail';
  await navigate('boxscore');
}
async function viewBoxScore(matchId) { await openBoxScore(matchId); }

export {
  _registerMatchesRenderer,
  deleteMatch,
  showNewMatchModal,
  startLiveMatch,
  openBoxScore,
  viewBoxScore,
};
