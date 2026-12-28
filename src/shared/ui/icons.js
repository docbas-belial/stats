/**
 * Zero-dependency inline SVG stroke icon helpers.
 * All icons inherit `currentColor` with `stroke-width="1.8"`.
 */

function makeIcon(paths, size = 14) {
  const s = Number(size) || 14;
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

/** @param {number} [size=14] */
export function iconEdit(size = 14) {
  return makeIcon('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4Z"/>', size);
}

/** @param {number} [size=14] */
export function iconTrash(size = 14) {
  return makeIcon('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6"/><path d="M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2"/><path d="M10 11v6M14 11v6"/>', size);
}

/** @param {number} [size=14] */
export function iconStats(size = 14) {
  return makeIcon('<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>', size);
}

/** @param {number} [size=14] */
export function iconSearch(size = 14) {
  return makeIcon('<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>', size);
}

/** @param {number} [size=14] */
export function iconSwap(size = 14) {
  return makeIcon('<path d="M7 16V4m0 0L3 8m4-4l4 4"/><path d="M17 8v12m0 0l4-4m-4 4l-4-4"/>', size);
}

/** @param {number} [size=14] */
export function iconReset(size = 14) {
  return makeIcon('<path d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8"/><path d="M3 3v5h5"/>', size);
}

/** @param {number} [size=14] */
export function iconCalendar(size = 14) {
  return makeIcon('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>', size);
}

/** @param {number} [size=14] */
export function iconTrophy(size = 14) {
  return makeIcon('<path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 01-10 0V4z"/><path d="M7 6H4a1 1 0 00-1 1c0 2.5 1.8 4.5 4 5M17 6h3a1 1 0 011 1c0 2.5-1.8 4.5-4 5"/>', size);
}

/** @param {number} [size=14] */
export function iconCard(size = 14) {
  return makeIcon('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>', size);
}

/** @param {number} [size=14] */
export function iconCourt(size = 14) {
  return makeIcon('<rect x="2" y="4" width="20" height="16" rx="1.5"/><path d="M12 4v16"/><circle cx="12" cy="12" r="3"/><path d="M2 9h3a3 3 0 010 6H2M22 9h-3a3 3 0 000 6h3"/>', size);
}

/** @param {number} [size=14] */
export function iconFilter(size = 14) {
  return makeIcon('<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>', size);
}

/** @param {number} [size=14] */
export function iconPlay(size = 14) {
  return makeIcon('<polygon points="6 4 20 12 6 20 6 4"/>', size);
}

/** @param {number} [size=14] */
export function iconClock(size = 14) {
  return makeIcon('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>', size);
}

/** @param {number} [size=14] */
export function iconSync(size = 14) {
  return makeIcon('<path d="M21 12a9 9 0 00-9-9 9.75 9.75 0 00-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 009 9 9.75 9.75 0 006.74-2.74L21 16"/><path d="M16 16h5v5"/>', size);
}

/** @param {number} [size=14] */
export function iconCheck(size = 14) {
  return makeIcon('<polyline points="20 6 9 17 4 12"/>', size);
}

/** @param {number} [size=14] */
export function iconFlame(size = 14) {
  return makeIcon('<path d="M8.5 14.5A2.5 2.5 0 0011 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 11-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 002.5 2.5z"/>', size);
}

/** @param {number} [size=14] */
export function iconTarget(size = 14) {
  return makeIcon('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>', size);
}

/** @param {number} [size=14] */
export function iconAlert(size = 14) {
  return makeIcon('<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>', size);
}

/** @param {number} [size=14] */
export function iconHome(size = 14) {
  return makeIcon('<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V19a2 2 0 002 2h10a2 2 0 002-2V9.5"/>', size);
}

/** @param {number} [size=14] */
export function iconZap(size = 14) {
  return makeIcon('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>', size);
}

/** @param {number} [size=14] */
export function iconSave(size = 14) {
  return makeIcon('<path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>', size);
}

/** @param {number} [size=14] */
export function iconX(size = 14) {
  return makeIcon('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', size);
}

/** @param {number} [size=14] */
export function iconPlus(size = 14) {
  return makeIcon('<path d="M12 5v14M5 12h14"/>', size);
}

/** @param {number} [size=14] */
export function iconDownload(size = 14) {
  return makeIcon('<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>', size);
}

/** @param {number} [size=14] */
export function iconLink(size = 14) {
  return makeIcon('<path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/>', size);
}

/** @param {number} [size=14] */
export function iconUsers(size = 14) {
  return makeIcon('<path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/>', size);
}

/** @param {number} [size=14] */
export function iconUpload(size = 14) {
  return makeIcon('<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>', size);
}

/** @param {number} [size=14] */
export function iconCopy(size = 14) {
  return makeIcon('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>', size);
}

/** @param {number} [size=14] */
export function iconVideo(size = 14) {
  return makeIcon('<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>', size);
}

/** @param {number} [size=14] */
export function iconPause(size = 14) {
  return makeIcon('<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>', size);
}

/** @param {number} [size=14] */
export function iconLogOut(size = 14) {
  return makeIcon('<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>', size);
}

/** @param {number} [size=14] */
export function iconEye(size = 14) {
  return makeIcon('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>', size);
}

/** @param {number} [size=14] */
export function iconEyeOff(size = 14) {
  return makeIcon('<path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>', size);
}

/** @param {number} [size=14] */
export function iconVolume(size = 14) {
  return makeIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 010 7.07"/><path d="M19.07 4.93a10 10 0 010 14.14"/>', size);
}

/** @param {number} [size=14] */
export function iconVolumeOff(size = 14) {
  return makeIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>', size);
}
