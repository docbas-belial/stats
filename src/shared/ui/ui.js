import { _renderSyncStatus, getSetting } from '../db/index.js';
// ============================================================
// HTML ESCAPING
// ============================================================
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================
// MODAL SYSTEM
// ============================================================
let _modalEscHandler = null;

export function bindModalEscape() {
  if (typeof document === 'undefined') return;
  if (_modalEscHandler && typeof document.removeEventListener === 'function') {
    document.removeEventListener('keydown', _modalEscHandler);
  }
  _modalEscHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', _modalEscHandler);
  }
}

export function showModal(title, bodyHtml, onConfirm, confirmLabel = 'Save') {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/80 p-0 sm:items-center sm:p-4" onclick="if(event.target===this)closeModal()">
    <div class="relative w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-2xl border border-b-0 border-border-subtle bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-slate-100 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl sm:border-b sm:p-5" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="mb-4 flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div class="min-w-0 truncate text-base font-bold text-slate-100">${escapeHtml(title)}</div>
        <button type="button" class="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100 sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0" onclick="closeModal()" aria-label="Close modal">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div id="modal-body">${bodyHtml}</div>
      <div class="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button type="button" class="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none" onclick="closeModal()">Cancel</button>
        ${onConfirm ? `<button type="button" class="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 sm:min-h-0 sm:flex-none" onclick="window._modalConfirm()">${escapeHtml(confirmLabel)}</button>` : `<button type="button" class="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none" onclick="closeModal()">${escapeHtml(confirmLabel)}</button>`}
      </div>
    </div>
  </div>`;
  window._modalConfirm = onConfirm;
  bindModalEscape();
}

export function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
  window._modalConfirm = null;
  if (_modalEscHandler) {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('keydown', _modalEscHandler);
    }
    _modalEscHandler = null;
  }
}

// ============================================================
// TOAST
// ============================================================
export function toast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  const toneBorder = type === 'success'
    ? 'border-emerald-500/40'
    : type === 'error'
      ? 'border-red-500/40'
      : type === 'warning'
        ? 'border-amber-court/40'
        : 'border-brand/40';
  const toneIcon = type === 'success'
    ? 'text-emerald-400'
    : type === 'error'
      ? 'text-red-400'
      : type === 'warning'
        ? 'text-amber-court'
        : 'text-brand-light';
  el.className = `pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-card px-3.5 py-2.5 text-[13px] font-medium text-slate-100 shadow-xl transition-opacity duration-300 ${toneBorder}`;
  const icons = {
    success: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
    error: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    warning: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
  };
  el.innerHTML = `<span class="${toneIcon} mt-px inline-flex shrink-0 items-center">${icons[type] || icons.info}</span><span class="min-w-0 leading-snug">${escapeHtml(msg)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('opacity-0');
    setTimeout(() => el.remove(), 300);
  }, 3500);
}

// ============================================================
// MOBILE SIDEBAR DRAWER
// ============================================================
let _sidebarEscHandler = null;

export function toggleSidebar(forceOpen) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const toggleBtn = document.getElementById('sidebar-toggle-btn');
  if (!sidebar) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : !sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  sidebar.classList.toggle('translate-x-0', open);
  sidebar.classList.toggle('-translate-x-full', !open);
  if (backdrop) {
    backdrop.classList.toggle('open', open);
    backdrop.classList.toggle('hidden', !open);
  }
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(open));

  if (open) {
    if (_sidebarEscHandler) document.removeEventListener('keydown', _sidebarEscHandler);
    _sidebarEscHandler = (e) => {
      if (e.key === 'Escape') {
        toggleSidebar(false);
        toggleBtn?.focus();
      }
    };
    document.addEventListener('keydown', _sidebarEscHandler);
  } else if (_sidebarEscHandler) {
    document.removeEventListener('keydown', _sidebarEscHandler);
    _sidebarEscHandler = null;
  }
}

// ============================================================
// STATUS BAR
// ============================================================
export async function updateStatusBar() {
  const backupDot = document.getElementById('dot-backup');
  const backupStatus = document.getElementById('status-backup');
  const offlineDot = document.getElementById('dot-offline');
  const offlineStatus = document.getElementById('status-offline');

  _renderSyncStatus();

  const lastBackup = await getSetting('last_backup');
  if (lastBackup) {
    const ago = Math.floor((Date.now() - new Date(lastBackup)) / 1000 / 60);
    backupDot.className = ago > 1440 ? 'status-dot warn' : 'status-dot ok';
    backupStatus.textContent = ago < 60 ? `Backup ${ago}m ago` : `Backup ${Math.floor(ago / 60)}h ago`;
  } else {
    backupDot.className = 'status-dot warn';
    backupStatus.textContent = 'No backup yet';
  }

  const online = navigator.onLine;
  offlineDot.className = online ? 'status-dot ok' : 'status-dot warn';
  offlineStatus.textContent = online ? 'Online' : 'Offline';
}

