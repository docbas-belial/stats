const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_BASE64_LENGTH = 8_500_000; // ~6 MB decoded

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    date: { type: 'STRING', nullable: true, description: 'Game date in YYYY-MM-DD format if visible, else null.' },
    venue: { type: 'STRING', nullable: true, description: 'Venue or gym name if visible, else null.' },
    teams: {
      type: 'ARRAY',
      description: 'One or two teams present in the box score sheet.',
      items: {
        type: 'OBJECT',
        properties: {
          team_name: { type: 'STRING', description: 'Team name as shown on the sheet.' },
          score: { type: 'INTEGER', nullable: true, description: 'Final team total score if visible.' },
          players: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                jersey_number: { type: 'STRING', nullable: true },
                name: { type: 'STRING' },
                fgm: { type: 'INTEGER', nullable: true },
                fga: { type: 'INTEGER', nullable: true },
                pm2: { type: 'INTEGER', nullable: true },
                pa2: { type: 'INTEGER', nullable: true },
                pm3: { type: 'INTEGER', nullable: true },
                pa3: { type: 'INTEGER', nullable: true },
                ftm: { type: 'INTEGER', nullable: true },
                fta: { type: 'INTEGER', nullable: true },
                orb: { type: 'INTEGER', nullable: true },
                drb: { type: 'INTEGER', nullable: true },
                trb: { type: 'INTEGER', nullable: true },
                ast: { type: 'INTEGER', nullable: true },
                stl: { type: 'INTEGER', nullable: true },
                blk: { type: 'INTEGER', nullable: true },
                tov: { type: 'INTEGER', nullable: true },
                pf: { type: 'INTEGER', nullable: true },
                pts: { type: 'INTEGER', nullable: true },
              },
              required: ['name'],
            },
          },
        },
        required: ['team_name', 'players'],
      },
    },
  },
  required: ['teams'],
};

const EXTRACTION_PROMPT = [
  'Extract every team and player box score row from this basketball box score document or image.',
  'Rules:',
  '- Do NOT include TOTAL, TEAM, or header summary rows inside the players array.',
  '- Use the exact printed player name and jersey number (without leading # symbol).',
  '- Map made-attempted pairs like "4/7" or "4-7" into made (m/pm) and attempted (a/pa).',
  '- If the sheet shows only FG and 3P (no separate 2P column), fill fgm/fga and pm3/pa3 and leave pm2/pa2 as null.',
  '- If the sheet shows 2P and 3P directly, fill pm2/pa2 and pm3/pa3 accurately.',
  '- Map OR/OFF/ORB to orb, DR/DEF/DRB to drb, TOT/REB/TRB to trb, AS/AST to ast, ST/STL to stl, BS/BLK to blk, TO/TOV to tov, PF/FOULS to pf, PTS to pts.',
  '- Use null for any stat column that is not present on the sheet; never invent stats.',
].join('\n');

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server yet.',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  }

  const mimeType = String(body?.mimeType || '').trim().toLowerCase();
  const base64Data = String(body?.data || '').trim();

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return res.status(400).json({
      error: 'Unsupported file type. Upload a PDF, JPG, PNG, or WebP file.',
    });
  }
  if (!base64Data) {
    return res.status(400).json({ error: 'Missing file data payload.' });
  }
  if (base64Data.length > MAX_BASE64_LENGTH) {
    return res.status(413).json({
      error: 'File is too large. Please upload a smaller image or PDF (max ~6 MB).',
    });
  }

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: EXTRACTION_PROMPT },
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    });

    const json = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const upstreamMsg = json?.error?.message || `Gemini API HTTP ${upstream.status}`;
      return res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
        error: upstreamMsg,
      });
    }

    const rawText = json?.candidates?.[0]?.content?.parts
      ?.map(part => part?.text || '')
      .join('')
      .trim();

    if (!rawText) {
      return res.status(502).json({ error: 'Gemini returned an empty response for this file.' });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({ error: 'Could not parse structured box score JSON from scan.' });
    }

    return res.status(200).json({
      date: parsed?.date || null,
      venue: parsed?.venue || null,
      teams: Array.isArray(parsed?.teams) ? parsed.teams : [],
      model,
    });
  } catch (err) {
    return res.status(502).json({
      error: err?.message || 'Failed to contact Gemini Vision API.',
    });
  }
}
