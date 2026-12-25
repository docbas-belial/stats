const HOSTS = {
  manager: 'https://api-manager.fotogrit.id',
  statgrit: 'https://api-statgrit.fotogrit.id',
};

const ALLOWED_PATHS = {
  manager: [
    /^\/api\/v1\/manager\/event-groups\/GC\d+\/page-data(?:\?.*)?$/i,
    /^\/pub\/api\/v1\/event-groups\/\d+\/matches(?:\?.*)?$/i,
  ],
  statgrit: [
    /^\/api\/event\/v2\/event_stats\/\?event_id=\d+&level=(team|roster)(?:&.*)?$/i,
    /^\/api\/v3\/basketball\/get_event\/\d+\/(?:\?.*)?$/i,
  ],
};

export default async function handler(req, res) {
  const hostKey = String(req.query?.host || '').trim().toLowerCase();
  const rawPath = String(req.query?.path || '').trim();
  const base = HOSTS[hostKey];
  if (!base) {
    return res.status(400).json({ error: 'Invalid Fotogrit host parameter' });
  }
  const patterns = ALLOWED_PATHS[hostKey] || [];
  if (!patterns.some(re => re.test(rawPath))) {
    return res.status(400).json({ error: 'Invalid or disallowed Fotogrit API path' });
  }

  try {
    const upstream = await fetch(`${base}${rawPath}`, {
      headers: {
        Accept: 'application/json',
        Origin: 'https://basketball5x5.fotogrit.id',
        Referer: 'https://basketball5x5.fotogrit.id/',
      },
    });
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream HTTP ${upstream.status}` });
    }
    const data = await upstream.json();
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Fotogrit proxy fetch failed' });
  }
}
