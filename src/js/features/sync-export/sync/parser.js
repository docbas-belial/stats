function _normalizeGeniusCompUrl(rawUrl) {
  if (!rawUrl) return null;
  const clean = rawUrl.trim();
  const m = clean.match(/^(https?:\/\/[^/]+\/[^/]+\/[^/]+\/competition\/\d+)/i);
  if (m) return { baseUrl: m[1], compId: m[1].match(/(\d+)$/)[1] };
  return null;
}

async function _fetchGeniusDoc(url, { retries = 2, retryDelayMs = 500, fetchFn = fetch } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchFn(url, { mode: 'cors' });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} while fetching ${url}`);
        const retryableStatus = res.status === 429 || res.status >= 500;
        if (!retryableStatus) err._nonRetryable = true;
        throw err;
      }
      const html = await res.text();
      return new DOMParser().parseFromString(html, 'text/html');
    } catch (err) {
      lastErr = err;
      if (err?._nonRetryable || attempt >= retries) throw err;
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }
  throw lastErr;
}

function _parseGeniusMinutes(str) {
  if (!str) return null;
  const s = str.trim();
  if (!s || s === '-' || s === 'DNP') return null;
  if (s.includes(':')) {
    const [mm, ss] = s.split(':').map(n => parseInt(n, 10) || 0);
    return Number((mm + ss / 60).toFixed(2));
  }
  const num = parseFloat(s);
  return isNaN(num) ? null : num;
}

function _parseGeniusDate(raw) {
  if (!raw) return now();
  const d = new Date(raw.trim());
  if (!isNaN(d.getTime())) return d.toISOString();
  return now();
}

function _extractTeamIdFromHref(href) {
  if (!href) return null;
  const m = href.match(/\/team\/(\d+)/);
  return m ? m[1] : null;
}

function _parseScheduleDoc(doc, baseUrl, compId) {
  // Competition name
  let compName = '';
  const h1 = doc.querySelector('h1, .comp-name, .competition-title, .page-title');
  if (h1) compName = h1.textContent.replace(/\s+/g, ' ').trim();
  if (!compName) {
    const titleEl = doc.querySelector('title');
    compName = titleEl ? titleEl.textContent.replace(/\s+/g, ' ').trim() : '';
  }
  if (!compName) compName = `Competition #${compId}`;

  const teamMap = new Map();
  const matches = [];

  const wraps = doc.querySelectorAll('.match-wrap');
  wraps.forEach(wrap => {
    const rawId = wrap.getAttribute('id') || '';
    let gsMatchId = rawId.replace(/^extfix_/, '').trim();

    const matchLinkEl = wrap.querySelector('a[href*="/match/"]');
    const matchHref = matchLinkEl ? matchLinkEl.getAttribute('href') : '';
    if (!gsMatchId && matchHref) {
      const mm = matchHref.match(/\/match\/(\d+)/);
      if (mm) gsMatchId = mm[1];
    }
    if (!gsMatchId) return;

    const cls = wrap.className || '';
    let status = 'scheduled';
    if (cls.includes('STATUS_COMPLETE')) status = 'completed';
    else if (cls.includes('STATUS_LIVE') || cls.includes('STATUS_IN_PROGRESS')) status = 'live';

    const timeEl = wrap.querySelector('.match-time span');
    const rawDate = timeEl ? timeEl.textContent.trim() : '';
    const dateIso = _parseGeniusDate(rawDate);

    const venueEl = wrap.querySelector('.venuename');
    const venue = venueEl ? venueEl.textContent.replace(/\s+/g, ' ').trim() : '';

    const homeWrap = wrap.querySelector('.home-team');
    const awayWrap = wrap.querySelector('.away-team');

    const homeName = homeWrap?.querySelector('.team-name-full')?.textContent?.replace(/\s+/g, ' ').trim()
      || homeWrap?.querySelector('.teamnames')?.textContent?.replace(/\s+/g, ' ').trim()
      || 'Home';
    const awayName = awayWrap?.querySelector('.team-name-full')?.textContent?.replace(/\s+/g, ' ').trim()
      || awayWrap?.querySelector('.teamnames')?.textContent?.replace(/\s+/g, ' ').trim()
      || 'Away';

    const homeHref = homeWrap?.querySelector('a[href*="/team/"]')?.getAttribute('href') || '';
    const awayHref = awayWrap?.querySelector('a[href*="/team/"]')?.getAttribute('href') || '';
    const homeTeamId = _extractTeamIdFromHref(homeHref);
    const awayTeamId = _extractTeamIdFromHref(awayHref);

    if (homeTeamId && homeName) teamMap.set(homeTeamId, homeName);
    if (awayTeamId && awayName) teamMap.set(awayTeamId, awayName);

    const homeScoreRaw = homeWrap?.querySelector('.homescore .fake-cell, .homescore')?.textContent?.trim() ?? '';
    const awayScoreRaw = awayWrap?.querySelector('.awayscore .fake-cell, .awayscore')?.textContent?.trim() ?? '';
    const homeScore = homeScoreRaw !== '' && !isNaN(parseInt(homeScoreRaw, 10)) ? parseInt(homeScoreRaw, 10) : null;
    const awayScore = awayScoreRaw !== '' && !isNaN(parseInt(awayScoreRaw, 10)) ? parseInt(awayScoreRaw, 10) : null;

    matches.push({
      gsMatchId,
      status,
      rawDate,
      dateIso,
      venue,
      homeTeamId,
      homeName,
      awayTeamId,
      awayName,
      homeScore,
      awayScore,
      matchBaseUrl: `${baseUrl}/match/${gsMatchId}`,
    });
  });

  const teams = [...teamMap.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { compId, compUrl: baseUrl, compName, teams, matches };
}

