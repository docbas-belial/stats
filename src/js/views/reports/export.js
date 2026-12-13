import { aggregatePlayerStats } from '../../core/match-utils.js';
import { loadMatchMetaMap, filterMatchesByScope, aggregateTeamMatches, rowsForMatch, resolvePmsTeam } from '../../core/match-utils.js';
import { renderReportStage, exportReportStage } from '../../services/tab-export.js';

let _reportsSubtab = 'visual';
let _vrcSection = 'Team Overview';
let _vrcFormat = 'png';
let _vrcBoxMode = 'Total';
let _vrcCourtMode = 'dots';
let _vrcFilters = { year:'', competition:'', level:'', gender:'', team:'' };
let _vrcData = null;

const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const vrcSections = ['Team Overview','Team Analytics','Box Score','Shooting Chart','Team Trends'];
const vrcYear = (match, meta={}) => String(meta.year || match.year || (match.date||'').slice(0,4) || '');

async function loadVisualReportData() {
  const [matches,players,rosters,pmsList] = await Promise.all([
    txGetAll('matches'),txGetAll('players'),txGetAll('match_rosters'),txGetAll('player_match_stats'),
  ]);
  const completed=matches.filter(match=>match.status==='completed'||match.status==='archived');
  const { gsMap: gsByMatch, metaByMatch } = await loadMatchMetaMap(completed,getSetting);
  const gsIdByMatchId=Object.fromEntries(completed.map(match=>[match.id,gsByMatch[match.id]?.gsMatchId]).filter(([,id])=>id));
  _vrcData={completed,allMatches:matches,players,rosters,pmsList,gsByMatch,gsIdByMatchId,metaByMatch,defaultTeamName:await getSetting('team_name','My Team')};
}

function filterOptions(matches, field) {
  const values=new Set();
  for(const match of matches){
    const meta=_vrcData.metaByMatch[match.id]||{};
    if(field==='team'){if(match.home_team)values.add(match.home_team);if(match.opponent)values.add(match.opponent);}
    else {const value=field==='competition'?(meta.competition||match.competition):field==='year'?vrcYear(match,meta):meta[field];if(value)values.add(String(value));}
  }
  return [...values].sort((a,b)=>a.localeCompare(b));
}

function renderVisualReportView() {
  const data=_vrcData;
  const select=(field,label,options)=>`<label class="flex flex-col gap-1 text-xs text-slate-400">${label}<select data-vrc-filter="${field}" class="form-select"><option value="">All ${label}s</option>${options.map(value=>`<option value="${safe(value)}" ${_vrcFilters[field]===value?'selected':''}>${safe(value)}</option>`).join('')}</select></label>`;
  const available={};let scoped=data.completed;
  for(const field of ['year','competition','level','gender','team']){
    available[field]=filterOptions(scoped,field);
    if(_vrcFilters[field]) scoped=scoped.filter(match=>{
      const meta=data.metaByMatch[match.id]||{};
      if(field==='team')return match.home_team===_vrcFilters.team||match.opponent===_vrcFilters.team;
      return String(field==='competition'?(meta.competition||match.competition||''):field==='year'?vrcYear(match,meta):(meta[field]||''))===_vrcFilters[field];
    });
  }
  return `<section class="flex flex-col gap-4">
    <div class="grid grid-cols-2 md:grid-cols-5 gap-2">${select('year','Year',available.year)}${select('competition','Competition',available.competition)}${select('level','Level',available.level)}${select('gender','Gender',available.gender)}${select('team','Team',available.team)}</div>
    <div class="card flex flex-wrap items-center justify-between gap-3 p-3 border border-slate-800">
      <div class="flex flex-wrap gap-1.5">${vrcSections.map(section=>`<button type="button" data-vrc-section="${section}" class="btn btn-sm ${_vrcSection===section?'btn-primary':'btn-secondary'}">${section}</button>`).join('')}</div>
      <div class="flex items-center gap-2"><div class="flex gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1"><button type="button" data-vrc-format="png" class="btn btn-sm ${_vrcFormat==='png'?'btn-primary':'btn-secondary'}">PNG Export (Dark Card)</button><button type="button" data-vrc-format="pdf" class="btn btn-sm ${_vrcFormat==='pdf'?'btn-primary':'btn-secondary'}">PDF Export (A4 Print Sheet)</button></div><button type="button" data-vrc-download class="btn btn-primary">${_vrcFormat==='pdf'?'Print / Save PDF':'Export PNG'}</button></div>
    </div>
    ${_vrcSection==='Box Score'?`<div class="flex gap-2"><button type="button" class="btn btn-sm ${_vrcBoxMode==='Total'?'btn-primary':'btn-secondary'}" data-vrc-box="Total">Total</button><button type="button" class="btn btn-sm ${_vrcBoxMode==='Per Game'?'btn-primary':'btn-secondary'}" data-vrc-box="Per Game">Per Game</button></div>`:''}
    ${_vrcSection==='Shooting Chart'?`<div class="flex gap-2"><button type="button" class="btn btn-sm ${_vrcCourtMode==='dots'?'btn-primary':'btn-secondary'}" data-vrc-court="dots">Dots (Full Court)</button><button type="button" class="btn btn-sm ${_vrcCourtMode==='heatmap'?'btn-primary':'btn-secondary'}" data-vrc-court="heatmap">Heatmap (Half Court)</button></div>`:''}
    <div id="ysVrcStage" class="min-h-64"></div>
  </section>`;
}

