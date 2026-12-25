import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../src/js/shared/db/index.js', () => ({
  _renderSyncStatus: vi.fn(),
  getSetting: vi.fn(),
}));

import { state } from '../src/js/shared/config/state.js';
import {
  buildRouteHash,
  buildRouteState,
  parseLocationHash,
  initHistory,
  navigate,
  openBoxScore,
} from '../src/js/app/router.js';

function createBrowserMocks() {
  const historyStack = [{ state: null, hash: '' }];
  let historyIndex = 0;
  const listeners = {};

  const mockWindow = {
    location: {
      get hash() {
        return historyStack[historyIndex].hash;
      },
    },
    history: {
      get state() {
        return historyStack[historyIndex].state;
      },
      pushState(nextState, _title, url) {
        historyStack.splice(historyIndex + 1);
        historyStack.push({ state: nextState, hash: url });
        historyIndex = historyStack.length - 1;
      },
      replaceState(nextState, _title, url) {
        historyStack[historyIndex] = { state: nextState, hash: url };
      },
      async back() {
        if (historyIndex > 0) {
          historyIndex -= 1;
          for (const fn of listeners.popstate || []) {
            await fn({ state: historyStack[historyIndex].state });
          }
        }
      },
      async forward() {
        if (historyIndex < historyStack.length - 1) {
          historyIndex += 1;
          for (const fn of listeners.popstate || []) {
            await fn({ state: historyStack[historyIndex].state });
          }
        }
      },
    },
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
  };

  const titleEl = { textContent: '' };
  const actionsEl = { innerHTML: '' };
  const contentEl = { innerHTML: '' };
  const modalRootEl = { innerHTML: '' };

  const fallbackEl = {
    innerHTML: '',
    textContent: '',
    value: '',
    style: {},
    classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn(), contains: () => false },
    setAttribute: vi.fn(),
  };
  const mockDocument = {
    querySelectorAll: () => [],
    querySelector: () => null,
    removeEventListener: vi.fn(),
    getElementById(id) {
      if (id === 'page-title') return titleEl;
      if (id === 'topbar-actions') return actionsEl;
      if (id === 'content') return contentEl;
      if (id === 'modal-root') return modalRootEl;
      return fallbackEl;
    },
  };

  return { mockWindow, mockDocument, historyStack, getIndex: () => historyIndex };
}

describe('SPA browser history navigation', () => {
  beforeEach(() => {
    state.currentPage = 'dashboard';
    state.bsView = 'list';
    state.selectedMatchId = null;
  });

  it('parses and builds route hashes including boxscore match detail', () => {
    expect(parseLocationHash('')).toEqual({
      pageId: 'team',
      bsView: 'list',
      selectedMatchId: null,
    });
    expect(parseLocationHash('#players')).toEqual({
      pageId: 'players',
      bsView: 'list',
      selectedMatchId: null,
    });
    expect(parseLocationHash('#live-competition')).toEqual({
      pageId: 'live-competition',
      bsView: 'list',
      selectedMatchId: null,
    });
    expect(buildRouteHash(buildRouteState('live-competition'))).toBe('#live-competition');
    expect(parseLocationHash('#boxscore?match=m-42')).toEqual({
      pageId: 'boxscore',
      bsView: 'detail',
      selectedMatchId: 'm-42',
    });
    expect(parseLocationHash('#unknown-route')).toEqual({
      pageId: 'team',
      bsView: 'list',
      selectedMatchId: null,
    });

    state.bsView = 'detail';
    state.selectedMatchId = 'm-42';
    const boxScoreRoute = buildRouteState('boxscore');
    expect(buildRouteHash(boxScoreRoute)).toBe('#boxscore?match=m-42');
    expect(buildRouteHash(buildRouteState('matches'))).toBe('#matches');
  });

  it('supports browser back and forward without exiting or losing forward history', async () => {
    const { mockWindow, mockDocument, historyStack, getIndex } = createBrowserMocks();
    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', mockDocument);
    vi.stubGlobal('state', state);
    vi.stubGlobal('txGetAll', vi.fn(async () => []));
    vi.stubGlobal('txGet', vi.fn(async () => null));
    vi.stubGlobal('getSetting', vi.fn(async (_k, defVal = null) => defVal));
    vi.stubGlobal('escapeHtml', (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    vi.stubGlobal('BSM_LEVELS', ['Elementary', 'Junior High School', 'Senior High School', 'Universitas', 'Club']);
    vi.stubGlobal('BSM_CLUB_AGES', ['U8', 'U9', 'U10', 'U11', 'U12', 'U13', 'U14', 'U15', 'U16', 'U17', 'U18']);
    vi.stubGlobal('isMixGenderAllowed', level => level === 'Club' || level === 'Elementary');
    vi.stubGlobal('normalizeGenderForLevel', (level, gender, fallback = '') => (
      gender === 'MIX' && level !== 'Club' && level !== 'Elementary' ? fallback : gender
    ));

    try {
      initHistory();

      await navigate('dashboard', { historyMode: 'replace' });
      await navigate('players');
      await openBoxScore('match-123');

      expect(historyStack.map(entry => entry.hash)).toEqual([
        '#team',
        '#players',
        '#boxscore?match=match-123',
      ]);
      expect(getIndex()).toBe(2);
      expect(state.currentPage).toBe('boxscore');
      expect(state.bsView).toBe('detail');
      expect(state.selectedMatchId).toBe('match-123');

      // Back to Players
      await mockWindow.history.back();
      expect(getIndex()).toBe(1);
      expect(state.currentPage).toBe('players');
      expect(state.bsView).toBe('list');
      expect(state.selectedMatchId).toBe(null);

      // Back to Dashboard
      await mockWindow.history.back();
      expect(getIndex()).toBe(0);
      expect(state.currentPage).toBe('team');

      // Forward to Players
      await mockWindow.history.forward();
      expect(getIndex()).toBe(1);
      expect(state.currentPage).toBe('players');

      // Forward to Box Score detail
      await mockWindow.history.forward();
      expect(getIndex()).toBe(2);
      expect(state.currentPage).toBe('boxscore');
      expect(state.bsView).toBe('detail');
      expect(state.selectedMatchId).toBe('match-123');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
