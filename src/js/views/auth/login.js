// ============================================================
// LOGIN & REGISTER SCREEN VIEW (Supabase Email + Password Auth)
// ============================================================
import { resetPasswordForEmail, signInWithEmail, signUpWithEmail } from '../../core/auth.js';
import { iconEye, iconEyeOff } from '../../core/icons.js';

/** Render the full-screen Login / Register UI inside container. */
export function renderLoginScreen(container, { onSuccess } = {}) {
  if (!container) return;

  let mode = 'login'; // 'login' | 'register'

  container.innerHTML = `
    <div class="min-h-dvh flex flex-col items-center justify-center p-4 sm:p-6 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.12)_0%,transparent_55%)]">
      <div class="w-full max-w-sm space-y-6">
        <div class="flex flex-col items-center text-center space-y-2">
          <img src="/images/your-stats-logo.png" alt="Your Stats" width="240" height="160" class="h-14 w-auto object-contain" />
          <p class="text-xs font-medium tracking-wide text-slate-400">Basketball Statistics &amp; Video Analysis</p>
        </div>

        <div class="bg-card border border-border-subtle rounded-2xl p-6 shadow-2xl space-y-5">
          <div class="grid grid-cols-2 rounded-lg bg-surface p-1 border border-border-subtle">
            <button id="auth-tab-login" type="button" class="h-8 rounded-md text-xs font-semibold bg-elevated text-slate-100 transition-colors">Sign In</button>
            <button id="auth-tab-register" type="button" class="h-8 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors">Create Account</button>
          </div>

          <div class="space-y-1">
            <h1 id="auth-heading" class="text-lg font-bold text-slate-100">Sign in to Your Stats</h1>
            <p id="auth-subtext" class="text-xs text-slate-400">Enter your team credentials to access the dashboard.</p>
          </div>

          <div id="login-alert" class="hidden rounded-lg border px-3 py-2 text-xs"></div>

          <form id="login-form" class="space-y-4">
            <div class="space-y-1.5">
              <label for="login-email" class="block text-xs font-medium text-slate-300">Email</label>
              <input
                id="login-email"
                type="email"
                required
                autocomplete="email"
                placeholder="coach@team.com"
                class="w-full h-10 px-3 rounded-lg bg-surface border border-border-subtle text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand transition-colors"
              />
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <label for="login-password" class="block text-xs font-medium text-slate-300">Password</label>
                <button id="login-forgot-btn" type="button" class="text-[11px] text-brand-light hover:text-slate-100 transition-colors">
                  Forgot password?
                </button>
              </div>
              <div class="relative">
                <input
                  id="login-password"
                  type="password"
                  required
                  autocomplete="current-password"
                  placeholder="Enter your password"
                  class="w-full h-10 pl-3 pr-10 rounded-lg bg-surface border border-border-subtle text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand transition-colors"
                />
                <button
                  id="login-toggle-pw"
                  type="button"
                  aria-label="Show password"
                  class="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-slate-400 hover:text-slate-100 transition-colors"
                >
                  <span id="login-eye-open" class="inline-flex">${iconEye(15)}</span>
                  <span id="login-eye-closed" class="hidden inline-flex">${iconEyeOff(15)}</span>
                </button>
              </div>
            </div>

            <div id="register-confirm-wrap" class="hidden space-y-1.5">
              <label for="login-password-confirm" class="block text-xs font-medium text-slate-300">Confirm Password</label>
              <input
                id="login-password-confirm"
                type="password"
                autocomplete="new-password"
                placeholder="Re-enter your password"
                class="w-full h-10 px-3 rounded-lg bg-surface border border-border-subtle text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand transition-colors"
              />
            </div>

            <button
              id="login-submit-btn"
              type="submit"
              class="w-full h-10 rounded-lg bg-amber-court hover:bg-amber-400 disabled:opacity-60 disabled:pointer-events-none text-sm font-semibold text-slate-950 transition-colors flex items-center justify-center gap-2"
            >
              <span id="login-submit-label">Sign In</span>
            </button>
          </form>
        </div>

        <p class="text-center text-[11px] text-slate-400">
          Protected by Supabase Authentication · Offline cache resumes automatically once signed in.
        </p>
      </div>
    </div>
  `;

  const $ = id => document.getElementById(id);
  const alertEl = $('login-alert');
  const submitBtn = $('login-submit-btn');
  const submitLabel = $('login-submit-label');
  const emailInput = $('login-email');
  const pwInput = $('login-password');
  const confirmInput = $('login-password-confirm');

  const showAlert = (msg, kind = 'error') => {
    alertEl.textContent = msg;
    alertEl.className = kind === 'success'
      ? 'rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300'
      : 'rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300';
  };

  const setMode = (nextMode) => {
    mode = nextMode;
    const isReg = mode === 'register';
    alertEl.classList.add('hidden');
    $('auth-tab-login').className = !isReg
      ? 'h-8 rounded-md text-xs font-semibold bg-elevated text-slate-100 transition-colors'
      : 'h-8 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors';
    $('auth-tab-register').className = isReg
      ? 'h-8 rounded-md text-xs font-semibold bg-elevated text-slate-100 transition-colors'
      : 'h-8 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors';
    $('auth-heading').textContent = isReg ? 'Create your account' : 'Sign in to Your Stats';
    $('auth-subtext').textContent = isReg
      ? 'Register with your email and a password (min. 6 characters).'
      : 'Enter your team credentials to access the dashboard.';
    $('login-forgot-btn').classList.toggle('hidden', isReg);
    $('register-confirm-wrap').classList.toggle('hidden', !isReg);
    confirmInput.required = isReg;
    pwInput.autocomplete = isReg ? 'new-password' : 'current-password';
    submitLabel.textContent = isReg ? 'Create Account' : 'Sign In';
  };

  $('auth-tab-login')?.addEventListener('click', () => setMode('login'));
  $('auth-tab-register')?.addEventListener('click', () => setMode('register'));

  $('login-toggle-pw')?.addEventListener('click', () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    $('login-eye-open')?.classList.toggle('hidden', show);
    $('login-eye-closed')?.classList.toggle('hidden', !show);
  });

  $('login-forgot-btn')?.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    if (!email) {
      showAlert('Enter your email address first, then click Forgot password.');
      emailInput.focus();
      return;
    }
    try {
      await resetPasswordForEmail(email);
      showAlert(`Password reset link sent to ${email}. Check your inbox.`, 'success');
    } catch (err) {
      showAlert(err.message || 'Could not send reset email.');
    }
  });

  $('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertEl.classList.add('hidden');
    if (mode === 'register' && pwInput.value !== confirmInput.value) {
      showAlert('Passwords do not match.');
      confirmInput.focus();
      return;
    }
    submitBtn.disabled = true;
    submitLabel.textContent = mode === 'register' ? 'Creating account…' : 'Signing in…';
    try {
      if (mode === 'register') {
        const data = await signUpWithEmail(emailInput.value, pwInput.value);
        if (data?.session) {
          onSuccess?.(data.user || null);
          return;
        }
        setMode('login');
        showAlert('Account created! Check your email to confirm before signing in.', 'success');
      } else {
        const data = await signInWithEmail(emailInput.value, pwInput.value);
        onSuccess?.(data?.user || null);
      }
    } catch (err) {
      showAlert(err.message || 'Authentication failed.');
    } finally {
      submitBtn.disabled = false;
      submitLabel.textContent = mode === 'register' ? 'Create Account' : 'Sign In';
    }
  });

  setTimeout(() => emailInput?.focus(), 30);
}