function scopedVrcMatches() {
  const {_vrcFilters:f,_vrcData:d}= { _vrcFilters, _vrcData };
  let list=filterMatchesByScope(d.completed,d.metaByMatch,{year:f.year,competition:f.competition,level:f.level,gender:f.gender});
  if(f.team)list=list.filter(match=>match.home_team===f.team||match.opponent===f.team);
  const unique=new Map();
  for(const match of list){const gs=d.gsByMatch[match.id]||{};const gsId=gs.gsMatchId||gs.matchId||gs.gs_match_id||match.gs_match_id||d.gsIdByMatchId[match.id];const team=_vrcFilters.team;const away=team&&match.opponent===team;const opponent=away?match.home_team:match.opponent;const ownScore=away?match.away_score:match.home_score,oppScore=away?match.home_score:match.away_score;const signature=`${match.date||''}|${opponent||''}|${ownScore??''}-${oppScore??''}`;const key=gsId?`gs:${gsId}`:`sig:${signature}`;if(!unique.has(key))unique.set(key,match);}
  return [...unique.values()].sort((a,b)=>new Date(a.date||0)-new Date(b.date||0));
}

async function buildVrcReport() {
  const d=_vrcData,matches=scopedVrcMatches(),team=_vrcFilters.team||d.defaultTeamName;
  const pmsMap=Object.fromEntries(d.pmsList.map(row=>[`${row.match_id}_${row.player_id}`,row]));
  const teamRowsForView=(view,gs)=>{
    const box=view.mySide==='away'?gs.awayBox:gs.homeBox;
    if(box?.length)return box;
    return rowsForMatch(pmsMap,view.m,gs).filter(row=>{
      const roster=d.rosters.find(item=>item.player_id===row.player_id&&[view.m.id,gs.gsMatchId,gs.matchId].includes(item.match_id));
      return resolvePmsTeam(view.m,row,roster,d.defaultTeamName)===team;
    });
  };
  const agg=aggregateTeamMatches(matches,team,{gsMap:d.gsByMatch,defaultTeamName:d.defaultTeamName,rosters:d.rosters,pmsMap});
  const games=agg.views.map((view,index)=>({view,game:`G${index+1}`}));
  const matchRows=games.map(({view,game})=>{
    const gs=d.gsByMatch[view.m.id]||{};const rows=teamRowsForView(view,gs);
    const fgm=rows.reduce((sum,row)=>sum+(Number(row.fgm)||Number(row.pm2)||0)+(Number(row.pm3)||0),0);
    const fga=rows.reduce((sum,row)=>sum+(Number(row.fga)||Number(row.pa2)||0)+(Number(row.pa3)||0),0);
    const ftm=rows.reduce((sum,row)=>sum+(Number(row.ftm)||0),0),fta=rows.reduce((sum,row)=>sum+(Number(row.fta)||0),0);
    const sum=key=>rows.reduce((total,row)=>total+(Number(row[key])||0),0);
    const eff=rows.length?sum('pts')+sum('orb')+sum('drb')+sum('ast')+sum('stl')+sum('blk')-Math.max(0,fga-fgm)-Math.max(0,fta-ftm)-sum('tov'):null;
    return {game,date:view.m.date?.split('T')[0]||'—',opp:view.oppLabel,pts:view.myScore??'—',oppPts:view.oppScore??'—',fgPct:fga?fgm/fga*100:null,ftPct:fta?ftm/fta*100:null,teamEff:eff,rows};
  });
  const playerTotals=new Map();
  for(const {view} of games){
    const gs=d.gsByMatch[view.m.id]||{};const rows=teamRowsForView(view,gs);
    for(const row of rows){const key=row.player_id||row.name;if(!key)continue;const total=playerTotals.get(key)||{name:row.name||d.players.find(p=>p.id===row.player_id)?.name||'Player',number:row.number??row.player_number??'',gp:0,pts:0,fgm:0,fga:0,pm3:0,pa3:0,ftm:0,fta:0,reb:0,ast:0,stl:0,blk:0,tov:0,eff:0};const s=row;total.gp++;for(const prop of ['pts','fgm','fga','pm3','pa3','ftm','fta','ast','stl','blk','tov'])total[prop]+=Number(s[prop])||0;total.reb+=(Number(s.orb)||0)+(Number(s.drb)||0);total.eff+=(Number(s.pts)||0)+(Number(s.orb)||0)+(Number(s.drb)||0)+(Number(s.ast)||0)+(Number(s.stl)||0)+(Number(s.blk)||0)-Math.max(0,(Number(s.fga)||0)-(Number(s.fgm)||0))-Math.max(0,(Number(s.fta)||0)-(Number(s.ftm)||0))-(Number(s.tov)||0);playerTotals.set(key,total);}
  }
  const performers=[...playerTotals.values()].sort((a,b)=>b.eff/Math.max(1,b.gp)-a.eff/Math.max(1,a.gp)).slice(0,3).map(p=>({name:p.name,role:'Top Performer',value:(p.eff/Math.max(1,p.gp)).toFixed(1)+' EFF/G',sub:`${(p.pts/Math.max(1,p.gp)).toFixed(1)} PTS · ${(p.reb/Math.max(1,p.gp)).toFixed(1)} REB · ${(p.ast/Math.max(1,p.gp)).toFixed(1)} AST`}));
  const makeRow=(label,made,att,total,perGame,share)=>({category:label,madeAtt:`${made}/${att}`,pct:att?`${(made/att*100).toFixed(1)}%`:'N/A',total,perGame,share});
  const totalPts=agg.ts.pts||0,gp=Math.max(1,agg.gp);
  const shooting=[makeRow('2-Point Field Goals',agg.ts.pm2,agg.ts.pa2,agg.ts.pm2*2,(agg.ts.pm2*2/gp).toFixed(1),totalPts?`${(agg.ts.pm2*2/totalPts*100).toFixed(1)}%`:'0%'),makeRow('3-Point Field Goals',agg.ts.pm3,agg.ts.pa3,agg.ts.pm3*3,(agg.ts.pm3*3/gp).toFixed(1),totalPts?`${(agg.ts.pm3*3/totalPts*100).toFixed(1)}%`:'0%'),makeRow('Free Throws',agg.ts.ftm,agg.ts.fta,agg.ts.ftm,(agg.ts.ftm/gp).toFixed(1),totalPts?`${(agg.ts.ftm/totalPts*100).toFixed(1)}%`:'0%')];
  const factors=[['eFG%',agg.adv.efgPct,agg.advOpp.efgPct],['TOV%',agg.adv.tovPct,agg.advOpp.tovPct],['ORB%',agg.adv.orbPct,agg.advOpp.orbPct],['FTR',agg.adv.ftRate,agg.advOpp.ftRate]].map(([label,value,opp])=>({label,value,opp,progress:value}));
  const efficiency=[['ORtg',agg.adv.offRtg],['DRtg',agg.adv.defRtg],['eFG%',agg.adv.efgPct],['TS%',agg.adv.tsPct]].map(([label,value])=>({label,value,sub:'Team efficiency'}));
  const scoredGames=matchRows.filter(row=>Number.isFinite(Number(row.pts))&&Number.isFinite(Number(row.oppPts)));
  const margins=scoredGames.map(row=>Number(row.pts)-Number(row.oppPts)),seasonPoints=scoredGames.map(row=>Number(row.pts));
  const validEff=matchRows.map(row=>row.teamEff).filter(value=>value!=null);
  const highlights=[{label:'Avg Point Margin',value:margins.length?(margins.reduce((a,b)=>a+b,0)/margins.length).toFixed(1):'N/A'},{label:'Season High PTS',value:seasonPoints.length?Math.max(...seasonPoints):'N/A'},{label:'Season Low PTS',value:seasonPoints.length?Math.min(...seasonPoints):'N/A'},{label:'Peak Team EFF',value:validEff.length?Math.max(...validEff):'N/A'}];
  const report={team,competition:_vrcFilters.competition||'All Competitions',level:_vrcFilters.level||'All Levels',gender:_vrcFilters.gender||'All Genders',year:_vrcFilters.year||new Date().getFullYear(),type:'overview',games:matchRows,performers,netRtg:agg.adv.netRtg,offRtg:agg.adv.offRtg,defRtg:agg.adv.defRtg,factors,efficiency,shooting,highlights,mode:_vrcBoxMode,gp:agg.gp,rows:[...playerTotals.values()].map(p=>({...p,fg:`${p.fgm}/${p.fga}`,three:`${p.pm3}/${p.pa3}`,ft:`${p.ftm}/${p.fta}`,min:'',eff:p.eff}))};
  if(_vrcSection==='Team Analytics')report.type='analytics';
  if(_vrcSection==='Team Trends')report.type='trends';
  if(_vrcSection==='Box Score'){report.type='boxscore';report.total={pts:agg.ts.pts,fg:`${agg.ts.fgm}/${agg.ts.fga}`,three:`${agg.ts.pm3}/${agg.ts.pa3}`,ft:`${agg.ts.ftm}/${agg.ts.fta}`,reb:agg.ts.trb,ast:agg.ts.ast,stl:agg.ts.stl,blk:agg.ts.blk,tov:agg.ts.tov,eff:agg.ts.pts+agg.ts.trb+agg.ts.ast+agg.ts.stl+agg.ts.blk-agg.ts.tov};report.average=Object.fromEntries(Object.entries(report.total).map(([key,value])=>[key,typeof value==='number'?(value/gp).toFixed(1):String(value).includes('/')?String(value).split('/').map(part=>(Number(part)/gp).toFixed(1)).join('/'):value]));}
  if(_vrcSection==='Shooting Chart')Object.assign(report,await buildVrcShotChart(games,team));
  return report;
}

