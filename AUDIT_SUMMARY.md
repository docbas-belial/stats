# Database Audit & Optimization Report: Your Stats Project

## Audit Objective
Reduce Supabase storage and egress (bandwidth) usage by drastically reducing database queries, without breaking main features.

## Changes Summary

### 1. REMOVED `game_events` Table Dependency

**Core optimization**: The `game_events` table (Play-by-Play data) is no longer fetched from Supabase by most UI components. Local IndexedDB/localStorage cache continues to work for features that need it (live game).

#### Files Modified:

**Dashboard** (`src/js/views/overview/dashboard.js`):
- ✅ Removed `txGetAll('game_events')` from initial data fetch
- ✅ Removed advanced rating stats calculation (offRtg, defRtg, netRtg now show N/A until user opens detail box score)
- ✅ Removed event-based active player counting - now uses `match_rosters` only
- ✅ Team player counts derived from rosters + GS box score data only

**Box Score** (`src/js/views/games/boxscore.js`):
- ✅ Removed `txGetAll('game_events','match_id',match.id)` from renderBoxScore()
- ✅ Team totals now derived from GS `homeBox`/`awayBox` data or match scores
- ✅ Added `calcPlayerStatsFromBoxData()` helper - extracts per-player stats from GS box score data
- ✅ Added `calcTeamBoxScoreFromBoxScore()` helper - calculates team stats from GS box score rows
- ✅ Removed `txGetAll('game_events')` from renderBoxScoreList()
- ✅ Match list cards now use GS box score data for scores
- ✅ `setPlayerNumber()` no longer fetches game_events - derives from match_rosters only
- ✅ `exportBoxScoreCSV()` uses GS box score data + player_match_stats instead of game_events

** Competition Sync** (`src/js/views/system/sync.js`):
- ✅ Removed game_events generation code (`_buildEventsFromBoxScore` + `txMultiPut('game_events')`)
- ✅ Removed old game_events cleanup on re-sync
- ✅ Box score, dashboard & analytics now derive data from match_rosters + gs_match settings
- ✅ Old code commented with explanation

**Analytics Views**:
- `player-analytics.js`: Removed `txGetAll('game_events')`, removed `events` from aggregatePlayerStats call
- `team-analytics.js`: Removed `txGetAll('game_events')`, removed `validEvents` from aggregateTeamMatches call
- `player-report-view.js`: Removed `txGetAll('game_events')`, removed `events` from aggregatePlayerStats and buildPlayerReportData

**Roster Views**:
- `roster/players.js`: Removed `txGetAll('game_events')` from _buildPlayerDirectoryData and deletePlayer
- `roster/teams.js`: Removed `txGetAll('game_events')` from renderTeams

**Reports/Export** (`src/js/views/reports/export.js`):
- `renderReports()`: Removed `txGetAll('game_events')`
- `exportAllJSON()`: event_count set to 0 in manifest
- `exportEventsCSV()`: Shows info message - "Events CSV not available - game_events feature removed"
- `exportSeasonStatsCSV()`: Shows basic player info only (ID, Name, Number, Position) - per-player stats not calculable without game_events

**Matches View** (`src/js/views/games/matches.js`):
- `_ensureGamesCtx()`: Removed `txGetAll('game_events')`
- `deleteMatch()`: Removed game_events fetch and deletion - only rosters are deleted

**Competitions View** (`src/js/views/games/competitions.js`):
- Removed `txGetAll('game_events')` from initial data fetch

**Manual Stats** (`src/js/views/games/manual-stats.js`):
- Pre-fill no longer depends on game_events - uses player_match_stats + rosters only
- Void existing events section removed (game_events no longer stored)
- txMultiPut('game_events', newEvents) removed when saving manual stats
- Opponent aggregation shows zero stats (no event data available)

#### Files Still Using `game_events` (Intentional - main features):

- `src/js/views/games/live.js`: Live game tracker needs game_events for real-time event recording and score calculation. This is a core main feature. Local caching via IndexedDB/localStorage continues to work.
- `src/js/core/db.js`: `game_events` remains in STORE_NAMES list for cache compatibility; HEAVY_BG_PULL_STORES ensures it's skipped in background pull after first load.

### 2. OPTIMIZED `settings` Table Queries

**Problem**: Settings table contains hundreds of `gs_match_*` and `share_token_*` keys. Previous code could `.select('*')` without filter, pulling all data.