function _parseBoxScoreDoc(doc) {
  const tables = [...doc.querySelectorAll('table.tableClass.footable, .boxscore table')];
  // Ambil maksimal 2 tabel utama (Home & Away)
  const teamTables = [];
  for (const tbl of tables.slice(0, 2)) {
    const ths = [...tbl.querySelectorAll('thead th')].map(th => th.textContent.trim().toLowerCase());
    const idxOf = (...names) => {
      for (const n of names) {
        const i = ths.indexOf(n.toLowerCase());
        if (i !== -1) return i;
      }
      return -1;
    };

    const iNo = idxOf('no', '#');
    const iName = idxOf('player', 'name');
    const iMin = idxOf('mins', 'min');
    const iPts = idxOf('pts');
    const iFga = idxOf('fga');
    const iFgm = idxOf('fgm');
    const i2pa = idxOf('2pa');
    const i2pm = idxOf('2pm');
    const i3pa = idxOf('3pa');
    const i3pm = idxOf('3pm');
    const iFta = idxOf('fta');
    const iFtm = idxOf('ftm');
    const iOrb = idxOf('off', 'orb');
    const iDrb = idxOf('def', 'drb');
    const iReb = idxOf('reb', 'trb');
    const iAst = idxOf('ast');
    const iTo = idxOf('to', 'tov');
    const iStl = idxOf('stl');
    const iBlk = idxOf('blk');
    const iPf = idxOf('pf');
    const iEff = idxOf('eff');

    const players = [];
    const rows = tbl.querySelectorAll('tbody tr');
    rows.forEach(tr => {
      const tds = [...tr.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim());
      if (!tds.length) return;
      const name = iName !== -1 ? tds[iName] : '';
      if (!name || /^(totals?|team|coach)/i.test(name)) return;

      const numRaw = iNo !== -1 ? tds[iNo] : '';
      const number = numRaw !== '' && !isNaN(parseInt(numRaw, 10)) ? parseInt(numRaw, 10) : null;
      const intAt = idx => (idx !== -1 && tds[idx] !== undefined ? (parseInt(tds[idx], 10) || 0) : 0);
      const floatAt = idx => (idx !== -1 && tds[idx] !== undefined ? (parseFloat(tds[idx]) || 0) : 0);

      const pm2 = intAt(i2pm), pa2 = intAt(i2pa);
      const pm3 = intAt(i3pm), pa3 = intAt(i3pa);
      const ftm = intAt(iFtm), fta = intAt(iFta);
      const fgm = iFgm !== -1 ? intAt(iFgm) : (pm2 + pm3);
      const fga = iFga !== -1 ? intAt(iFga) : (pa2 + pa3);
      const orb = intAt(iOrb), drb = intAt(iDrb);
      const trb = iReb !== -1 ? intAt(iReb) : (orb + drb);

      players.push({
        number,
        name,
        minutes: _parseGeniusMinutes(iMin !== -1 ? tds[iMin] : ''),
        minsText: iMin !== -1 ? tds[iMin] : '00:00',
        pts: intAt(iPts),
        fgm, fga,
        pm2, pa2,
        pm3, pa3,
        ftm, fta,
        orb, drb, trb,
        ast: intAt(iAst),
        tov: intAt(iTo),
        stl: intAt(iStl),
        blk: intAt(iBlk),
        pf: intAt(iPf),
        eff: floatAt(iEff),
      });
    });

    teamTables.push(players);
  }

  return {
    homePlayers: teamTables[0] || [],
    awayPlayers: teamTables[1] || [],
  };
}