async function buildVrcShotChart(games,team){
  const cached=await Promise.all(games.map(({view})=>{const gs=_vrcData.gsByMatch[view.m.id]||{};const id=gs.gsMatchId||gs.matchId||gs.gs_match_id||view.m.gs_match_id||_vrcData.gsIdByMatchId[view.m.id];return id?txGetAll('match_shots','gs_match_id',String(id)):[];}));
  const shots=cached.flat().filter(shot=>!shot.team_name||shot.team_name.toLowerCase()===team.toLowerCase());
  const group=list=>{const made=list.filter(s=>s.made).length;return {label:'',value:list.length?`${(made/list.length*100).toFixed(1)}%`:'N/A',sub:`${made} / ${list.length} FGM-FGA`};};
  const threes=shots.filter(s=>/3/i.test(s.shot_type||'')),twos=shots.filter(s=>!(/3/i.test(s.shot_type||''))),paint=twos.filter(s=>{const x=(Number(s.norm_x)||0)*(Number(s.norm_x)<=1?2800:1),y=(Number(s.norm_y)||0)*(Number(s.norm_y)<=1?1500:1);return Math.min(Math.hypot(x-157.5,y-750),Math.hypot(x-2642.5,y-750))<=400;});
  const summary=[['Overall FG%',shots],['2PT FG%',twos],['3PT FG%',threes],['Paint FG%',paint]].map(([label,list])=>({...group(list),label}));
  const svg=_vrcCourtMode==='dots'?fullCourtSvg(shots):heatCourtSvg(shots);
  return {type:'shotchart',summary,court:svg};
}

