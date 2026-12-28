function _cleanPlayerLabel(str) {
  return String(str || '').trim().replace(/^[.\u2022]+\s*/, '').replace(/\s+/g, ' ');
}

function _normTokenStr(str) {
  return _cleanPlayerLabel(str).toLowerCase();
}

function _isSameTeamName(a, b) {
  const na = _normTokenStr(a);
  const nb = _normTokenStr(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function _arePlayerNamesCompatible(rawA, rawB, sameJersey = false) {
  const a = _normTokenStr(rawA);
  const b = _normTokenStr(rawB);
  if (!a || !b) return false;
  if (a === b) return true;

  const tokA = a.split(' ');
  const tokB = b.split(' ');
  if (tokA.length === 1 || tokB.length === 1) {
    const short = tokA.length === 1 ? tokA : tokB;
    const long = tokA.length === 1 ? tokB : tokA;
    return short.every(token => long.includes(token));
  }
  if (tokA.length < 2 || tokB.length < 2) return false;

  if (tokA[0] !== tokB[0] || tokA[tokA.length - 1] !== tokB[tokB.length - 1]) {
    return false;
  }

  if (sameJersey) return true;

  const midA = tokA.slice(1, -1);
  const midB = tokB.slice(1, -1);
  if (!midA.length || !midB.length) return true;

  const shortMid = midA.length <= midB.length ? midA : midB;
  const longMid = midA.length <= midB.length ? midB : midA;
  return shortMid.every((t, idx) => {
    const target = longMid[idx] || longMid[longMid.length - 1];
    return target === t
      || (t.length === 1 && target.startsWith(t))
      || (target.length === 1 && t.startsWith(target));
  });
}

function _dedupeShotPlayerNames(shots) {
  const byTeam = new Map();
  for (const s of shots) {
    const tKey = _normTokenStr(s.teamName || '__default__');
    if (!byTeam.has(tKey)) byTeam.set(tKey, []);
    byTeam.get(tKey).push(s);
  }

  for (const teamShots of byTeam.values()) {
    const variantsMap = new Map();
    for (const s of teamShots) {
      const clean = _cleanPlayerLabel(s.playerName);
      if (!clean) continue;
      const no = s.playerNo != null ? String(s.playerNo).trim() : '';
      const key = `${no}\u0000${clean}`;
      const cur = variantsMap.get(key);
      if (cur) cur.count++;
      else variantsMap.set(key, { name: clean, no, count: 1 });
    }

    const variants = [...variantsMap.values()].sort(
      (a, b) => b.name.length - a.name.length || b.count - a.count,
    );

    const canonicalGroups = [];
    for (const v of variants) {
      const matchGroup = canonicalGroups.find(g => {
        const sameNo = Boolean(v.no && g.no && v.no === g.no);
        return _arePlayerNamesCompatible(v.name, g.canonicalName, sameNo);
      });
      if (matchGroup) {
        matchGroup.aliases.add(v.name);
        if (!matchGroup.no && v.no) matchGroup.no = v.no;
      } else {
        canonicalGroups.push({
          canonicalName: v.name,
          no: v.no,
          aliases: new Set([v.name]),
        });
      }
    }

    const groupByAliasNo = new Map();
    const groupByAlias = new Map();
    for (const g of canonicalGroups) {
      for (const alias of g.aliases) {
        if (!groupByAlias.has(alias)) groupByAlias.set(alias, g.canonicalName);
        if (g.no) groupByAliasNo.set(`${g.no}\u0000${alias}`, g.canonicalName);
      }
    }

    for (const s of teamShots) {
      const clean = _cleanPlayerLabel(s.playerName);
      if (!clean) continue;
      const no = s.playerNo != null ? String(s.playerNo).trim() : '';
      s.playerName = (no && groupByAliasNo.get(`${no}\u0000${clean}`))
        || groupByAlias.get(clean)
        || clean;
    }
  }
}

function _extractGsMatchIdFromRecord(m, gs) {
  const candidates = [
    m?.gs_match_id,
    m?.external_id,
    gs?.gsMatchId,
    gs?.matchId,
  ];
  for (const c of candidates) {
    if (c != null && String(c).trim() !== '') return String(c).trim();
  }
  const idStr = String(m?.id || '');
  const mPrefix = idStr.match(/^(?:gs[_-])?(\d+)$/i);
  if (mPrefix) return mPrefix[1];
  const mTail = idStr.match(/[_-](\d{5,})$/);
  if (mTail) return mTail[1];
  return '';
}

export {
  _cleanPlayerLabel,
  _normTokenStr,
  _isSameTeamName,
  _arePlayerNamesCompatible,
  _dedupeShotPlayerNames,
  _extractGsMatchIdFromRecord,
};
