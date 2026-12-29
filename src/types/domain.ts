export type UserRole = 'admin' | 'user';

export type Level =
  | 'Elementary'
  | 'Junior High School'
  | 'Senior High School'
  | 'Universitas'
  | 'Club';

export type ClubAgeGroup =
  | 'U8' | 'U9' | 'U10' | 'U11' | 'U12' | 'U13'
  | 'U14' | 'U15' | 'U16' | 'U17' | 'U18';

export type Gender = 'Putra' | 'Putri' | 'MIX';

export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';

export interface FilterScope {
  year: string;
  competition: string;
  level: Level | '';
  ageGroup: ClubAgeGroup | '';
  gender: Gender | '';
  team?: string;
}

export interface Player {
  id: string;
  name: string;
  number?: string | number | null;
  position?: Position | string | null;
  height?: string | number | null;
  dob?: string | null;
  dominant_hand?: string | null;
  gender?: Gender | string | null;
  level?: Level | string | null;
  status?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Match {
  id: string;
  date?: string | null;
  home_team?: string | null;
  opponent?: string | null;
  competition?: string | null;
  season_id?: string | null;
  venue?: string | null;
  category?: string | null;
  quarter_duration?: number | null;
  status?: string | null;
  home_score?: number | null;
  away_score?: number | null;
  opp_stats?: Record<string, unknown> | null;
  notes?: string | null;
  current_period?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface MatchRoster {
  id: string;
  match_id: string;
  player_id: string;
  number?: string | number | null;
  jersey_number?: string | number | null;
  created_at?: string;
  updated_at?: string;
}

export interface PlayerMatchStat {
  id: string;
  match_id: string;
  player_id: string;
  minutes?: number | string | null;
  pts?: number | null;
  pm2?: number | null;
  pa2?: number | null;
  pm3?: number | null;
  pa3?: number | null;
  ftm?: number | null;
  fta?: number | null;
  orb?: number | null;
  drb?: number | null;
  trb?: number | null;
  ast?: number | null;
  stl?: number | null;
  blk?: number | null;
  tov?: number | null;
  pf?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface TeamMatchStat {
  id: string;
  match_id: string;
  team_id?: string | null;
  team_name?: string | null;
  pts?: number | null;
  fgm?: number | null;
  fga?: number | null;
  pm2?: number | null;
  pa2?: number | null;
  pm3?: number | null;
  pa3?: number | null;
  ftm?: number | null;
  fta?: number | null;
  orb?: number | null;
  drb?: number | null;
  trb?: number | null;
  ast?: number | null;
  stl?: number | null;
  blk?: number | null;
  tov?: number | null;
  pf?: number | null;
  pts_paint?: number | null;
  pts_from_tov?: number | null;
  pts_fastbreak?: number | null;
  pts_second_chance?: number | null;
  pts_bench?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface PeriodScore {
  id: string;
  match_id: string;
  period: number;
  home_score: number;
  away_score: number;
  created_at?: string;
  updated_at?: string;
}

export interface MatchShot {
  id: string;
  gs_match_id: string;
  competition_id?: string | null;
  team_name?: string | null;
  team_code?: string | null;
  player_number?: string | number | null;
  player_name?: string | null;
  quarter?: number | null;
  made: boolean;
  shot_type?: string | null;
  norm_x: number;
  norm_y: number;
  synced_at?: string;
}

export type PageId =
  | 'team'
  | 'players'
  | 'player-report'
  | 'board'
  | 'live-competition'
  | 'matches'
  | 'scrimmage'
  | 'video-analysis'
  | 'boxscore'
  | 'team-analytics'
  | 'player-analytics'
  | 'shotchart'
  | 'export'
  | 'sync'
  | 'settings';

export interface RouteState {
  pageId: PageId;
  bsView: 'list' | 'detail';
  selectedMatchId: string | null;
  settingsTab: 'general' | 'backup';
}

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}
