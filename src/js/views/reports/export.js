import { aggregatePlayerStats } from '../../core/match-utils.js';
import { loadMatchMetaMap, filterMatchesByScope, aggregateTeamMatches, rowsForMatch, resolvePmsTeam, pmsRowsByMatch } from '../../core/match-utils.js';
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
  const pill=(label,key,active)=>`<button type="button" data-vrc-section="${key}" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${active?'bg-blue-600 text-white shadow':'text-slate-400 hover:text-white'}">${label}</button>`;
  return `<section class="flex flex-col gap-4">
    <div class="grid grid-cols-2 md:grid-cols-5 gap-2">${select('year','Year',available.year)}${select('competition','Competition',available.competition)}${select('level','Level',available.level)}${select('gender','Gender',available.gender)}${select('team','Team',available.team)}</div>
    <div class="bg-[#0b1120] border border-slate-800 rounded-2xl p-3.5 mb-2 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
      <div class="flex flex-wrap items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800">${vrcSections.map(section=>pill(section,section,_vrcSection===section)).join('')}</div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="flex items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-slate-800"><button type="button" data-vrc-format="png" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${_vrcFormat==='png'?'bg-slate-800 text-white border border-slate-700':'text-slate-400 hover:text-white'}">PNG Export (Dark Card)</button><button type="button" data-vrc-format="pdf" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${_vrcFormat==='pdf'?'bg-slate-800 text-white border border-slate-700':'text-slate-400 hover:text-white'}">PDF Export (A4 Print Sheet)</button></div>
        <button type="button" data-vrc-download class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition flex items-center gap-1.5 shadow-lg shadow-blue-600/20">${_vrcFormat==='pdf'?'Print / Save PDF':'Export PNG'}</button>
      </div>
    </div>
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
  const pmsByMatch=pmsRowsByMatch(pmsMap);
  const teamRowsForView=(view,gs)=>{
    const box=view.mySide==='away'?gs.awayBox:gs.homeBox;
    if(box?.length)return box;
    return rowsForMatch(pmsByMatch,view.m,gs).filter(row=>{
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
  const enrichedPlayers=aggregatePlayerStats(matches,{gsMap:d.gsByMatch,players:d.players,rosters:d.rosters,pmsMap,teamFilter:team,defaultTeamName:d.defaultTeamName}).map(p=>{
    const profile=d.players.find(player=>p.id!=null&&String(player.id)===String(p.id))||d.players.find(player=>p.name&&player.name.trim().toLowerCase()===String(p.name).trim().toLowerCase())||d.players.find(player=>p.number!=null&&String(player.number)===String(p.number))||{};
    const gp=Math.max(1,p.gp),getPct=(made,att)=>att?`${(made/att*100).toFixed(1)}%`:'—';
    return {...p,name:p.name||profile.name||`Player${p.number!=null?` #${p.number}`:''}`,no:p.number||profile.number||'',pos:profile.position||profile.pos||'',min:p.minsSum||0,reb:p.trb,fgPct:getPct(p.fgm,p.fga),threePct:getPct(p.pm3,p.pa3),ftPct:getPct(p.ftm,p.fta),effPerGame:p.effPg,ptsPerGame:p.ppg,rebPerGame:p.rpg,astPerGame:p.apg};
  });
  const bestBy=key=>[...enrichedPlayers].sort((a,b)=>b[key]-a[key])[0];
  const performers=[
    ...[[bestBy('effPerGame'),'Highest EFF / G','effPerGame','EFF/G'],[bestBy('ptsPerGame'),'Top Scorer (PTS / G)','ptsPerGame','PTS/G'],[bestBy('rebPerGame'),'Top Rebounder (REB / G)','rebPerGame','REB/G']].filter(([p])=>p).map(([p,role,key,suffix])=>({player:p,role,key,suffix})),
  ].map(({player:p,role,key,suffix})=>({role,player:p.name,pos:`#${p.no||'—'}${p.pos?` • ${p.pos}`:''}`,statMain:`${p[key].toFixed(1)} ${suffix}`,statSub:`${(p.pts/Math.max(1,p.gp)).toFixed(1)} PTS • ${(p.reb/Math.max(1,p.gp)).toFixed(1)} REB • ${(p.ast/Math.max(1,p.gp)).toFixed(1)} AST`}));
  const makeRow=(category,made,att,totalPts,perGame,share)=>({category,madeAtt:`${made} / ${att}`,pct:att?`${(made/att*100).toFixed(1)}%`:'—',totalPts:String(totalPts),perGame:`${perGame} PPG`,share});
  const totalPts=agg.ts.pts||0,gp=Math.max(1,agg.gp);
  const shooting=[makeRow('2-Point Field Goals',agg.ts.pm2,agg.ts.pa2,agg.ts.pm2*2,(agg.ts.pm2*2/gp).toFixed(1),totalPts?`${(agg.ts.pm2*2/totalPts*100).toFixed(1)}%`:'0%'),makeRow('3-Point Field Goals',agg.ts.pm3,agg.ts.pa3,agg.ts.pm3*3,(agg.ts.pm3*3/gp).toFixed(1),totalPts?`${(agg.ts.pm3*3/totalPts*100).toFixed(1)}%`:'0%'),makeRow('Free Throws',agg.ts.ftm,agg.ts.fta,agg.ts.ftm,(agg.ts.ftm/gp).toFixed(1),totalPts?`${(agg.ts.ftm/totalPts*100).toFixed(1)}%`:'0%')];
  const percent=value=>Number.isFinite(Number(value))?`${Number(value).toFixed(1)}%`:'—';
  const factors=[['eFG%',agg.adv.efgPct,agg.advOpp.efgPct,74,'Effective Field Goal %'],['TOV%',agg.adv.tovPct,agg.advOpp.tovPct,82,'Turnover Rate (Lower is Better)'],['ORB%',agg.adv.orbPct,agg.advOpp.orbPct,69,'Offensive Rebound %'],['FTR',agg.adv.ftRate,agg.advOpp.ftRate,64,'Free Throw Rate (FTA / FGA)']].map(([label,value,opp,progress,sub])=>({label,val:percent(value),opp:percent(opp),pct:progress,sub}));
  const efficiency=[['Offensive Rating',agg.adv.offRtg,'ORtg','Pts per 100 possessions','text-emerald-400','text-emerald-700'],['Defensive Rating',agg.adv.defRtg,'DRtg','Opp pts per 100 poss','text-blue-400','text-blue-700'],['Effective FG%',agg.adv.efgPct,'eFG%','3PT-adjusted shooting %','text-white','text-slate-900'],['True Shooting',agg.adv.tsPct,'TS%','Overall scoring efficiency','text-amber-400','text-amber-700']].map(([label,value,unit,sub,accent,pdfAccent])=>({label,value:Number.isFinite(Number(value))?Number(value).toFixed(1):'—',unit,sub,accent,pdfAccent}));
  const scoredGames=matchRows.filter(row=>Number.isFinite(Number(row.pts))&&Number.isFinite(Number(row.oppPts)));
  const margins=scoredGames.map(row=>Number(row.pts)-Number(row.oppPts)),seasonPoints=scoredGames.map(row=>Number(row.pts));
  const validEff=matchRows.map(row=>row.teamEff).filter(value=>value!=null);
  const seasonHigh=seasonPoints.length?Math.max(...seasonPoints):null,seasonLow=seasonPoints.length?Math.min(...seasonPoints):null;
  const highlights=[{label:'Avg Point Margin',value:margins.length?`${margins.reduce((a,b)=>a+b,0)/margins.length>0?'+':''}${(margins.reduce((a,b)=>a+b,0)/margins.length).toFixed(1)}`:'—',sub:`${agg.ppg} vs ${agg.oppPpg} PPG`,accent:'text-emerald-400',pdfAccent:'text-emerald-700'},{label:'Season High PTS',value:seasonHigh??'—',sub:seasonHigh==null?'No score data':`G${scoredGames.findIndex(row=>Number(row.pts)===seasonHigh)+1} vs ${scoredGames.find(row=>Number(row.pts)===seasonHigh)?.opp}`,accent:'text-white',pdfAccent:'text-slate-900'},{label:'Season Low PTS',value:seasonLow??'—',sub:seasonLow==null?'No score data':`G${scoredGames.findIndex(row=>Number(row.pts)===seasonLow)+1} vs ${scoredGames.find(row=>Number(row.pts)===seasonLow)?.opp}`,accent:'text-rose-400',pdfAccent:'text-rose-700'},{label:'Peak Team EFF',value:validEff.length?Math.max(...validEff):'—',sub:validEff.length?`${(validEff.reduce((a,b)=>a+b,0)/validEff.length).toFixed(1)} Avg Team EFF`:'No box score data',accent:'text-amber-400',pdfAccent:'text-amber-700'}];
  const validScoreGames=scoredGames;
  const wins=validScoreGames.filter(row=>Number(row.pts)>Number(row.oppPts)).length,losses=validScoreGames.filter(row=>Number(row.pts)<Number(row.oppPts)).length;
  const matchTrend=scoredGames.map(row=>({game:row.game,date:row.date,opp:row.opp,shortOpp:row.opp.length>10?row.opp.split(/\s+/).slice(0,2).join(' '):row.opp,pts:Number(row.pts),oppPts:Number(row.oppPts),res:Number(row.pts)>Number(row.oppPts)?'W':Number(row.pts)<Number(row.oppPts)?'L':'T',fgPct:row.fgPct,ftPct:row.ftPct,eff:row.teamEff}));
  const kpis=[{label:'Record',value:`${wins}-${losses}`,sub:`${validScoreGames.length?(wins/validScoreGames.length*100).toFixed(1):'0.0'}% Win (${validScoreGames.length} GP)`,accent:'text-emerald-400',pdfAccent:'text-emerald-700'},{label:'Points Per Game',value:agg.ppg,sub:`${validScoreGames.reduce((sum,row)=>sum+(Number(row.pts)||0),0)} Total Points`,accent:'text-white',pdfAccent:'text-slate-900'},{label:'Opponent PPG',value:agg.oppPpg,sub:`${validScoreGames.reduce((sum,row)=>sum+(Number(row.oppPts)||0),0)} Points Allowed`,accent:'text-blue-400',pdfAccent:'text-blue-700'},{label:'Net Rating',value:agg.adv.netRtg??'—',sub:`${agg.adv.offRtg??'—'} ORtg / ${agg.adv.defRtg??'—'} DRtg`,accent:'text-amber-400',pdfAccent:'text-amber-700'}];
  const last5=scoredGames.slice(-5).reverse().map(row=>({res:Number(row.pts)>Number(row.oppPts)?'W':Number(row.pts)<Number(row.oppPts)?'L':'T',date:Number.isNaN(Date.parse(row.date))?'—':new Date(row.date).toLocaleDateString('en-GB',{day:'2-digit',month:'short'}),opp:row.opp,score:`${row.pts} - ${row.oppPts}`}));
  const report={team,competition:_vrcFilters.competition||'All Competitions',level:_vrcFilters.level||'All Levels',gender:_vrcFilters.gender||'All Genders',year:_vrcFilters.year||new Date().getFullYear(),type:'overview',games:matchRows,performers,kpis,last5,fourFactors:factors,efficiencyCards:efficiency,shootingBreakdown:shooting,netRtg:agg.adv.netRtg,offRtg:agg.adv.offRtg,defRtg:agg.adv.defRtg,factors,efficiency,shooting,highlights,matchTrend,mode:_vrcBoxMode,gp:agg.gp,rows:enrichedPlayers.map(p=>({...p,fg:`${p.fgm}/${p.fga}`,three:`${p.pm3}/${p.pa3}`,ft:`${p.ftm}/${p.fta}`,eff:p.eff}))};
  if(_vrcSection==='Team Analytics')report.type='analytics';
  if(_vrcSection==='Team Trends')report.type='trends';
  if(_vrcSection==='Box Score'){report.type='boxscore';report.boxScorePlayers=enrichedPlayers.map(p=>({no:p.no,name:p.name,gp:p.gp,min:p.min,pts:p.pts,fgm:p.fgm,fga:p.fga,fgPct:p.fga?p.fgm/p.fga*100:0,tpm:p.pm3,tpa:p.pa3,threePct:p.pa3?p.pm3/p.pa3*100:0,ftm:p.ftm,fta:p.fta,ftPct:p.fta?p.ftm/p.fta*100:0,orb:p.orb||0,drb:p.drb||0,ast:p.ast,stl:p.stl,blk:p.blk,tov:p.tov,eff:p.eff}));report.total={pts:agg.ts.pts,fg:`${agg.ts.fgm}/${agg.ts.fga}`,three:`${agg.ts.pm3}/${agg.ts.pa3}`,ft:`${agg.ts.ftm}/${agg.ts.fta}`,reb:agg.ts.trb,ast:agg.ts.ast,stl:agg.ts.stl,blk:agg.ts.blk,tov:agg.ts.tov,eff:agg.ts.pts+agg.ts.trb+agg.ts.ast+agg.ts.stl+agg.ts.blk-agg.ts.tov};report.average=Object.fromEntries(Object.entries(report.total).map(([key,value])=>[key,typeof value==='number'?(value/gp).toFixed(1):String(value).split('/').map(part=>(Number(part)/gp).toFixed(1)).join('/')]));}
  if(_vrcSection==='Shooting Chart')Object.assign(report,await buildVrcShotChart(games,team));
  return report;
}

