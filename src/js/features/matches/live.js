// ============================================================
// LIVE GAME TRACKER
// ============================================================
import { iconCourt, iconReset, iconSwap, iconX } from '../../shared/ui/icons.js';
import { UI_CARD_CLS, UI_CARD_HEADER_CLS, UI_CARD_TITLE_CLS, uiBadge, uiButton, uiEmptyState } from '../../shared/ui/ui.js';

async function renderLive() {
  const content = document.getElementById('content');
  document.getElementById('topbar-actions').innerHTML = '';
  
  // Find live match or most recent scheduled
  if (!state.liveMatch) {
    const matches = await txGetAll('matches');
    const live = matches.find(m=>m.status==='live');
    if (live) state.liveMatch = live;
  }
  
  if (!state.liveMatch) {
    const scheduled = (await txGetAll('matches','status','scheduled')).sort((a,b)=>new Date(a.date||0)-new Date(b.date||0));
    content.innerHTML = uiEmptyState({
      icon: `<span class="text-rose-400">${iconCourt(28)}</span>`,
      title: 'No active game',
      description: 'Start a match from the Matches page, or schedule one first.',
      actionHtml: `${uiButton({ label: 'Go to Matches', variant: 'primary', onclick: "navigate('matches')" })}${scheduled.length?`<div class="mt-4 text-[13px] text-slate-300">Upcoming: ${scheduled.map(m=>uiButton({ label: `${m.opponent} ${m.date?.split('T')[0]||''}`, variant: 'secondary', size: 'sm', className: 'm-0.5', onclick: `startLiveMatch('${m.id}')` })).join('')}</div>`:''}`,
    });
    return;
  }
  
  const match = state.liveMatch;
  const [players, events] = await Promise.all([
    txGetAll('players','status','active'),
    txGetAll('game_events','match_id',match.id)
  ]);
  
  // Load roster for this match
  const roster = await txGetAll('match_rosters','match_id',match.id);
  const rosterPlayerIds = roster.length ? roster.map(r=>r.player_id) : players.map(p=>p.id);
  const rosterPlayers = players.filter(p=>rosterPlayerIds.includes(p.id));
  
  // Derive live scores from events
  const validEvents = events.filter(e=>!e.voided);
  let homeScore = 0, awayScore = 0;
  for (const e of validEvents) {
    if (e.team==='home') {
      if (e.type==='2PM') homeScore+=2;
      else if (e.type==='3PM') homeScore+=3;
      else if (e.type==='FTM') homeScore+=1;
    } else if (e.team==='away') {
      if (e.type==='2PM') awayScore+=2;
      else if (e.type==='3PM') awayScore+=3;
      else if (e.type==='FTM') awayScore+=1;
    }
  }
  
  const period = match.current_period||1;
  const recentEvents = [...validEvents].reverse().slice(0,15);
  
  // Foul counts
  const homeFouls = validEvents.filter(e=>e.team==='home'&&e.type==='PF').length;
  const awayFouls = validEvents.filter(e=>e.team==='away'&&e.type==='PF').length;
  
  window._liveState = { match, players: rosterPlayers, selectedPlayer: null, period, homeScore, awayScore };
  
  const eventTypes = [
    {type:'2PM',label:'2PT Made',cls:'made'},{type:'2PA',label:'2PT Miss',cls:'missed'},
    {type:'3PM',label:'3PT Made',cls:'made'},{type:'3PA',label:'3PT Miss',cls:'missed'},
    {type:'FTM',label:'FT Made',cls:'made'},{type:'FTA',label:'FT Miss',cls:'missed'},
    {type:'ORB',label:'Off Reb',cls:''},{type:'DRB',label:'Def Reb',cls:''},
    {type:'AST',label:'Assist',cls:''},{type:'STL',label:'Steal',cls:''},
    {type:'BLK',label:'Block',cls:''},{type:'TOV',label:'Turnover',cls:''},
    {type:'PF',label:'Foul',cls:'missed'},
  ];
  
  const teamName = await getSetting('team_name','My Team');
  
  content.innerHTML = `
  <!-- Score header -->
  <div class="bg-card border border-subtle rounded-xl p-3 sm:p-5 mb-4 sm:mb-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
    <div class="min-w-0 text-center">
      <div class="truncate text-[11px] sm:text-xs font-semibold text-brand-light uppercase tracking-wider mb-1">${teamName}</div>
      <div class="text-[clamp(36px,6vw,56px)] font-extrabold tabular-nums leading-none text-slate-100" id="live-home-score">${homeScore}</div>
      <div class="text-[11px] text-slate-400 mt-1 tabular-nums">Fouls: ${homeFouls}</div>
    </div>
    <div class="text-center">
      <div class="inline-block bg-brand/20 text-brand-light px-3 py-1 rounded-md text-xs font-bold tabular-nums" id="live-period">Q${period}</div>
      <div class="text-lg sm:text-[22px] text-slate-300 my-1 sm:my-1.5">vs</div>
      ${match.status==='live'?`<div class="flex flex-wrap gap-1.5 justify-center">
        ${uiButton({ label: 'Next Q', variant: 'secondary', size: 'sm', onclick: 'advancePeriod()' })}
        ${uiButton({ label: 'End Game', variant: 'danger', size: 'sm', onclick: 'endGame()' })}
      </div>`:uiBadge('Completed', { tone: 'neutral' })}
    </div>
    <div class="min-w-0 text-center">
      <div class="truncate text-[11px] sm:text-xs font-semibold text-rose-400 uppercase tracking-wider mb-1">${match.opponent}</div>
      <div class="text-[clamp(36px,6vw,56px)] font-extrabold tabular-nums leading-none text-slate-100" id="live-away-score">${awayScore}</div>
      <div class="text-[11px] text-slate-400 mt-1 tabular-nums">Fouls: ${awayFouls}</div>
    </div>
  </div>
  
  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <!-- Left: Player selection + events -->
    <div class="flex flex-col gap-3">
      <div class="${UI_CARD_CLS}">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Select Player</span>
          ${uiButton({ label: 'Edit Roster', variant: 'secondary', size: 'sm', onclick: 'showRosterModal()' })}</div>
        <div class="flex flex-wrap gap-1.5" id="player-buttons">
          ${rosterPlayers.map(p=>`
            <button class="player-btn bg-elevated border border-subtle rounded-lg px-3 py-2.5 min-h-[44px] min-w-[72px] cursor-pointer text-xs font-semibold text-slate-100 transition-colors flex flex-col items-center gap-0.5 hover:border-brand hover:bg-brand/15 [&.selected]:border-brand [&.selected]:bg-brand/20 [&.selected]:text-brand-light" id="pbtn-${p.id}" onclick="selectPlayer('${p.id}')">
              <div class="text-lg font-extrabold tabular-nums">${p.number??'?'}</div>
              <div class="text-[11px] font-medium text-slate-300 truncate max-w-[70px]">${p.name.split(' ').pop()}</div>
            </button>
          `).join('')}
          ${!rosterPlayers.length?'<div class="text-slate-400 text-xs p-2">No players in roster. Click Edit Roster.</div>':''}
        </div>
        <div id="selected-player-display" class="mt-2 min-h-[24px] text-[13px] text-slate-300">
          <span class="text-slate-400">Tap a player, then record an event below</span>
        </div>
      </div>
      
      <div class="${UI_CARD_CLS}">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Record Event — Home Team</span>
          <select class="w-[120px] rounded-[7px] border border-border-subtle bg-elevated px-2 py-1 text-xs text-slate-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand/25" id="event-team-select" onchange="updateEventTeam()">
            <option value="home">${teamName}</option>
            <option value="away">${match.opponent}</option>
          </select>
        </div>
        <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
          ${eventTypes.map(et=>{
            const tone = et.cls === 'made'
              ? 'border-emerald-500/45 hover:border-emerald-500 hover:bg-emerald-500/15 hover:text-emerald-300'
              : et.cls === 'missed'
                ? 'border-rose-500/45 hover:border-rose-500 hover:bg-rose-500/15 hover:text-rose-300'
                : 'border-subtle hover:border-amber-court hover:bg-amber-court/15 hover:text-amber-court';
            return `<button class="bg-elevated border ${tone} rounded-md px-2 py-2.5 min-h-[44px] cursor-pointer text-xs font-semibold text-slate-100 transition-colors text-center leading-snug" onclick="recordEvent('${et.type}')">${et.label}</button>`;
          }).join('')}
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          ${uiButton({ label: 'Undo Last', icon: iconReset(13), variant: 'secondary', size: 'sm', onclick: 'undoLastEvent()' })}
          ${uiButton({ label: 'Substitution', icon: iconSwap(13), variant: 'secondary', size: 'sm', onclick: 'showSubstitution()' })}
        </div>
      </div>
    </div>
    
    <!-- Right: Event log -->
    <div class="${UI_CARD_CLS} flex flex-col">
      <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Event Log (${validEvents.length})</span>
        ${uiButton({ label: 'View Box Score', variant: 'secondary', size: 'sm', onclick: `openBoxScore('${state.liveMatch?.id}')` })}</div>
      <div class="max-h-[280px] overflow-y-auto" id="event-log">
        ${recentEvents.length ? recentEvents.map(e=>renderEventRow(e, players)).join('') 
          : '<div class="text-slate-400 text-xs text-center py-5">No events yet</div>'}
      </div>
    </div>
  </div>`;
}