function fullCourtSvg(shots){const dots=shots.map(s=>{let x=Number(s.norm_x)||0,y=Number(s.norm_y)||0;if(x<=1)x*=2800;if(y<=1)y*=1500;return `<circle cx="${Math.max(0,Math.min(2800,x))}" cy="${Math.max(0,Math.min(1500,1500-y))}" r="14" fill="${s.made?'#10b981':'#f43f5e'}" stroke="${s.made?'#064e3b':'#881337'}" stroke-width="4"/>`;}).join('');return `<svg viewBox="0 0 2800 1500" xmlns="http://www.w3.org/2000/svg"><rect width="2800" height="1500" fill="#0c1426"/><rect x="6" y="6" width="2788" height="1488" fill="none" stroke="#33507d" stroke-width="6"/><line x1="1400" y1="6" x2="1400" y2="1494" stroke="#33507d" stroke-width="5"/><circle cx="1400" cy="750" r="180" fill="none" stroke="#33507d" stroke-width="5"/><rect x="6" y="505" width="580" height="490" fill="#111d36" stroke="#33507d" stroke-width="5"/><rect x="2214" y="505" width="580" height="490" fill="#111d36" stroke="#33507d" stroke-width="5"/>${dots}</svg>`;}
function heatCourtSvg(shots){const zones=Array.from({length:12},(_,i)=>{const x=35+(i%4)*360,y=30+Math.floor(i/4)*445,list=shots.filter(s=>{const nx=Number(s.norm_x)||0,ny=Number(s.norm_y)||0;return Math.min(3,Math.floor((nx<=1?nx*100:nx)/25))===i%4&&Math.min(2,Math.floor((ny<=1?ny*100:ny)/34))===Math.floor(i/4);}),made=list.filter(s=>s.made).length,pct=list.length?(made/list.length*100).toFixed(0):'0';return `<g><rect x="${x}" y="${y}" width="340" height="420" rx="20" fill="${list.length?'rgba(239,68,68,.45)':'rgba(30,41,59,.65)'}" stroke="#475569" stroke-width="5"/><text x="${x+170}" y="${y+180}" fill="#fff" text-anchor="middle" font-size="54" font-weight="700">${pct}%</text><text x="${x+170}" y="${y+245}" fill="#e2e8f0" text-anchor="middle" font-size="32">${made}/${list.length} FG</text><text x="${x+170}" y="${y+310}" fill="#cbd5e1" text-anchor="middle" font-size="24">Zone ${i+1}</text></g>`;}).join('');return `<svg viewBox="0 0 1500 1400" xmlns="http://www.w3.org/2000/svg"><rect width="1500" height="1400" fill="#0c1426"/>${zones}<rect x="5" y="5" width="1490" height="1390" fill="none" stroke="#33507d" stroke-width="6"/><path d="M250 1395 A500 500 0 0 1 1250 1395" fill="none" stroke="#33507d" stroke-width="8"/><rect x="525" y="1050" width="450" height="345" fill="none" stroke="#33507d" stroke-width="8"/></svg>`;}

