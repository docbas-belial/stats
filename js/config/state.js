// ============================================================
// GLOBAL APPLICATION STATE
// ============================================================
const state = {
  currentPage: 'dashboard',
  liveMatch: null,
  selectedPlayer: null,
  selectedMatchId: null,
  bsView: 'list',          // Box Score: 'list' (daftar pertandingan) | 'detail'
  bsTab: 'boxscore',       // Box Score detail tab: 'boxscore' | 'shotchart' | 'playbyplay'
  bsCompetition: null,     // Box Score: filter kompetisi
  bsGender: '',            // Box Score: filter Putra/Putri
  dashCompetition: '',     // Dashboard: filter kompetisi (nama kompetisi atau '')
  dashLevel: '',           // Dashboard: filter level (Senior High School, Junior High School, Universitas, Club)
  dashAgeGroup: '',        // Dashboard: filter kelompok umur khusus Club (U12-U18)
  dashTeam: '',            // Dashboard: filter team (nama tim atau '')
  dashGender: '',          // Dashboard: filter Putra/Putri
  teamsTeam: '',           // Teams page: tim yang dipilih
  teamsComp: '',           // Teams page: filter kompetisi
  teamsGender: '',         // Teams page: filter Putra/Putri
  taCompetition: '',       // Team Analytics: filter kompetisi
  taTeam: '',              // Team Analytics: filter team
  taGender: '',            // Team Analytics: filter Putra/Putri
  paTeam: '',              // Player Analytics: filter team
  paGender: '',            // Player Analytics: filter Putra/Putri
  lastBackup: null,
  dbReady: false,
  dbError: null,
};
