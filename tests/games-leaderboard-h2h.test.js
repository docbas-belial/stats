import { describe, it, expect, beforeEach } from 'vitest';
import { state } from '../src/js/config/state.js';

function setupGlobals() {
  const tabContent = { innerHTML: '' };
  globalThis.window = { _gamesCtx: null };
  globalThis.document = {
    getElementById: id => (id === 'games-tab-content' ? tabContent : null),
  };
  globalThis.BSM_LEVELS = ['Junior High School', 'Senior High School', 'Club', 'University', 'Pro'];
  globalThis.BSM_CLUB_AGES = ['U12', 'U14', 'U16', 'U18'];
  globalThis.toast = () => {};
  return tabContent;
}

function buildCtx() {
  const completed = [
    {
      id: 'm1',
      date: '2026-01-10',
      competition: 'DBL',
      home_team: 'Team A',
      opponent: 'Team C',
      home_score: 70,
      away_score: 60,
      status: 'completed',
    },
    {
      id: 'm2',
      date: '2026-01-15',
      competition: 'DBL',
      home_team: 'Team A',
      opponent: 'Team B',
      home_score: 65,
      away_score: 72,
      status: 'completed',
    },
    {
      id: 'm3',
      date: '2026-01-20',
      competition: 'DBL',
      home_team: 'Team B',
      opponent: 'Team D',
      home_score: 80,
      away_score: 55,
      status: 'completed',
    },
  ];
  const metaByMatch = {
    m1: { year: '2026', level: 'Senior High School', ageGroup: '', gender: 'Putra' },
    m2: { year: '2026', level: 'Senior High School', ageGroup: '', gender: 'Putra' },
    m3: { year: '2026', level: 'Senior High School', ageGroup: '', gender: 'Putra' },
  };
  const gsMap = {
    m1: {
      homeBox: [
        { name: 'Adi', pts: 24, fgm: 9, fga: 15, pm2: 6, pa2: 10, pm3: 3, pa3: 5, ftm: 3, fta: 4, orb: 1, drb: 4, ast: 4, stl: 2, blk: 1, tov: 2, pf: 1 },
        { name: 'Bench1', pts: 3, fgm: 1, fga: 1, pm2: 0, pa2: 0, pm3: 1, pa3: 1, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0 },
      ],
      awayBox: [
        { name: 'Candra', pts: 18, fgm: 7, fga: 14, pm2: 5, pa2: 10, pm3: 2, pa3: 4, ftm: 2, fta: 2, orb: 2, drb: 3, ast: 3, stl: 1, blk: 0, tov: 1, pf: 2 },
      ],
    },
    m2: {
      homeBox: [
        { name: 'Adi', pts: 12, fgm: 4, fga: 10, pm2: 4, pa2: 8, pm3: 0, pa3: 2, ftm: 4, fta: 4, orb: 1, drb: 2, ast: 2, stl: 1, blk: 0, tov: 1, pf: 2 },
      ],
      awayBox: [
        { name: 'Budi', pts: 28, fgm: 10, fga: 16, pm2: 7, pa2: 11, pm3: 3, pa3: 5, ftm: 5, fta: 6, orb: 2, drb: 6, ast: 6, stl: 3, blk: 2, tov: 1, pf: 1 },
      ],
    },
    m3: {
      homeBox: [
        { name: 'Budi', pts: 14, fgm: 5, fga: 10, pm2: 4, pa2: 7, pm3: 1, pa3: 3, ftm: 3, fta: 4, orb: 1, drb: 5, ast: 4, stl: 1, blk: 1, tov: 2, pf: 2 },
      ],
      awayBox: [
        { name: 'Doni', pts: 15, fgm: 6, fga: 12, pm2: 5, pa2: 9, pm3: 1, pa3: 3, ftm: 2, fta: 2, orb: 1, drb: 2, ast: 2, stl: 0, blk: 0, tov: 2, pf: 3 },
      ],
    },
  };
  return {
    completed,
    metaByMatch,
    gsMap,
    events: [],
    players: [],
    rosters: [],
    pmsMap: {},
    defaultTeamName: 'My Team',
  };
}