async function buildVrcShotChart(games,team){
  const cached=await Promise.all(games.map(({view})=>{const gs=_vrcData.gsByMatch[view.m.id]||{};const id=gs.gsMatchId||gs.matchId||gs.gs_match_id||view.m.gs_match_id||_vrcData.gsIdByMatchId[view.m.id];return id?txGetAll('match_shots','gs_match_id',String(id)):[];}));
  const shots=cached.flat().filter(shot=>!shot.team_name||shot.team_name.toLowerCase()===team.toLowerCase());
  const group=list=>{const made=list.filter(s=>s.made).length;return {label:'',value:list.length?`${(made/list.length*100).toFixed(1)}%`:'N/A',sub:`${made} / ${list.length} FGM-FGA`};};
  const threes=shots.filter(s=>/3/i.test(s.shot_type||'')),twos=shots.filter(s=>!(/3/i.test(s.shot_type||''))),paint=twos.filter(s=>{const x=(Number(s.norm_x)||0)*(Number(s.norm_x)<=1?2800:1),y=(Number(s.norm_y)||0)*(Number(s.norm_y)<=1?1500:1);return Math.min(Math.hypot(x-157.5,y-750),Math.hypot(x-2642.5,y-750))<=400;});
  const accents=[['text-white','text-slate-900'],['text-emerald-400','text-emerald-700'],['text-blue-400','text-blue-700'],['text-amber-400','text-amber-700']];
  const summary=[['Overall FG%',shots],['2PT FG%',twos],['3PT FG%',threes],['Paint FG%',paint]].map(([label,list],i)=>({...group(list),label,accent:accents[i][0],pdfAccent:accents[i][1]}));
  const svg=_vrcCourtMode==='dots'?fullCourtSvg(shots):heatCourtSvg(shots);
  return {type:'shotchart',summary,shotSummary:summary,court:svg,courtMode:_vrcCourtMode};
}