function renderEventRow(e, players) {
  const player = players.find(p=>p.id===e.player_id);
  const colors = {
    '2PM':'text-emerald-400','3PM':'text-emerald-400','FTM':'text-emerald-400',
    '2PA':'text-rose-400','3PA':'text-rose-400','FTA':'text-rose-400',
    'TOV':'text-rose-400','PF':'text-amber-court','ORB':'text-brand-light','DRB':'text-brand-light',
    'AST':'text-violet-400','STL':'text-violet-400','BLK':'text-violet-400',
  };
  const color = colors[e.type]||'text-slate-400';
  return `<div class="flex items-center gap-2 py-2 border-b border-subtle last:border-b-0 text-xs">
    <div class="font-mono text-[11px] text-slate-400 w-[50px] shrink-0 tabular-nums">Q${e.period}</div>
    <div class="${color} font-semibold text-xs w-9 shrink-0">${e.type}</div>
    <div class="flex-1 text-slate-100">${player?player.name:'—'} <span class="text-[10px] text-slate-400">[${e.team}]</span></div>
    ${e.voided?uiBadge('void', { tone: 'danger', className: 'text-[9px]' }):''}
    <button onclick="voidEvent('${e.id}')" class="bg-transparent border-0 text-slate-400 hover:text-rose-400 cursor-pointer p-1 inline-flex items-center" title="Void this event" aria-label="Void event">${iconX(12)}</button>
  </div>`;
}

