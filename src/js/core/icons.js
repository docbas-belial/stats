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
