// ============================================================
// VIDEO ANALYSIS — CONSTANTS & PURE FORMATTERS
// ============================================================

export const IDB_VIDEO_KEY = 'bsm_video_analysis_v1';
export const IDB_VIDEO_HANDLES_KEY = 'bsm_video_handles_v1';

export const TAG_OPTIONS = [
  'Set Play', 'PnR', 'Hand Off', 'Offense', 'Transition', 'Transition Offense', 'Transition Defense',
  'BLOB', 'SLOB', '2PT', '3PT', 'FT', 'OREB', 'DREB', 'Steal', 'Block', 'Defense', 'Turnover', 'Bad Pass', 'Foul', 'Highlight',
];

export const TIMELINE_ZOOM_LEVELS = [1, 2, 4, 8, 10, 15, 20, 30];

export const SIGN_TOOL_TYPES = new Set(['dribble', 'cut', 'pass', 'handoff', 'screen', 'finishing', 'box', 'text', 'circle']);

export const TAG_BADGE_CLASSES = {
  'Set Play': 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  PnR: 'bg-amber-court/15 text-amber-court border-amber-court/30',
  'Hand Off': 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  Offense: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Transition: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  'Transition Offense': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'Transition Defense': 'bg-cyan-600/15 text-cyan-300 border-cyan-600/30',
  BLOB: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  SLOB: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
  '2PT': 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  '3PT': 'bg-brand-light/15 text-brand-light border-brand-light/30',
  FT: 'bg-lime-500/15 text-lime-300 border-lime-500/30',
  OREB: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  DREB: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  Steal: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  Block: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  Defense: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
  Turnover: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  'Bad Pass': 'bg-rose-600/15 text-rose-300 border-rose-600/30',
  Foul: 'bg-red-500/15 text-red-300 border-red-500/30',
  Rebound: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  Highlight: 'bg-yellow-400/15 text-yellow-300 border-yellow-400/30',
};

export const MARKER_COLORS = {
  'Set Play': '#7dd3fc',
  PnR: '#f59e0b',
  'Hand Off': '#fb923c',
  Offense: '#f59e0b',
  Transition: '#10b981',
  'Transition Offense': '#34d399',
  'Transition Defense': '#22d3ee',
  BLOB: '#a78bfa',
  SLOB: '#e879f9',
  '2PT': '#22d3ee',
  '3PT': '#38bdf8',
  FT: '#a3e635',
  OREB: '#fbbf24',
  DREB: '#2dd4bf',
  Steal: '#6ee7b7',
  Block: '#60a5fa',
  Defense: '#818cf8',
  Turnover: '#fb7185',
  'Bad Pass': '#f43f5e',
  Foul: '#f87171',
  Rebound: '#fbbf24',
  Highlight: '#fde047',
};

/** Parse an 11-char YouTube video ID from standard, short, live, embed, or shorts URLs. */
export function parseYouTubeId(url) {
  if (!url || typeof url !== 'string') return null;
  const clean = url.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = clean.match(p);
    if (m && m[1]) return m[1];
  }
  return null;
}

/** Format seconds as MM:SS. */
export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Format seconds as MM:SS.d for tenths-of-second display. */
export function fmtTimeFull(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  const d = Math.floor((s - Math.floor(s)) * 10);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}.${d}`;
}

/** Format seconds as HH:MM:SS for ffmpeg timestamps. */
export function fmtFFmpegTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Parse MM:SS or SS string into seconds, or null if invalid. */
export function parseTimeInput(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return null;
  if (/^\d+(\.\d+)?$/.test(clean)) return Number(clean);
  const parts = clean.split(':').map(Number);
  if (parts.some(n => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

/** Format an ISO timestamp for display in the Video Analysis history list. */
export function formatHistoryDate(iso) {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    + ' '
    + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Build a PowerShell yt-dlp + ffmpeg export script for the selected cuts. */
export function buildExportScript({ youtubeUrl, selectedCuts, exportRes = '1080p', exportMode = 'merge' }) {
  const url = (youtubeUrl || '').trim() || 'https://www.youtube.com/watch?v=VIDEO_ID';
  const resScale = exportRes === '720p' ? '1280:720' : '1920:1080';
  const heightLimit = exportRes === '720p' ? '720' : '1080';
  const lines = [
    `# Your Stats - Export Script (${exportRes} 60 FPS)`,
    '# Requires yt-dlp and ffmpeg on your Windows PATH',
    '',
    `yt-dlp -f "bestvideo[height<=${heightLimit}][ext=mp4]+bestaudio[ext=m4a]/best" --merge-output-format mp4 -o "source_match.mp4" "${url}"`,
    '',
  ];

  if (!selectedCuts || !selectedCuts.length) {
    lines.push('# No cuts selected for export.');
    return lines.join('\n');
  }

  const clipFiles = [];
  selectedCuts.forEach((c, idx) => {
    const safeTag = String(c.tag || 'clip').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeJersey = String(c.jersey || '0').replace(/[^a-zA-Z0-9_-]/g, '');
    const outName = `cut_${String(idx + 1).padStart(2, '0')}_no${safeJersey}_${safeTag}.mp4`;
    clipFiles.push(outName);
    lines.push(
      `ffmpeg -y -ss ${fmtFFmpegTime(c.start)} -to ${fmtFFmpegTime(c.end)} -i "source_match.mp4" -vf "scale=${resScale}:force_original_aspect_ratio=decrease,pad=${resScale}:(ow-iw)/2:(oh-ih)/2" -r 60 -c:v libx264 -pix_fmt yuv420p -preset fast -crf 20 -c:a aac -movflags +faststart "${outName}"`,
    );
  });

  if (exportMode === 'merge' && clipFiles.length > 1) {
    lines.push('');
    lines.push('# Merge all exported clips into a single MP4');
    const concatEntries = clipFiles.map(name => `file '${name}'`).join('`n');
    lines.push(`"${concatEntries}" | Set-Content -Path "concat_list.txt" -Encoding ASCII`);
    lines.push(`ffmpeg -y -f concat -safe 0 -i "concat_list.txt" -c copy -movflags +faststart "yourstats_export_${exportRes}_60fps.mp4"`);
  }

  return lines.join('\n');
}