function selectPlayer(id) {
  window._liveState.selectedPlayer = id;
  document.querySelectorAll('.player-btn').forEach(b=>b.classList.remove('selected'));
  const btn = document.getElementById(`pbtn-${id}`);
  if (btn) btn.classList.add('selected');
  const player = window._liveState.players.find(p=>p.id===id);
  const display = document.getElementById('selected-player-display');
  if (display && player) display.innerHTML = `Selected: <strong class="text-brand-light">#${player.number??'?'} ${player.name}</strong>`;
}

function updateEventTeam() {}

async function recordEvent(type) {
  const ls = window._liveState;
  if (!ls?.match) return;
  const playerId = ls.selectedPlayer;
  const needsPlayer = !['timeout_home','timeout_away','period_start','period_end'].includes(type);
  if (needsPlayer && !playerId) { toast('Select a player first', 'warning'); return; }
  const teamSel = document.getElementById('event-team-select');
  const team = teamSel?.value||'home';
  
  const ev = {
    id: uuid(),
    match_id: ls.match.id,
    period: ls.period,
    player_id: playerId||null,
    team,
    type,
    voided: false,
    created_at: now(),
  };
  await txPut('game_events', ev);
  window._lastEventId = ev.id;
  
  // Update live score display
  if (team==='home') {
    if (type==='2PM') ls.homeScore+=2;
    else if (type==='3PM') ls.homeScore+=3;
    else if (type==='FTM') ls.homeScore+=1;
  } else {
    if (type==='2PM') ls.awayScore+=2;
    else if (type==='3PM') ls.awayScore+=3;
    else if (type==='FTM') ls.awayScore+=1;
  }
  document.getElementById('live-home-score').textContent = ls.homeScore;
  document.getElementById('live-away-score').textContent = ls.awayScore;
  
  // Add to log
  const logEl = document.getElementById('event-log');
  if (logEl) {
    const player = ls.players.find(p=>p.id===playerId);
    logEl.insertAdjacentHTML('afterbegin', renderEventRow(ev, ls.players));
    if (logEl.children.length > 15) logEl.lastChild?.remove();
  }
  
  toast(`${type} recorded`, 'success');
  await audit('game_event', ev.id, 'create', { type, team, player_id: playerId });
}

