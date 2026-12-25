// ============================================================
// GLOBAL APPLICATION STATE
// ============================================================
export const state = {
  currentPage: 'team',
  settingsTab: 'general',
  liveMatch: null,
  selectedPlayer: null,
  selectedMatchId: null,
  bsView: 'list',          // Box Score: 'list' (match list) | 'detail'
  bsCompetition: '',       // Box Score: competition filter
  bsLevel: '',             // Box Score: level filter
  bsAgeGroup: '',          // Box Score: age group filter (U8-U18)
  bsYear: '',              // Box Score: year filter
  bsTeam: '',              // Box Score: team filter
  bsGender: '',            // Box Score: gender filter (Men/Women)
  dashCompetition: '',     // Dashboard: competition filter (competition name or '')
  dashLevel: '',           // Dashboard: level filter (Elementary, Junior High School, Senior High School, Universitas, Club)
  dashAgeGroup: '',        // Dashboard: age group filter for Club (U8-U18)
  dashYear: '',            // Dashboard: year filter
  dashTeam: '',            // Dashboard: team filter (team name or '')
  dashGender: '',          // Dashboard: gender filter (Men/Women)
  teamsTeam: '',           // Teams page: selected team
  teamsComp: '',           // Teams page: competition filter
  teamsLevel: '',          // Teams page: level filter
  teamsAgeGroup: '',       // Teams page: age group filter (U8-U18)
  teamsYear: '',           // Teams page: year filter
  teamsGender: '',         // Teams page: gender filter (Men/Women)
  teamsMetric: 'total',    // Teams page: Top 3 metric mode
  taCompetition: '',       // Team Analytics: competition filter
  taLevel: '',             // Team Analytics: level filter
  taAgeGroup: '',          // Team Analytics: age group filter (U8-U18)
  taYear: '',              // Team Analytics: year filter
  taTeam: '',              // Team Analytics: team filter
  taGender: '',            // Team Analytics: gender filter (Men/Women)
  paCompetition: '',       // Player Analytics: competition filter
  paLevel: '',             // Player Analytics: level filter
  paAgeGroup: '',          // Player Analytics: age group filter (U8-U18)
  paYear: '',              // Player Analytics: year filter
  paTeam: '',              // Player Analytics: team filter
  paGender: '',            // Player Analytics: gender filter (Men/Women)
  prYear: '',              // Player Report: year filter
  prCompetition: '',       // Player Report: competition filter
  prLevel: '',             // Player Report: level filter
  prAgeGroup: '',          // Player Report: age group filter (U8-U18)
  prGender: '',            // Player Report: gender filter (Men/Women)
  prTeam: '',              // Player Report: team filter
  prPlayer: '',            // Player Report: selected player name
  prTab: 'detail',         // Player Report: 'detail' | 'team' | 'rating' | 'recap'
  playersSearch: '',       // Players page: search query
  playersYear: '',         // Players page: year filter
  playersComp: '',         // Players page: competition filter
  playersLevel: '',        // Players page: level filter
  playersAgeGroup: '',     // Players page: age group filter (U8-U18)
  playersGender: '',       // Players page: gender filter (Men/Women)
  playersTeam: '',         // Players page: team filter
  gamesTab: 'matches',     // Games page: 'matches' | 'h2h' | 'leaderboard'
  gamesScope: { year: '', competition: '', level: '', ageGroup: '', gender: '' }, // Games shared scope filter
  competitionsYear: '',    // Competitions: year filter
  competitionsCompetition: '', // Competitions: competition filter
  competitionsLevel: '',   // Competitions: level filter
  competitionsAgeGroup: '',// Competitions: age group filter (U8-U18, Club only)
  competitionsGender: '',  // Competitions: gender filter (Men/Women/MIX)
  competitionsMinGp: 1,    // Competitions: minimum games for Top Performers
  scrimmageTab: 'boxscore', // Scrimmage: 'boxscore' | 'evaluation' | 'top3'
  scrimmageMatchId: '',    // Scrimmage: selected scrimmage match ID or '' for all
  scrimmageMetric: 'total',// Scrimmage: 'total' | 'average'
  lastBackup: null,
  userRole: 'user',
  dbReady: false,
  dbError: null,
};