function _parseShotChartDoc(doc, homeTeamId, awayTeamId, swapped) {
  const shots = [];
  const markers = doc.querySelectorAll('.shot-chart .sc_img');
  markers.forEach(el => {
    const title = (el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    const cls = el.className || '';

    // Filter out non-FG events (fouls, free throws, turnovers, rebounds, etc.) that can appear in Genius Sports shotchart
    if (/\b(foul|1pt|free\s*throw|turnover|rebound|steal|block|assist|substitution|timeout|jump\s*ball)\b/i.test(title) && !/\b(2pt|3pt)\b/i.test(title)) return;

    const style = el.getAttribute('style') || '';
    const topMatch = style.match(/top:\s*([\d.]+)%/i);
    const leftMatch = style.match(/left:\s*([\d.]+)%/i);
    if (!topMatch || !leftMatch) return;

    const top = parseFloat(topMatch[1]);
    const left = parseFloat(leftMatch[1]);

    const perMatch = cls.match(/\bsc_per_(\d+)\b/);
    const period = perMatch ? parseInt(perMatch[1], 10) : 1;

    const tnMatch = cls.match(/\bsc_tn(\d+)\b/);
    const gsTeamId = tnMatch ? tnMatch[1] : null;

    let side = 'home';
    if (gsTeamId && awayTeamId && gsTeamId === awayTeamId) side = swapped ? 'home' : 'away';
    else if (gsTeamId && homeTeamId && gsTeamId === homeTeamId) side = swapped ? 'away' : 'home';
    else if (cls.includes('black_')) side = swapped ? 'home' : 'away';
    else if (cls.includes('white_')) side = swapped ? 'away' : 'home';

    const made = cls.includes('_made') || /\b1\s*$/.test(title);
    const is3pt = /\b3pt\b/i.test(title);

    // Parse "22, Ahmad Reizo Rauf ALTHAF, 2pt pullupjumpshot 1"
    let playerNo = '';
    let playerName = '';
    let shotDesc = title;
    const parts = title.split(',').map(s => s.trim());
    if (parts.length >= 3) {
      playerNo = parts[0];
      playerName = parts[1];
      shotDesc = parts.slice(2).join(', ').replace(/\s+[01]\s*$/, '').trim();
    }

    shots.push({
      top,
      left,
      period,
      side,
      made,
      is3pt,
      playerNo,
      playerName,
      shotDesc,
      gsTeamId,
    });
  });
  return shots;
}

function _sumPlayersToOppStats(players) {
  const sum = { pts: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0 };
  for (const p of players) {
    sum.pts += p.pts || 0;
    sum.pm2 += p.pm2 || 0; sum.pa2 += p.pa2 || 0;
    sum.pm3 += p.pm3 || 0; sum.pa3 += p.pa3 || 0;
    sum.ftm += p.ftm || 0; sum.fta += p.fta || 0;
    sum.orb += p.orb || 0; sum.drb += p.drb || 0;
    sum.ast += p.ast || 0; sum.stl += p.stl || 0;
    sum.blk += p.blk || 0; sum.tov += p.tov || 0;
    sum.pf += p.pf || 0;
  }
  return sum;
}

function _buildEventsFromBoxScore(matchId, teamSide, statsList, playerIdMap, createdAt) {
  const events = [];
  const pushN = (n, type, pid) => {
    for (let i = 0; i < n; i++) {
      events.push({
        id: uuid(),
        match_id: matchId,
        period: 1,
        player_id: pid,
        team: teamSide,
        type,
        voided: false,
        source: 'genius_sports',
        created_at: createdAt,
      });
    }
  };

  for (const s of statsList) {
    const nameKey = s?.name?.trim().toLowerCase() || '';
    if (playerIdMap && !nameKey) continue;
    const pid = playerIdMap ? (playerIdMap[nameKey] || null) : null;
    pushN(s.pm2 || 0, '2PM', pid);
    pushN(Math.max(0, (s.pa2 || 0) - (s.pm2 || 0)), '2PA', pid);
    pushN(s.pm3 || 0, '3PM', pid);
    pushN(Math.max(0, (s.pa3 || 0) - (s.pm3 || 0)), '3PA', pid);
    pushN(s.ftm || 0, 'FTM', pid);
    pushN(Math.max(0, (s.fta || 0) - (s.ftm || 0)), 'FTA', pid);
    pushN(s.orb || 0, 'ORB', pid);
    pushN(s.drb || 0, 'DRB', pid);
    pushN(s.ast || 0, 'AST', pid);
    pushN(s.stl || 0, 'STL', pid);
    pushN(s.blk || 0, 'BLK', pid);
    pushN(s.tov || 0, 'TOV', pid);
    pushN(s.pf || 0, 'PF', pid);
  }
  return events;
}

export {
  _normalizeGeniusCompUrl,
  _fetchGeniusDoc,
  _parseGeniusMinutes,
  _parseGeniusDate,
  _extractTeamIdFromHref,
  _parseScheduleDoc,
  _parseBoxScoreDoc,
  _parseShotChartDoc,
  _sumPlayersToOppStats,
  _buildEventsFromBoxScore,
};
