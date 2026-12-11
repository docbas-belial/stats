export default async function handler(req, res) {
    const rawPath = String(req.query?.path || '');
    if (!/^\/data\/\d+\/data\.json$/.test(rawPath)) {
        return res.status(400).json({ error: 'Invalid FIBA LiveStats data path' });
    }

    try {
        const upstream = await fetch(`https://fibalivestats.dcd.shared.geniussports.com${rawPath}`);
        if (!upstream.ok) {
            return res.status(upstream.status).json({ error: `Upstream HTTP ${upstream.status}` });
        }
        const data = await upstream.json();
        res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
        return res.status(200).json(data);
    } catch (err) {
        return res.status(502).json({ error: err?.message || 'Proxy fetch failed' });
    }
}