// ============================================================
// REPORTS & EXPORT
// ============================================================
async function renderReports() {
  const content = document.getElementById('content');
  if(!_vrcData) await loadVisualReportData();
  const [seasons]=await Promise.all([txGetAll('seasons')]);
  const data=_vrcData;
  const backup=`<div class="grid-2"><div class="card"><div class="card-header"><span class="card-title">Backup &amp; Data Export</span></div><div style="display:flex;flex-direction:column;gap:8px"><button class="btn btn-secondary" onclick="exportAllJSON()">📦 Full Database Export (JSON)<span style="font-size:11px;color:var(--text-muted);margin-left:4px">0 events, ${data.allMatches.length} matches</span></button><button class="btn btn-secondary" onclick="exportPlayersCSV()">📊 Players CSV</button><button class="btn btn-secondary" onclick="exportMatchesCSV()">📊 Matches CSV</button><button class="btn btn-secondary" onclick="exportEventsCSV()">📊 Events CSV</button><button class="btn btn-secondary" onclick="exportSeasonStatsCSV()">📊 Season Player Stats CSV</button></div></div><div class="card"><div class="card-header"><span class="card-title">Database Summary</span></div><div style="display:flex;flex-direction:column;gap:8px;font-size:13px"><div>Matches <b>${data.allMatches.length}</b></div><div>Players <b>${data.players.length}</b></div><div>Game Events <b>0</b></div><div>Seasons <b>${seasons.length}</b></div></div></div></div>`;
  content.innerHTML=`<div class="flex gap-2 border-b border-slate-800 mb-4"><button type="button" class="btn ${_reportsSubtab==='visual'?'btn-primary':'btn-secondary'}" data-report-tab="visual">Visual Report Cards</button><button type="button" class="btn ${_reportsSubtab==='backup'?'btn-primary':'btn-secondary'}" data-report-tab="backup">Backup &amp; Data Export</button></div>${_reportsSubtab==='visual'?renderVisualReportView():backup}`;
  content.onchange=handleVrcChange;
  content.onclick=handleVrcClick;
  if(_reportsSubtab==='visual'){
    await updateVrcStage(content);
  }
}