describe('Competition Leaderboard (Per Game vs Total & eFG% min FGA)', () => {
  let renderLeaderboardTab;
  let setLeaderboardField;
  let tabContent;
  let ctx;

  beforeEach(async () => {
    tabContent = setupGlobals();
    state.gamesScope = { year: '', competition: 'DBL', level: '', ageGroup: '', gender: '' };
    ctx = buildCtx();
    globalThis.window._gamesCtx = ctx;
    const mod = await import('../src/js/views/competition/matches-leaderboard.js');
    renderLeaderboardTab = mod.renderLeaderboardTab;
    setLeaderboardField = mod.setLeaderboardField;
    setLeaderboardField('mode', 'per_game');
    setLeaderboardField('category', 'ppg');
    setLeaderboardField('qualifiedOnly', true);
  });

  it('switches between Per Game and Total modes with appropriate labels and totals', () => {
    const perGameHtml = renderLeaderboardTab(ctx);
    expect(perGameHtml).toContain('Stocks/G');
    expect(perGameHtml).toContain('Competition Leaderboard — Points Per Game');
    // Budi: (28+14)/2 = 21.0 PPG, Adi: (24+12)/2 = 18.0 PPG
    expect(globalThis.window._lbRows[0].name).toBe('Budi');
    expect(globalThis.window._lbRows[0].ppg).toBeCloseTo(21.0);

    setLeaderboardField('mode', 'total');
    const totalHtml = tabContent.innerHTML;
    expect(totalHtml).toContain('PTS');
    expect(totalHtml).toContain('Total EFF');
    expect(totalHtml).toContain('Competition Leaderboard — Total Points');
    // Budi: 42 PTS, Adi: 36 PTS
    expect(globalThis.window._lbRows[0].pts).toBe(42);
    expect(totalHtml).toContain('>42<');
  });

  it('filters out low-FGA players on eFG% and displays FGM/FGA in podium and table', () => {
    setLeaderboardField('category', 'efg');
    const html = tabContent.innerHTML;

    // Bench1 has 1/1 FGA (150% eFG%) so must be excluded by min FGA filter (5 FGA for minGp=1, maxGp=2)
    expect(globalThis.window._lbRows.some(p => p.name === 'Bench1')).toBe(false);
    expect(html).not.toContain('Bench1');
    expect(html).toContain('min 5 FGA');
    // Budi has 26 FGA
    expect(html).toContain('26 FGA');
    expect(html).toContain('(26 FGA)');
  });

  it('supports TS% (min FGA qualified) and AST/TO categories, Gold/Silver/Bronze podium, and sticky Player column', () => {
    setLeaderboardField('category', 'ts');
    const tsHtml = tabContent.innerHTML;
    expect(tsHtml).toContain('Competition Leaderboard — True Shooting %');
    expect(tsHtml).toContain('min 5 FGA');
    expect(globalThis.window._lbRows.some(p => p.name === 'Bench1')).toBe(false);
    expect(tsHtml).toContain('sticky left-0');
    expect(tsHtml).toContain('>Player<');
    expect(tsHtml).not.toContain('(Sticky)');
    expect(tsHtml).toContain('border-l-yellow-400');
    expect(tsHtml).toContain('EFF/G');

    setLeaderboardField('category', 'ast_to');
    const astToHtml = tabContent.innerHTML;
    expect(astToHtml).toContain('Competition Leaderboard — Assist-to-Turnover Ratio');
    expect(astToHtml).toContain('AST/TO');

    // No duplicate stat columns when PPG is active
    setLeaderboardField('category', 'ppg');
    const ppgHtml = tabContent.innerHTML;
    const theadHtml = ppgHtml.split('<thead>')[1].split('</thead>')[0];
    expect((theadHtml.match(/PPG<\/th>/g) || []).length).toBe(1);
    expect(ppgHtml).not.toContain('Click player name for profile stats');
    expect(ppgHtml).not.toContain('Rank players by per-game or total performance');
    // Podium secondary stat line excludes active category (PPG)
    const firstPodiumSecondary = ppgHtml.split('class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100"')[1].split('</div>')[1];
    expect(firstPodiumSecondary).toContain('FG%');
    expect(firstPodiumSecondary).toContain('EFF/G');
    expect(firstPodiumSecondary).not.toContain('PPG');

    setLeaderboardField('category', 'eff');
    const effHtml = tabContent.innerHTML;
    const effPodiumSecondary = effHtml.split('class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100"')[1].split('</div>')[1];
    expect(effPodiumSecondary).toContain('PPG');
    expect(effPodiumSecondary).not.toContain('EFF/G');
  });

  it('enforces FIBA minGp qualification in Per Game mode, AST volume threshold on AST/TO, and skips minGp in Total mode', () => {
    const completed = [];
    const metaByMatch = {};
    const gsMap = {};
    for (let i = 1; i <= 5; i++) {
      const id = `t${i}`;
      completed.push({
        id,
        date: `2026-02-0${i}`,
        competition: 'DBL',
        home_team: 'Alpha',
        opponent: 'Beta',
        home_score: 70,
        away_score: 60,
        status: 'completed',
      });
      metaByMatch[id] = { year: '2026', level: 'Senior High School', ageGroup: '', gender: 'Putra' };
      const homeBox = [
        { name: 'Ironman', pts: 15, fgm: 6, fga: 10, pm2: 4, pa2: 7, pm3: 2, pa3: 3, ftm: 1, fta: 2, orb: 1, drb: 3, ast: 2, stl: 1, blk: 0, tov: 1, pf: 1 },
      ];
      if (i <= 4) {
        homeBox.push({ name: 'FourGpStar', pts: 22, fgm: 9, fga: 14, pm2: 6, pa2: 9, pm3: 3, pa3: 5, ftm: 1, fta: 2, orb: 1, drb: 2, ast: 1, stl: 1, blk: 0, tov: 1, pf: 1 });
      }
      if (i <= 2) {
        homeBox.push({ name: 'TwoGpSpark', pts: 30, fgm: 12, fga: 18, pm2: 9, pa2: 12, pm3: 3, pa3: 6, ftm: 3, fta: 4, orb: 2, drb: 2, ast: 0, stl: 1, blk: 0, tov: 1, pf: 1 });
      }
      if (i === 1) {
        homeBox.push({ name: 'OneAstGuy', pts: 5, fgm: 2, fga: 4, pm2: 2, pa2: 4, pm3: 0, pa3: 0, ftm: 1, fta: 2, orb: 0, drb: 1, ast: 1, stl: 0, blk: 0, tov: 0, pf: 0 });
      }
      gsMap[id] = { homeBox, awayBox: [] };
    }
    const fibaCtx = { ...ctx, completed, metaByMatch, gsMap };
    globalThis.window._gamesCtx = fibaCtx;

    // maxGp = 5 => minGp = ceil(5 * 0.5) = 3, minFga = max(5, 3*3) = 9, minAst = max(3, ceil(3*1.5)) = 5
    setLeaderboardField('mode', 'per_game');
    setLeaderboardField('category', 'ppg');
    setLeaderboardField('qualifiedOnly', true);
    const qualHtml = tabContent.innerHTML;
    expect(qualHtml).toContain('Qualified (≥3 GP)');
    expect(qualHtml).toContain('2 qualified players (min 3 GP)');
    expect(globalThis.window._lbRows.map(p => p.name)).toEqual(['FourGpStar', 'Ironman']);

    // All Players toggle brings back TwoGpSpark (30 PPG)
    setLeaderboardField('qualifiedOnly', false);
    expect(globalThis.window._lbRows[0].name).toBe('TwoGpSpark');

    // Total mode skips minGp filter completely so 4 GP / 2 GP players rank naturally by total points
    setLeaderboardField('qualifiedOnly', true);
    setLeaderboardField('mode', 'total');
    const totalHtml = tabContent.innerHTML;
    expect(totalHtml).not.toContain('Qualified (≥3 GP)');
    expect(globalThis.window._lbRows.map(p => p.name)).toEqual(['FourGpStar', 'Ironman', 'TwoGpSpark', 'OneAstGuy']);

    // AST/TO excludes OneAstGuy (1 AST) and FourGpStar (4 AST < min 5 AST), keeping Ironman (10 AST)
    setLeaderboardField('mode', 'per_game');
    setLeaderboardField('category', 'ast_to');
    const astHtml = tabContent.innerHTML;
    expect(astHtml).toContain('min 5 AST');
    expect(globalThis.window._lbRows.map(p => p.name)).toEqual(['Ironman']);
  });

  it('shows empty state card before any scope filter is selected', () => {
    state.gamesScope = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
    const html = renderLeaderboardTab(ctx);
    expect(html).toContain('Select a Competition or Filter Above');
    expect(globalThis.window._lbRows).toEqual([]);
  });
});

