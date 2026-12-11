// ============================================================
// GLOBAL APPLICATION STATE
// ============================================================
export const state = {
  currentPage: 'dashboard',
  liveMatch: null,
  selectedPlayer: null,
  selectedMatchId: null,
  bsView: 'list',          // Box Score: 'list' (daftar pertandingan) | 'detail'
  bsTab: 'boxscore',       // Box Score detail tab: 'boxscore' | 'shotchart' | 'playbyplay'
  bsCompetition: '',       // Box Score: filter kompetisi
  bsLevel: '',             // Box Score: filter level
  bsAgeGroup: '',          // Box Score: filter U8-U18
  bsYear: '',              // Box Score: filter tahun
  bsTeam: '',              // Box Score: filter team
  bsGender: '',            // Box Score: filter Putra/Putri
  dashCompetition: '',     // Dashboard: filter kompetisi (nama kompetisi atau '')
  dashLevel: '',           // Dashboard: filter level (Elementary, Junior High School, Senior High School, Universitas, Club)
  dashAgeGroup: '',        // Dashboard: filter kelompok umur khusus Club (U8-U18)
  dashYear: '',            // Dashboard: filter tahun
  dashTeam: '',            // Dashboard: filter team (nama tim atau '')
  dashGender: '',          // Dashboard: filter Putra/Putri
  teamsTeam: '',           // Teams page: tim yang dipilih
  teamsComp: '',           // Teams page: filter kompetisi
  teamsLevel: '',          // Teams page: filter level
  teamsAgeGroup: '',       // Teams page: filter U8-U18
  teamsYear: '',           // Teams page: filter tahun
  teamsGender: '',         // Teams page: filter Putra/Putri
  taCompetition: '',       // Team Analytics: filter kompetisi
  taLevel: '',             // Team Analytics: filter level
  taAgeGroup: '',          // Team Analytics: filter U8-U18
  taYear: '',              // Team Analytics: filter tahun
  taTeam: '',              // Team Analytics: filter team
  taGender: '',            // Team Analytics: filter Putra/Putri
  paCompetition: '',       // Player Analytics: filter kompetisi
  paLevel: '',             // Player Analytics: filter level
  paAgeGroup: '',          // Player Analytics: filter U8-U18
  paYear: '',              // Player Analytics: filter tahun
  paTeam: '',              // Player Analytics: filter team
  paGender: '',            // Player Analytics: filter Putra/Putri
  prYear: '',              // Player Report: filter tahun
  prCompetition: '',       // Player Report: filter kompetisi
  prLevel: '',             // Player Report: filter level
  prAgeGroup: '',          // Player Report: filter U8-U18
  prGender: '',            // Player Report: filter Putra/Putri
  prTeam: '',              // Player Report: filter team
  prPlayer: '',            // Player Report: nama pemain yang dipilih
  prTab: 'detail',         // Player Report: 'detail' | 'team' | 'rating' | 'recap'
  playersSearch: '',       // Players page: search query
  playersYear: '',         // Players page: filter tahun
  playersComp: '',         // Players page: filter kompetisi
  playersLevel: '',        // Players page: filter level
  playersAgeGroup: '',     // Players page: filter U8-U18
  playersGender: '',       // Players page: filter Putra/Putri
  playersTeam: '',         // Players page: filter team
  gamesTab: 'matches',     // Games page: 'matches' | 'h2h' | 'leaderboard'
  lastBackup: null,
  dbReady: false,
  dbError: null,
};