async function updateVrcStage(content) {
  const stage=content.querySelector('#ysVrcStage'); if(!stage)return;
  if(!_vrcFilters.team){stage.innerHTML='<div class="card p-8 text-center">Choose a team to preview its report cards.</div>';return;}
  const data=await buildVrcReport();
  renderReportStage(stage,_vrcSection,data,_vrcFormat);
}

function handleVrcChange(event) {
  const field=event.target.dataset.vrcFilter;if(!field)return;
  const order=['year','competition','level','gender','team'],index=order.indexOf(field);
  _vrcFilters[field]=event.target.value;for(const next of order.slice(index+1))_vrcFilters[next]='';renderReports();
}

function handleVrcClick(event) {
  const target=event.target.closest('[data-report-tab],[data-vrc-section],[data-vrc-format],[data-vrc-download],[data-vrc-box],[data-vrc-court]');if(!target)return;
  if(target.dataset.reportTab){_reportsSubtab=target.dataset.reportTab;renderReports();return;}
  if(target.dataset.vrcSection){_vrcSection=target.dataset.vrcSection;renderReports();return;}
  if(target.dataset.vrcFormat){_vrcFormat=target.dataset.vrcFormat;renderReports();return;}
  if(target.dataset.vrcBox){_vrcBoxMode=target.dataset.vrcBox;renderReports();return;}
  if(target.dataset.vrcCourt){_vrcCourtMode=target.dataset.vrcCourt;renderReports();return;}
  const stage=document.getElementById('ysVrcStage');exportReportStage(stage,_vrcFormat);
}