// ============================================================
// REUSABLE TAILWIND UI HELPERS
// ============================================================
export const UI_FIELD_CLS = 'w-full min-h-[44px] sm:min-h-[38px] rounded-[7px] border border-border-subtle bg-elevated px-3 py-[7px] text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';
export const UI_LABEL_CLS = 'block text-xs font-semibold text-slate-300 mb-1.5';
export const UI_FORM_GROUP_CLS = 'mb-3.5';
export const UI_FORM_ROW_CLS = 'grid grid-cols-1 sm:grid-cols-2 gap-3';
export const UI_CARD_CLS = 'bg-card border border-border-subtle rounded-[10px] p-4 sm:p-5 shadow-sm';
export const UI_CARD_HEADER_CLS = 'flex items-center justify-between gap-3 mb-3.5';
export const UI_CARD_TITLE_CLS = 'text-xs font-semibold text-slate-400 tracking-wider uppercase';

const UI_BUTTON_VARIANTS = {
  primary: 'bg-brand hover:bg-blue-500 text-white border border-transparent',
  secondary: 'bg-elevated hover:bg-zinc-800 text-zinc-100 border border-border-subtle',
  ghost: 'bg-transparent hover:bg-elevated text-zinc-300 border border-transparent',
  danger: 'bg-red-600/90 hover:bg-red-500 text-white border border-transparent',
  success: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30',
};

const UI_BUTTON_SIZES = {
  sm: 'px-2.5 py-1 text-xs gap-1.5 rounded-md',
  md: 'px-3.5 py-2 text-sm gap-2 rounded-lg',
  lg: 'px-4 py-2.5 text-sm gap-2 rounded-lg',
};

/**
 * Render a styled Tailwind button HTML string.
 * @param {object} options
 * @param {string} options.label - Visible button text.
 * @param {string} [options.icon=''] - Optional trusted inline SVG icon HTML.
 * @param {'primary'|'secondary'|'ghost'|'danger'|'success'} [options.variant='secondary']
 * @param {'sm'|'md'|'lg'} [options.size='md']
 * @param {string} [options.type='button']
 * @param {string} [options.onclick='']
 * @param {string} [options.className='']
 * @param {string} [options.attrs=''] - Extra raw HTML attributes.
 * @param {boolean} [options.disabled=false]
 * @returns {string}
 */
export function uiButton({
  label,
  icon = '',
  variant = 'secondary',
  size = 'md',
  type = 'button',
  onclick = '',
  className = '',
  attrs = '',
  disabled = false,
} = {}) {
  const variantCls = UI_BUTTON_VARIANTS[variant] || UI_BUTTON_VARIANTS.secondary;
  const sizeCls = UI_BUTTON_SIZES[size] || UI_BUTTON_SIZES.md;
  const onclickAttr = onclick ? ` onclick="${escapeHtml(onclick)}"` : '';
  const disabledAttr = disabled ? ' disabled' : '';
  const extraAttrs = attrs ? ` ${attrs}` : '';
  return `<button type="${escapeHtml(type)}" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variantCls} ${sizeCls} ${escapeHtml(className)}"${onclickAttr}${disabledAttr}${extraAttrs}>${icon}<span>${escapeHtml(label)}</span></button>`;
}

const UI_BADGE_TONES = {
  neutral: 'bg-elevated text-slate-300 border-border-subtle',
  brand: 'bg-brand/15 text-brand-light border-brand/30',
  amber: 'bg-amber-court/15 text-amber-court border-amber-court/30',
  success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  danger: 'bg-red-500/15 text-red-400 border-red-500/30',
};

/**
 * Render a compact Tailwind pill badge HTML string.
 * @param {string} label - Visible badge text.
 * @param {object} [options]
 * @param {'neutral'|'brand'|'amber'|'success'|'danger'} [options.tone='neutral']
 * @param {string} [options.icon=''] - Optional trusted inline SVG icon HTML.
 * @param {string} [options.className='']
 * @returns {string}
 */
