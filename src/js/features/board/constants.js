// ============================================================
// STRATEGY BOARD CONSTANTS & PRESETS
// FIBA Court Geometry: Full = 2800x1500, Half = 1500x1400 (100 units = 1m)
// ============================================================

export const PLAYS_STORAGE_KEY = 'ys_strategy_plays_v1';

export const COURT_DIMS = {
  half: { w: 1500, h: 1400, aspect: 'aspect-[15/14]' },
  full: { w: 2800, h: 1500, aspect: 'aspect-[28/15]' },
};

export const PALETTE = [
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'green', label: 'Green', hex: '#22c55e' },
];

export const TOOLS = [
  { id: 'select', label: 'Move' },
  { id: 'dribble', label: 'Dribble' },
  { id: 'cut', label: 'Cut' },
  { id: 'pass', label: 'Pass' },
  { id: 'handoff', label: 'Handoff' },
  { id: 'screen', label: 'Screen' },
  { id: 'finishing', label: 'Finishing' },
  { id: 'erase', label: 'Erase' },
];

export const WIDTHS = [
  { id: 6, label: 'Fine' },
  { id: 10, label: 'Med' },
  { id: 16, label: 'Bold' },
];

export const FRAME_DURATION_MS = 1600;
export const SPEED_OPTIONS = [0.5, 1, 1.5, 2];

export function buildPresetTokens(courtMode = 'half', preset = '5out') {
  if (preset === 'empty') return [];

  if (courtMode === 'full') {
    if (preset === 'transition') {
      return [
        { id: 'o1', kind: 'offense', label: '1', x: 750, y: 750 },
        { id: 'o2', kind: 'offense', label: '2', x: 1500, y: 240 },
        { id: 'o3', kind: 'offense', label: '3', x: 1500, y: 1260 },
        { id: 'o4', kind: 'offense', label: '4', x: 1950, y: 520 },
        { id: 'o5', kind: 'offense', label: '5', x: 2150, y: 980 },
        { id: 'd1', kind: 'defense', label: '1', x: 1120, y: 750 },
        { id: 'd2', kind: 'defense', label: '2', x: 1850, y: 360 },
        { id: 'd3', kind: 'defense', label: '3', x: 1850, y: 1140 },
        { id: 'd4', kind: 'defense', label: '4', x: 2220, y: 650 },
        { id: 'd5', kind: 'defense', label: '5', x: 2360, y: 840 },
        { id: 'b1', kind: 'ball', label: '', x: 810, y: 750 },
      ];
    }
    return [
      { id: 'o1', kind: 'offense', label: '1', x: 1100, y: 750 },
      { id: 'o2', kind: 'offense', label: '2', x: 1650, y: 230 },
      { id: 'o3', kind: 'offense', label: '3', x: 1650, y: 1270 },
      { id: 'o4', kind: 'offense', label: '4', x: 2180, y: 270 },
      { id: 'o5', kind: 'offense', label: '5', x: 2180, y: 1230 },
      { id: 'b1', kind: 'ball', label: '', x: 1160, y: 750 },
    ];
  }

  if (preset === 'horns') {
    return [
      { id: 'o1', kind: 'offense', label: '1', x: 750, y: 420 },
      { id: 'o2', kind: 'offense', label: '2', x: 150, y: 1210 },
      { id: 'o3', kind: 'offense', label: '3', x: 1350, y: 1210 },
      { id: 'o4', kind: 'offense', label: '4', x: 520, y: 740 },
      { id: 'o5', kind: 'offense', label: '5', x: 980, y: 740 },
      { id: 'd1', kind: 'defense', label: '1', x: 750, y: 530 },
      { id: 'd2', kind: 'defense', label: '2', x: 250, y: 1190 },
      { id: 'd3', kind: 'defense', label: '3', x: 1250, y: 1190 },
      { id: 'd4', kind: 'defense', label: '4', x: 530, y: 845 },
      { id: 'd5', kind: 'defense', label: '5', x: 970, y: 845 },
      { id: 'b1', kind: 'ball', label: '', x: 805, y: 420 },
    ];
  }

  // Default half-court 5-Out
  return [
    { id: 'o1', kind: 'offense', label: '1', x: 750, y: 460 },
    { id: 'o2', kind: 'offense', label: '2', x: 230, y: 760 },
    { id: 'o3', kind: 'offense', label: '3', x: 1270, y: 760 },
    { id: 'o4', kind: 'offense', label: '4', x: 140, y: 1220 },
    { id: 'o5', kind: 'offense', label: '5', x: 1360, y: 1220 },
    { id: 'b1', kind: 'ball', label: '', x: 805, y: 460 },
  ];
}