async function exportAllJSON() {
  const data = {};
  for (const store of Object.keys(STORES)) {
    data[store] = await txGetAll(store);
  }
  const manifest = {
    export_version: '1.0',
    app_version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    exported_at: now(),
    match_count: data.matches?.length||0,
    player_count: data.players?.length||0,
    // event_count removed to reflect reduced database usage
    event_count: 0,
  };
  const json = JSON.stringify({ manifest, data }, null, 2);
  downloadFile(`bsm_full_export_${new Date().toISOString().split('T')[0]}.json`, json, 'application/json');
  toast('Full export downloaded', 'success');
}

async function exportPlayersCSV() {
  const players = await txGetAll('players');
  const rows = [['ID','Name','Number','Position','Height','DOB','Hand','Status','Notes']];
  for (const p of players) rows.push([p.id,p.name,p.number??'',p.position||'',p.height||'',p.dob||'',p.dominant_hand||'',p.status,p.notes||'']);
  downloadFile('players.csv', rows.map(r=>r.join(',')).join('\n'), 'text/csv');
  toast('Players CSV exported', 'success');
}

async function exportMatchesCSV() {
  const matches = await txGetAll('matches');
  const rows = [['ID','Date','Opponent','Competition','Season','Venue','Category','Status','Home Score','Away Score']];
  for (const m of matches) rows.push([m.id,m.date||'',m.opponent||'',m.competition||'',m.season_id||'',m.venue||'',m.category||'',m.status,m.home_score??'',m.away_score??'']);
  downloadFile('matches.csv', rows.map(r=>r.join(',')).join('\n'), 'text/csv');
  toast('Matches CSV exported', 'success');
}

async function exportEventsCSV() {
  // game_events data no longer stored - derive from match scores instead
  downloadFile('events.csv', '', 'text/csv');
  toast('Events CSV not available - game_events feature removed', 'info');
}

async function exportSeasonStatsCSV() {
  const [matches, players, rosters, pmsList] = await Promise.all([
    txGetAll('matches'), txGetAll('players'), txGetAll('match_rosters'), txGetAll('player_match_stats'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap } = await loadMatchMetaMap(completed, getSetting);
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const agg = aggregatePlayerStats(completed, { gsMap, players, rosters, pmsMap });
  const byName = new Map(agg.map(a => [String(a.name || '').trim().toLowerCase(), a]));
  const rows = [['ID','Name','Number','Position','GP','PTS','FGM','FGA','FG%','2PM','2PA','3PM','3PA','3P%','FTM','FTA','FT%','ORB','DRB','REB','AST','STL','BLK','TOV','PF']];
  for (const p of players) {
    const s = byName.get(String(p.name || '').trim().toLowerCase()) || {};
    const gp = s.gp || 0;
    rows.push([
      p.id, p.name, p.number ?? '', p.position || '', gp,
      s.pts || 0, s.fgm || 0, s.fga || 0, s.fgPctVal != null ? s.fgPctVal.toFixed(1) : '',
      s.pm2 || 0, s.pa2 || 0, s.pm3 || 0, s.pa3 || 0, s.p3PctVal != null ? s.p3PctVal.toFixed(1) : '',
      s.ftm || 0, s.fta || 0, s.ftPctVal != null ? s.ftPctVal.toFixed(1) : '',
      s.orb || 0, s.drb || 0, s.trb || 0,
      s.ast || 0, s.stl || 0, s.blk || 0, s.tov || 0, s.pf || 0,
    ]);
  }
  downloadFile('season_stats.csv', rows.map(r=>r.join(',')).join('\n'), 'text/csv');
  toast('Season stats CSV exported', 'success');
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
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
export { renderReports };