export function uiBadge(label, { tone = 'neutral', icon = '', className = '' } = {}) {
  const toneCls = UI_BADGE_TONES[tone] || UI_BADGE_TONES.neutral;
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full border whitespace-nowrap ${toneCls} ${escapeHtml(className)}">${icon}<span>${escapeHtml(label)}</span></span>`;
}

/**
 * Render a Tailwind card container HTML string.
 * @param {string} bodyHtml - Trusted HTML content inside the card.
 * @param {object} [options]
 * @param {string} [options.title=''] - Optional escaped header title.
 * @param {string} [options.subtitle=''] - Optional escaped header subtitle.
 * @param {string} [options.actionsHtml=''] - Optional trusted right-aligned header HTML.
 * @param {string} [options.className='']
 * @param {string} [options.bodyClassName='']
 * @returns {string}
 */
export function uiCard(bodyHtml, {
  title = '',
  subtitle = '',
  actionsHtml = '',
  className = '',
  bodyClassName = 'p-4',
} = {}) {
  const hasHeader = Boolean(title || subtitle || actionsHtml);
  const headerHtml = hasHeader
    ? `<div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-border-subtle">
        <div class="min-w-0">
          ${title ? `<h3 class="text-sm font-semibold text-slate-100 truncate">${escapeHtml(title)}</h3>` : ''}
          ${subtitle ? `<p class="text-xs text-slate-400 truncate mt-0.5">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        ${actionsHtml ? `<div class="flex items-center gap-2 shrink-0">${actionsHtml}</div>` : ''}
      </div>`
    : '';
  return `<div class="bg-card border border-border-subtle rounded-xl ${escapeHtml(className)}">${headerHtml}<div class="${escapeHtml(bodyClassName)}">${bodyHtml}</div></div>`;
}

/**
 * Render a Tailwind empty state block HTML string.
 * @param {object} options
 * @param {string} options.title - Short empty state heading.
 * @param {string} [options.description=''] - Optional supporting copy.
 * @param {string} [options.icon=''] - Optional trusted inline SVG icon HTML.
 * @param {string} [options.actionHtml=''] - Optional trusted CTA HTML.
 * @param {string} [options.className='']
 * @returns {string}
 */
export function uiEmptyState({
  title,
  description = '',
  icon = '',
  actionHtml = '',
  className = '',
} = {}) {
  return `<div class="flex flex-col items-center justify-center text-center py-10 px-4 ${escapeHtml(className)}">
    ${icon ? `<div class="inline-flex items-center justify-center w-10 h-10 rounded-full bg-elevated border border-border-subtle text-slate-400 mb-3">${icon}</div>` : ''}
    <div class="text-sm font-semibold text-slate-200">${escapeHtml(title)}</div>
    ${description ? `<div class="text-xs text-slate-400 mt-1 max-w-sm">${escapeHtml(description)}</div>` : ''}
    ${actionHtml ? `<div class="mt-4">${actionHtml}</div>` : ''}
  </div>`;
}

/**
 * Render a segmented pill switcher HTML string.
 * @param {Array<{value: string, label: string, icon?: string, onclick?: string}>} items
 * @param {string} activeValue - Currently active item value.
 * @param {object} [options]
 * @param {string} [options.onSelect=''] - Optional JS handler name called with item value.
 * @param {string} [options.ariaLabel='Options']
 * @param {string} [options.className='']
 * @returns {string}
 */
export function uiSegmentedPills(items = [], activeValue = '', {
  onSelect = '',
  ariaLabel = 'Options',
  className = '',
} = {}) {
  const buttons = items.map(item => {
    const isActive = item.value === activeValue;
    const activeCls = isActive
      ? 'bg-brand text-white shadow-sm'
      : 'text-slate-300 hover:text-white hover:bg-elevated/80';
    const handler = item.onclick || (onSelect ? `${onSelect}('${escapeHtml(item.value)}')` : '');
    const onclickAttr = handler ? ` onclick="${escapeHtml(handler)}"` : '';
    return `<button type="button" role="tab" aria-selected="${isActive ? 'true' : 'false'}" data-value="${escapeHtml(item.value)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${activeCls}"${onclickAttr}>${item.icon || ''}<span>${escapeHtml(item.label)}</span></button>`;
  }).join('');
  return `<div role="tablist" aria-label="${escapeHtml(ariaLabel)}" class="inline-flex items-center gap-1 p-1 rounded-lg bg-surface border border-border-subtle ${escapeHtml(className)}">${buttons}</div>`;
}