async function voidEvent(eventId) {
  if (!confirm('Void this event? This will remove it from statistics.')) return;
  const ev = await txGet('game_events', eventId);
  if (!ev) return;
  ev.voided = true;
  ev.voided_at = now();
  await txPut('game_events', ev);
  await audit('game_event', eventId, 'void', {});
  toast('Event voided', 'success');
  await renderLive();
}

async function undoLastEvent() {
  if (!window._lastEventId) { toast('No recent event to undo', 'warning'); return; }
  const ev = await txGet('game_events', window._lastEventId);
  if (!ev || ev.voided) { toast('Event already voided or not found', 'warning'); return; }
  ev.voided = true; ev.voided_at = now();
  await txPut('game_events', ev);
  window._lastEventId = null;
  toast('Last event undone', 'success');
  await renderLive();
}

async function advancePeriod() {
  if (!state.liveMatch) return;
  const maxQ = 4;
  if (state.liveMatch.current_period >= maxQ) { toast('Final quarter — use End Game to finish', 'warning'); return; }
  state.liveMatch.current_period = (state.liveMatch.current_period||1)+1;
  await txPut('matches', state.liveMatch);
  window._liveState.period = state.liveMatch.current_period;
  document.getElementById('live-period').textContent = `Q${state.liveMatch.current_period}`;
  toast(`Quarter ${state.liveMatch.current_period} started`, 'success');
}

async function endGame() {
  if (!confirm('End the game? This will mark it as completed and calculate final scores.')) return;
  const match = state.liveMatch;
  const events = (await txGetAll('game_events','match_id',match.id)).filter(e=>!e.voided);
  let homeScore=0, awayScore=0;
  for (const e of events) {
    if (e.team==='home') { if(e.type==='2PM')homeScore+=2; else if(e.type==='3PM')homeScore+=3; else if(e.type==='FTM')homeScore+=1; }
    else { if(e.type==='2PM')awayScore+=2; else if(e.type==='3PM')awayScore+=3; else if(e.type==='FTM')awayScore+=1; }
  }
  match.status = 'completed';
  match.home_score = homeScore;
  match.away_score = awayScore;
  match.updated_at = now();
  await txPut('matches', match);
  await audit('match', match.id, 'complete', { home_score: homeScore, away_score: awayScore });
  await createAutoBackup('post_game');
  state.liveMatch = null;
  toast(`Game ended: ${homeScore}–${awayScore}`, 'success');
  await openBoxScore(match.id);
}

async function showRosterModal() {
  if (!state.liveMatch) return;
  const [players, roster] = await Promise.all([txGetAll('players','status','active'), txGetAll('match_rosters','match_id',state.liveMatch.id)]);
  const rosterIds = roster.map(r=>r.player_id);
  showModal('Edit Roster', `
    <div class="text-xs text-slate-400 mb-2.5">Select players for this match:</div>
    <div class="grid grid-cols-2 gap-1.5">
      ${players.map(p=>`
        <label class="flex items-center gap-2 p-2 bg-elevated border border-subtle rounded-md cursor-pointer text-sm text-slate-100">
          <input type="checkbox" value="${p.id}" ${rosterIds.includes(p.id)?'checked':''}>
          <span>#${p.number??'?'} ${p.name}</span>
        </label>
      `).join('')}
    </div>
  `, async () => {
    const checked = [...document.querySelectorAll('#modal-body input[type=checkbox]:checked')].map(c=>c.value);
    // Remove old roster entries
    for (const r of roster) await txDelete('match_rosters', r.id);
    // Add new
    for (const pid of checked) {
      await txPut('match_rosters', { id: uuid(), match_id: state.liveMatch.id, player_id: pid, created_at: now() });
    }
    toast('Roster updated', 'success');
    closeModal();
    await renderLive();
  });
}

async function showSubstitution() {
  toast('Sub: select a player on court and click their name to sub out, then select a replacement', 'info');
}


Object.assign(window, {
  renderLive,
  renderEventRow,
  selectPlayer,
  updateEventTeam,
  recordEvent,
  voidEvent,
  undoLastEvent,
  advancePeriod,
  endGame,
  showRosterModal,
  showSubstitution,
});
export { renderLive };
