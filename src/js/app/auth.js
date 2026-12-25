// ============================================================
// SUPABASE AUTHENTICATION SERVICE
// ============================================================
import { getSupabaseClient, isSupabaseEnabled } from '../shared/db/index.js';
import { state } from '../shared/config/state.js';

export const ADMIN_ONLY_PAGES = new Set(['sync', 'video-analysis']);

/** Derive application role from Supabase app_metadata (server-controlled). */
export function getUserRole(user) {
  const role = String(user?.app_metadata?.role || '').trim().toLowerCase();
  return role === 'admin' ? 'admin' : 'user';
}

export function isAdminRole(role = state.userRole) {
  return role === 'admin';
}

/** Return true when the current user may write data to Supabase (or in local-only mode). */
export function canWriteData() {
  return !isSupabaseEnabled() || isAdminRole();
}

/** Return true if the given pageId is accessible for the given role. */
export function isPageAllowed(pageId, role = state.userRole) {
  if (!ADMIN_ONLY_PAGES.has(pageId)) return true;
  return role === 'admin';
}

/** Convert Supabase auth error messages into clean UI feedback. */
export function formatAuthError(err) {
  const msg = String(err?.message || err || '').trim();
  if (!msg) return 'Authentication failed. Please try again.';
  if (/invalid login credentials/i.test(msg)) return 'Invalid email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email address before signing in.';
  if (/rate limit|too many requests/i.test(msg)) return 'Too many attempts. Please wait a moment and try again.';
  if (/network|fetch/i.test(msg)) return 'Network error. Check your internet connection.';
  return msg;
}

/** Return the active Supabase session & user, or nulls if unavailable/signed out. */
export async function getAuthSession() {
  const sb = getSupabaseClient();
  if (!isSupabaseEnabled() || !sb?.auth) {
    return { session: null, user: null };
  }
  try {
    const { data, error } = await sb.auth.getSession();
    if (error) {
      state.userRole = 'user';
      return { session: null, user: null };
    }
    const user = data?.session?.user || null;
    state.userRole = getUserRole(user);
    return {
      session: data?.session || null,
      user,
    };
  } catch {
    state.userRole = 'user';
    return { session: null, user: null };
  }
}

/** Sign in using Supabase Email + Password authentication. */
export async function signInWithEmail(email, password) {
  const cleanEmail = String(email || '').trim();
  const cleanPass = String(password || '');
  if (!cleanEmail || !cleanPass) {
    throw new Error('Please enter both email and password.');
  }
  const sb = getSupabaseClient();
  if (!isSupabaseEnabled() || !sb?.auth) {
    throw new Error('Supabase authentication is not configured.');
  }
  const { data, error } = await sb.auth.signInWithPassword({
    email: cleanEmail,
    password: cleanPass,
  });
  if (error) throw new Error(formatAuthError(error));
  return data;
}

/** Register a new account using Supabase Email + Password authentication. */
export async function signUpWithEmail(email, password) {
  const cleanEmail = String(email || '').trim();
  const cleanPass = String(password || '');
  if (!cleanEmail || !cleanPass) {
    throw new Error('Please enter both email and password.');
  }
  if (cleanPass.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  const sb = getSupabaseClient();
  if (!isSupabaseEnabled() || !sb?.auth) {
    throw new Error('Supabase authentication is not configured.');
  }
  const emailRedirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { data, error } = await sb.auth.signUp({
    email: cleanEmail,
    password: cleanPass,
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });
  if (error) throw new Error(formatAuthError(error));
  return data;
}

/** Send a password reset email via Supabase Auth. */
export async function resetPasswordForEmail(email) {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail) {
    throw new Error('Enter your email address first to reset your password.');
  }
  const sb = getSupabaseClient();
  if (!isSupabaseEnabled() || !sb?.auth) {
    throw new Error('Supabase authentication is not configured.');
  }
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await sb.auth.resetPasswordForEmail(cleanEmail, redirectTo ? { redirectTo } : undefined);
  if (error) throw new Error(formatAuthError(error));
  return true;
}

/** Sign out the current authenticated user. */
export async function signOutUser() {
  const sb = getSupabaseClient();
  if (!isSupabaseEnabled() || !sb?.auth) return;
  const { error } = await sb.auth.signOut();
  if (error) throw new Error(formatAuthError(error));
  state.userRole = 'user';
}