function fullCourtSvg(shots){const dots=shots.map(s=>{let x=Number(s.norm_x)||0,y=Number(s.norm_y)||0;if(x<=1)x*=2800;if(y<=1)y*=1500;y=1500-y;return s.made?`<circle cx="${Math.max(0,Math.min(2800,x))}" cy="${Math.max(0,Math.min(1500,y))}" r="14" fill="#10b981" fill-opacity=".92" stroke="#064e3b" stroke-width="3"/>`:`<g stroke="#f43f5e" stroke-width="4.5" stroke-linecap="round"><path d="M${x-11} ${y-11}l22 22m0-22-22 22"/></g>`;}).join('');return `<div class="court-frame"><svg viewBox="0 0 2800 1500" style="width:100%;height:auto;display:block" xmlns="http://www.w3.org/2000/svg"><rect width="2800" height="1500" fill="#0c1426"/><rect x="6" y="6" width="2788" height="1488" rx="12" fill="none" stroke="#33507d" stroke-width="6"/><line x1="1400" y1="6" x2="1400" y2="1494" stroke="#33507d" stroke-width="5"/><circle cx="1400" cy="750" r="180" fill="none" stroke="#33507d" stroke-width="5"/><circle cx="1400" cy="750" r="14" fill="#33507d"/><rect x="6" y="505" width="580" height="490" fill="#111d36" fill-opacity=".65" stroke="#33507d" stroke-width="5"/><path d="M586 570A180 180 0 0 1 586 930M586 570A180 180 0 0 0 586 930" fill="none" stroke="#33507d" stroke-width="5" stroke-dasharray="0 0 18 14"/><path d="M157.5 625A125 125 0 0 1 157.5 875" fill="none" stroke="#33507d" stroke-width="5"/><rect x="2214" y="505" width="580" height="490" fill="#111d36" fill-opacity=".65" stroke="#33507d" stroke-width="5"/><path d="M2214 570A180 180 0 0 0 2214 930M2214 570A180 180 0 0 1 2214 930" fill="none" stroke="#33507d" stroke-width="5" stroke-dasharray="18 14"/><path d="M2642.5 625A125 125 0 0 0 2642.5 875" fill="none" stroke="#33507d" stroke-width="5"/><path d="M6 90L299 90A675 675 0 0 1 299 1410L6 1410M2794 90L2501 90A675 675 0 0 0 2501 1410L2794 1410" fill="none" stroke="#33507d" stroke-width="6"/><line x1="120" y1="660" x2="120" y2="840" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/><circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/><line x1="2680" y1="660" x2="2680" y2="840" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/><circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>${dots}</svg></div>`;}
function heatCourtSvg(shots){const zones=Array.from({length:12},(_,i)=>{const col=i%4,row=Math.floor(i/4),list=shots.filter(s=>{let x=Number(s.norm_x)||0,y=Number(s.norm_y)||0;if(x<=1)x*=1500;if(y<=1)y*=1200;return Math.min(3,Math.floor(x/375))===col&&Math.min(2,Math.floor(y/400))===row;}),made=list.filter(s=>s.made).length,pct=list.length?(made/list.length*100).toFixed(1):'—',colors=['#ef4444','#f59e0b','#0284c7','#eab308','#f97316','#0891b2','#2563eb','#f97316','#eab308','#ef4444','#0284c7','#2563eb'];const x=col*375,y=row*400;return `<g><rect x="${x}" y="${y}" width="375" height="400" fill="${colors[i]}" fill-opacity=".35" stroke="#33507d"/><text x="${x+187}" y="${y+180}" fill="#fff" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="44" font-weight="800">${pct}${list.length?'%':''}</text><text x="${x+187}" y="${y+230}" fill="#cbd5e1" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="24">${made}/${list.length}</text></g>`;}).join('');return `<div class="court-frame-half"><svg viewBox="0 0 1500 1200" style="width:100%;height:auto;display:block" xmlns="http://www.w3.org/2000/svg"><rect width="1500" height="1200" fill="#0c1426"/>${zones}<path d="M90 0L90 299A675 675 0 0 0 1410 299L1410 0M505 0H995V580H505ZM570 580A180 180 0 0 0 930 580M570 580A180 180 0 0 1 930 580M90 299A675 675 0 0 0 1410 299" fill="none" stroke="#33507d" stroke-width="6"/><rect x="4" y="4" width="1492" height="1192" rx="10" fill="none" stroke="#33507d" stroke-width="6"/></svg></div>`;}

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
