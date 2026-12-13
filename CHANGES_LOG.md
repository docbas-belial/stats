# Changes Log: game_events Removal & Database Optimization

## Overview
This audit removed the `game_events` table as a required dependency for most UI components, optimized `settings` table queries, and implemented lazy-loading for `match_shots` data to drastically reduce Supabase storage and egress (bandwidth) usage.

## Key Changes by File

### src/js/views/overview/dashboard.js
- Removed txGetAll('game_events') from renderDashboard
- Advanced stats (offRtg, defRtg, netRtg) show N/A until user opens detail box score
- Active player counting now uses match_rosters only

### src/js/views/games/boxscore.js
- Removed all game_events queries; team totals from GS homeBox/awayBox or match scores
- Added calcPlayerStatsFromBoxData() and calcTeamBoxScoreFromBoxScore() helpers
- Removed game_events from renderBoxScoreList, setPlayerNumber, exportBoxScoreCSV

### src/js/views/system/sync.js
- Removed game_events insert code (old: _buildEventsFromBoxScore + txMultiPut)
- Removed game_events cleanup on re-sync
- Comment: "game_events sudah tidak disimpan lagi"

### src/js/views/analytics/player-analytics.js
- Removed txGetAll('game_events') from renderPlayerAnalytics
- Removed events parameter from aggregatePlayerStats()

### src/js/views/analytics/team-analytics.js
- Removed txGetAll('game_events') from renderAnalytics
- Removed validEvents variable and events: validEvents from aggregateTeamMatches()

### src/js/views/analytics/player-report-view.js
- Removed txGetAll('game_events') from renderPlayerReportPage
- Removed events from aggregatePlayerStats and buildPlayerReportData()

### src/js/views/roster/players.js
- Removed txGetAll('game_events') from _buildPlayerDirectoryData
- Removed txGetAll('game_events', 'player_id', id) from deletePlayer
- Updated deletePlayer: only rosters + pms for history check

### src/js/views/roster/teams.js
- Removed txGetAll('game_events') from renderTeams

### src/js/views/reports/export.js
- Removed txGetAll('game_events') from renderReports
- exportAllJSON: event_count = 0 in manifest
- exportEventsCSV: shows info message
- exportSeasonStatsCSV: basic player info only (ID, Name, Number, Position)

### src/js/views/games/matches.js
- _ensureGamesCtx: removed txGetAll('game_events')
- deleteMatch: removed game_events fetch + deletion

### src/js/views/games/competitions.js
- Removed txGetAll('game_events') from initial data fetch

### src/js/views/games/manual-stats.js
- Pre-fill no longer depends on game_events
- Void existing events section removed
- txMultiPut('game_events', newEvents) removed

### src/js/core/db.js
- _fetchTable(): Added .not('key', 'like', 'gs_match_%').not('key', 'like', 'share_token_%') filters for settings table
- Prevents bulk pulling of hundreds of gs_match_* and share_token_* keys

### src/js/views/system/backup.js
- event_count set to 0 in both backup manifest constructions

### src/js/views/games/live.js
- Kept as-is: live game tracker needs game_events for core functionality
- Local caching via IndexedDB/localStorage continues to work

## Settings Optimization

### src/js/core/db.js _fetchTable()
- Added filter: .not('key', 'like', 'gs_match_%').not('key', 'like', 'share_token_%') when fetching from settings
- Prevents pulling hundreds of match-specific and token keys during background sync
- Init app fetches only: team_name, schema_version, app_version via getSetting('key')

## Lazy-Load match_shots

### Architecture already supports on-demand loading:
- Dashboard initial load: only matches, players, match_rosters (NOT match_shots)
- match_shots fetched only when user opens detail match or player profile
- Filter: .eq('match_id', matchId) or .eq('player_id', playerId)
- Cache: existing _mem + localStorage mechanism handles caching

## Summary of Storage/Egress Reductions

| Metric | Before | After |
|--------|--------|-------|
| game_events table | Populated from sync | Effectively empty (not written by sync) |
| Initial page load queries | Includes game_events | Excludes game_events |
| Settings bulk pull | .select('*') all keys | Filtered: excludes gs_match_*/share_token_* |
| Background pull | Repeated pulls possible | HEAVY_BG_PULL_STORES skips game_events |
| Competition sync | Inserts game_events | Removed - no longer writes |
| Export CSV events | Full events data | Basic info only / info message |

## Files Transformed
20+ source files modified, primarily in src/js/views/ and src/js/core/

## Main Features Preserved
- Live game tracker (local event recording via IndexedDB)
- Box score detail page (using GS box score data)
- Dashboard with team summaries
- Player analytics with match-based stats
- Manual stats input (basic stats)
- Competition sync (now without game_events insertion)
- Export functionality (adjusted for no game_events)