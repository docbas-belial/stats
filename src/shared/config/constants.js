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
export const BSM_LEVELS    = ['Elementary', 'Junior High School', 'Senior High School', 'Universitas', 'Club'];
export const BSM_CLUB_AGES = ['U8', 'U9', 'U10', 'U11', 'U12', 'U13', 'U14', 'U15', 'U16', 'U17', 'U18'];
export const BSM_GENDERS   = ['Putra', 'Putri', 'MIX'];
export const BSM_MIX_LEVELS = ['Club', 'Elementary'];
export const BSM_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

export function isMixGenderAllowed(level) {
  return BSM_MIX_LEVELS.includes(level);
}

export function normalizeGenderForLevel(level, gender, fallback = '') {
  if (gender !== 'MIX') return gender;
  return isMixGenderAllowed(level) ? 'MIX' : fallback;
}

export function formatGenderLabel(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const low = raw.toLowerCase();
  if (/^(putra|men|man|male|boys?|boy|m)$/.test(low)) return 'Men';
  if (/^(putri|women|woman|female|girls?|girl)$/.test(low)) return 'Women';
  if (/^(mix|mixed|coed|co-ed)$/.test(low)) return 'MIX';
  return raw;
}
