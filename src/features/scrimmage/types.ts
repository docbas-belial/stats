export type ScrimmageSessionType = 'scrimmage' | 'internal';
export type ScrimmageStatus = 'scheduled' | 'completed';
export type ScrimmageSource = 'manual' | 'scan';
export type ScrimmageTeamSide = 'home' | 'away';

export interface ScrimmageSession {
  id: string;
  session_type: ScrimmageSessionType;
  home_team: string;
  away_team: string;
  category: string;
  gender: 'Putra' | 'Putri' | 'MIX';
  years: number | null;
  quarters: number;
  quarter_minutes: number;
  date: string;
  venue: string | null;
  status: ScrimmageStatus;
  home_score: number | null;
  away_score: number | null;
  notes: string | null;
  source: ScrimmageSource;
  created_at?: string;
  updated_at?: string;
}

export interface ScrimmageStatRecord {
  id: string;
  session_id: string;
  player_id: string | null;
  team_side: ScrimmageTeamSide;
  player_name: string;
  jersey_number: string | null;
  pts: number;
  pm2: number;
  pa2: number;
  pm3: number;
  pa3: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  trb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  created_at?: string;
  updated_at?: string;
}

export interface ScrimmageShotRecord {
  id: string;
  session_id: string;
  player_id: string | null;
  player_name: string | null;
  team_side: ScrimmageTeamSide;
  period: number;
  made: boolean;
  pos_left: number;
  pos_top: number;
  created_at?: string;
}

export interface AggregatedScrimmagePlayer {
  playerId: string;
  isGuest: boolean;
  name: string;
  number: string | number;
  gp: number;
  pts: number;
  pm2: number;
  pa2: number;
  pm3: number;
  pa3: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  trb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  fgm: number;
  fga: number;
  ppg: number;
  rpg: number;
  apg: number;
  tpg: number;
  fgPct: string;
  fgPctVal: number;
  p2Pct: string;
  p3Pct: string;
  ftPct: string;
  effTotal: number;
  effAvg: number;
}