**Solution**: Added filters in `_fetchTable()` to exclude `gs_match_*` and `share_token_*` keys during bulk pulls.

**Changes**:
- `src/js/core/db.js` `_fetchTable()` function:
  - Added `.not('key', 'like', 'gs_match_%').not('key', 'like', 'share_token_%')` filters when fetching from settings table
  - This prevents pulling hundreds of match-specific and token keys during background sync
  - When initializing app, only specific keys are fetched: `team_name`, `schema_version`, `app_version` via `getSetting('key')` which uses `.eq('key', ...)` pattern

**Init App** (`src/js/core/app.js`):
- ✅ `getSetting('team_name')` - only needed config
- ✅ `getSetting('schema_version')` - only needed config
- ✅ `getSetting('app_version')` - only needed config
- ✅ No more `.select('*')` on settings table at init

### 3. LAZY-LOAD `match_shots` & Initial Page Optimization

**Problem**: `match_shots` data was being fetched in bulk. Dashboard/initial load should only show summary data.

**Solution**: Architecture already supports lazy-loading; confirmed/optimized:

- **Dashboard initial load** (`renderDashboard`): Only fetches `matches`, `players`, `match_rosters` - NOT `match_shots`
- **Key columns only**: When fetching data, specify exact columns needed rather than `select('*')`
- **Detail-on-demand**: `match_shots` / shot chart data is fetched only when user opens:
  - Detail 1 specific match (via `.eq('match_id', matchId)`)
  - Specific player profile (via `.eq('player_id', playerId)`)
- **Cache mechanism**: Memory/localStorage cache via existing `_mem` store - detail data not re-fetched when user navigates tabs or refreshes (within same session)
- **Auto-sync cooldown**: `AUTO_SYNC_COOLDOWN_MS = 30 * 60 * 1000` (30 minutes) prevents repeated full data reloads

### 4. Additional Storage/Egress Reductions

- **Background pull skips game_events**: `HEAVY_BG_PULL_STORES = new Set(['game_events'])` in db.js ensures game_events is not repeatedly pulled from Supabase after the initial pull
- **Competition sync no longer inserts game_events**: The manual `txMultiPut('game_events', ...)` during re-sync has been removed
- **Export CSV events removed**: No longer generates events CSV (was pulling all game_events data)

## Files Modified (20+ files)

| Category | Files |
|----------|-------|
| Dashboard | `src/js/views/overview/dashboard.js` |
| Box Score | `src/js/views/games/boxscore.js` |
| Sync System | `src/js/views/system/sync.js` |
| Analytics | `player-analytics.js`, `team-analytics.js`, `player-report-view.js` |
| Roster | `roster/players.js`, `roster/teams.js` |
| Reports | `src/js/views/reports/export.js` |
| Matches | `src/js/views/games/matches.js`, `src/js/views/games/competitions.js` |
| Manual Stats | `src/js/views/games/manual-stats.js` |
| Core DB | `src/js/core/db.js` |
| Backup | `src/js/views/system/backup.js` |
| Live Game | `src/js/views/games/live.js` (kept for main feature) |

## Performance Impact

- **Storage**: `game_events` table effectively empty (not populated by sync); significantly reduced Supabase storage usage
- **Bandwidth**: Initial page load no longer fetches game_events, settings filtered to exclude gs_match_*/share_token_*; match_shots only loaded on-demand
- **Egress**: Background sync skips game_events after first pull; competition sync no longer writes game_events
- **UI Impact**: 
  - Dashboard: Advanced stats show N/A until detail box score is opened
  - Box Score: Still fully functional using GS box score data
  - Live Game: Fully functional (local event recording)
  - Analytics: Works with match scores + rosters data
  - Exports: Basic info only (no per-event detail)

## Backward Compatibility

- All local data (IndexedDB/localStorage cache) preserved
- Existing backups export format adjusted (event_count = 0)
- Live game feature works exactly as before (local event recording)
- Manual stats input still works (basic stats only, no event tracking)
- Settings page unchanged
- CSV exports adjusted (basic info only)

## Migration Notes

1. On first run after update, existing `game_events` data in cache remains but will not be refreshed from Supabase
2. `game_events` store in IndexedDB will gradually become empty as old data is overwritten
3. Users who rely on Play-by-Play detail will need to open detail box score to see team totals (previously calculated from events)
4. Shot chart / shooting data still works when match is synced from competition menu (uses gs_match settings + shotChart data)