import { describe, expect, it } from 'vitest';
import {
  formatAuthError,
  getAuthSession,
  getUserRole,
  isAdminRole,
  isPageAllowed,
  resetPasswordForEmail,
  signInWithEmail,
  signUpWithEmail,
} from '../src/js/core/auth.js';

describe('auth service', () => {
  it('formats common Supabase auth errors cleanly', () => {
    expect(formatAuthError(new Error('Invalid login credentials'))).toBe('Invalid email or password.');
    expect(formatAuthError(new Error('Email not confirmed'))).toBe('Please confirm your email address before signing in.');
    expect(formatAuthError(new Error('Too many requests'))).toBe('Too many attempts. Please wait a moment and try again.');
    expect(formatAuthError('')).toBe('Authentication failed. Please try again.');
  });

  it('validates missing email or password before calling Supabase', async () => {
    await expect(signInWithEmail('', 'secret')).rejects.toThrow('Please enter both email and password.');
    await expect(signInWithEmail('coach@team.com', '')).rejects.toThrow('Please enter both email and password.');
    await expect(signUpWithEmail('coach@team.com', '123')).rejects.toThrow('Password must be at least 6 characters.');
    await expect(resetPasswordForEmail('')).rejects.toThrow('Enter your email address first');
  });

  it('returns null session when Supabase is not initialized', async () => {
    const res = await getAuthSession();
    expect(res).toEqual({ session: null, user: null });
  });

  it('derives role from app_metadata and restricts admin-only pages for regular users', () => {
    expect(getUserRole(null)).toBe('user');
    expect(getUserRole({ email: 'u@team.com', app_metadata: {} })).toBe('user');
    expect(getUserRole({ email: 'u@team.com', user_metadata: { role: 'admin' } })).toBe('user');
    expect(getUserRole({ email: 'admin@team.com', app_metadata: { role: 'admin' } })).toBe('admin');

    expect(isAdminRole('admin')).toBe(true);
    expect(isAdminRole('user')).toBe(false);

    expect(isPageAllowed('sync', 'user')).toBe(false);
    expect(isPageAllowed('video-analysis', 'user')).toBe(false);
    expect(isPageAllowed('team', 'user')).toBe(true);
    expect(isPageAllowed('boxscore', 'user')).toBe(true);

    expect(isPageAllowed('sync', 'admin')).toBe(true);
    expect(isPageAllowed('video-analysis', 'admin')).toBe(true);
  });
});
