// ============================================================
// APP CONFIGURATION & CONSTANTS
// ============================================================
export const SCHEMA_VERSION = 3;
export const LS_KEY = 'bsm_data_v3';

// Kredensial Supabase (bisa di-override lewat .env / Vercel Environment Variables)
const _env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
export const SUPABASE_URL = _env.VITE_SUPABASE_URL || 'https://dlgnymimhnlopanlqwph.supabase.co';
export const SUPABASE_KEY = _env.VITE_SUPABASE_KEY || 'sb_publishable_ovaOlZ7YJ7bTD9GTRRR0Zw_JfJgDSas';

// Kategori & Opsi Filter
export const BSM_LEVELS    = ['Senior High School', 'Junior High School', 'Universitas', 'Club'];
export const BSM_CLUB_AGES = ['U12', 'U13', 'U14', 'U15', 'U16', 'U17', 'U18'];
export const BSM_GENDERS   = ['Putra', 'Putri'];
export const BSM_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