describe('Head-to-Head (Team filters in Compare Players & Match History in Compare Teams)', () => {
  let renderHeadToHeadTab;
  let setH2hField;
  let tabContent;
  let ctx;

  beforeEach(async () => {
    tabContent = setupGlobals();
    state.gamesScope = { year: '', competition: 'DBL', level: '', ageGroup: '', gender: '' };
    ctx = buildCtx();
    globalThis.window._gamesCtx = ctx;
    const mod = await import('../src/js/views/competition/matches-h2h.js');
    renderHeadToHeadTab = mod.renderHeadToHeadTab;
    setH2hField = mod.setH2hField;
    setH2hField('mode', 'teams');
    setH2hField('teamA', '');
    setH2hField('teamB', '');
    setH2hField('playerTeamA', '');
    setH2hField('playerTeamB', '');
    setH2hField('playerA', '');
    setH2hField('playerB', '');
  });

  it('renders side-by-side Match History and Direct Head-to-Head in Compare Teams', () => {
    setH2hField('teamA', 'Team A');
    setH2hField('teamB', 'Team B');
    const html = tabContent.innerHTML;

    expect(html).toContain('Direct Head-to-Head (1)');
    expect(html).toContain('Match History — Team A (2)');
    expect(html).toContain('Match History — Team B (2)');
    expect(html).toContain("openBoxScore('m1')");
    expect(html).toContain("openBoxScore('m2')");
    expect(html).toContain("openBoxScore('m3')");
    expect(html).toContain('>W<');
    expect(html).toContain('>L<');

    // When teams have not met directly, Direct Head-to-Head is omitted
    setH2hField('teamB', 'Team D');
    const noDirectHtml = tabContent.innerHTML;
    expect(noDirectHtml).not.toContain('Direct Head-to-Head');
    expect(noDirectHtml).toContain('Match History — Team A (2)');
    expect(noDirectHtml).toContain('Match History — Team D (1)');
  });

  it('pre-selects Team A & Team B in Compare Players and filters player dropdowns by team', () => {
    setH2hField('teamA', 'Team A');
    setH2hField('teamB', 'Team B');
    setH2hField('mode', 'players');
    const html = tabContent.innerHTML;

    // Team A & Team B dropdowns exist and pre-selected
    expect(html).toContain('All Teams');
    expect(html).toContain('<option value="Team A" selected>Team A</option>');
    expect(html).toContain('<option value="Team B" selected>Team B</option>');

    // Player A dropdown should contain Adi (Team A) but not Budi (Team B)
    const playerASelect = html.split("setH2hField('playerA'")[1].split('</select>')[0];
    expect(playerASelect).toContain('Adi (Team A)');
    expect(playerASelect).not.toContain('Budi (Team B)');

    // Player B dropdown should contain Budi (Team B) but not Adi (Team A)
    const playerBSelect = html.split("setH2hField('playerB'")[1].split('</select>')[0];
    expect(playerBSelect).toContain('Budi (Team B)');
    expect(playerBSelect).not.toContain('Adi (Team A)');

    // User can freely switch Team A to All Teams
    setH2hField('playerTeamA', '');
    const allTeamsHtml = renderHeadToHeadTab(ctx);
    const playerASelectAll = allTeamsHtml.split("setH2hField('playerA'")[1].split('</select>')[0];
    expect(playerASelectAll).toContain('Adi (Team A)');
    expect(playerASelectAll).toContain('Budi (Team B)');
  });

  it('renders clean section titles, swap button, Tale of the Tape banner, and player shot comparison', async () => {
    const mod = await import('../src/js/views/competition/matches-h2h.js');
    setH2hField('teamA', 'Team A');
    setH2hField('teamB', 'Team B');
    const teamHtml = tabContent.innerHTML;
    expect(teamHtml).toContain('Four Factors');
    expect(teamHtml).not.toContain('Four Factors (Offense & Defense)');
    expect(teamHtml).toContain('Top 5 Players');
    expect(teamHtml).toContain('Tale of the Tape');
    expect(teamHtml).toContain('lg:grid-cols-2');
    expect(teamHtml).toContain('swapH2hTeams()');

    mod.swapH2hTeams();
    const swappedHtml = tabContent.innerHTML;
    expect(swappedHtml).toContain('Match History — Team B (2)');

    // Switch to Compare Players with shot coordinates
    ctx.matchShots = [
      { match_id: 'm1', team_name: 'Team A', player_name: 'Adi', nx: 12, ny: 50, made: true },
      { match_id: 'm2', team_name: 'Team B', player_name: 'Budi', nx: 25, ny: 30, made: false },
    ];
    setH2hField('mode', 'players');
    setH2hField('playerTeamA', '');
    setH2hField('playerTeamB', '');
    const adiKey = 'name:adi@team a';
    const budiKey = 'name:budi@team b';
    setH2hField('playerA', adiKey);
    setH2hField('playerB', budiKey);
    const pHtml = tabContent.innerHTML;
    expect(pHtml).toContain('Stocks/G');
    expect(pHtml).toContain('AST/TO');
    expect(pHtml).toContain('3PAr');
    expect(pHtml).toContain('FTr');
    expect(pHtml).toContain('Shot Location Comparison');
    expect(pHtml).toContain('Dots');
    expect(pHtml).toContain('Heatmap + %');

    setH2hField('shotMode', 'heatmap');
    expect(tabContent.innerHTML).toContain('FG% vs Avg:');
  });

  it('shows empty state card before any scope filter is selected', () => {
    state.gamesScope = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
    const html = renderHeadToHeadTab(ctx);
    expect(html).toContain('Select a Competition or Filter Above');
  });
});
