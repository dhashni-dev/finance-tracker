/**
 * auth.js
 * ─────────────────────────────────────────────
 * Handles signup, login, session guard, and logout.
 * Detects which page it's on and runs the correct init.
 */

// ── Utility ────────────────────────────────────
function showAuthToast(message, type = 'success') {
  const existing = document.getElementById('authToast');
  if (existing) existing.remove();

  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  const div   = document.createElement('div');
  div.id        = 'authToast';
  div.className = `auth-toast auth-toast--${type}`;
  div.innerHTML = `<span>${icons[type]}</span><span>${message}</span>`;
  document.body.appendChild(div);

  // Trigger animation
  requestAnimationFrame(() => div.classList.add('auth-toast--show'));
  setTimeout(() => {
    div.classList.remove('auth-toast--show');
    setTimeout(() => div.remove(), 400);
  }, 3500);
}

function setFieldError(inputId, errorId, msg) {
  const el  = document.getElementById(inputId);
  const err = document.getElementById(errorId);
  if (!el || !err) return;

  // Support both old .input-wrap (login) and new .sc-input-wrap (signup) wrappers
  const wrap = document.getElementById('wrap-' + inputId) || el.closest('.input-wrap');

  if (msg) {
    if (wrap) wrap.classList.add('is-error', 'sc-error-state');
    err.textContent = msg;
  } else {
    if (wrap) wrap.classList.remove('is-error', 'sc-error-state');
    err.textContent = '';
  }
}

function clearFieldError(inputId, errorId) {
  setFieldError(inputId, errorId, '');
}

// ── Guards ─────────────────────────────────────
/**
 * Call on dashboard.html — redirects to login if no session.
 */
function requireAuth() {
  if (!Storage.getSession()) {
    window.location.href = 'login.html';
  }
}

/**
 * Call on login/signup — redirects to dashboard if already logged in.
 */
function redirectIfLoggedIn() {
  if (Storage.getSession()) {
    window.location.href = 'dashboard.html';
  }
}

// ── Logout ─────────────────────────────────────
function logout() {
  Storage.clearSession();
  showAuthToast('Logged out successfully. Goodbye!', 'info');
  setTimeout(() => { window.location.href = 'login.html'; }, 1000);
}

// ══════════════════════════════════════════════
//  SIGNUP
// ══════════════════════════════════════════════
function initSignup() {
  redirectIfLoggedIn();

  const form = document.getElementById('signupForm');
  if (!form) return;

  // Live validation clear on input
  ['signupName','signupEmail','signupUsername','signupPassword','signupConfirm'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => clearFieldError(id, id + 'Error'));
  });

  // Password strength indicator
  const pwdInput = document.getElementById('signupPassword');
  if (pwdInput) {
    pwdInput.addEventListener('input', () => {
      updateStrengthBar(pwdInput.value);
    });
  }

  // Toggle password visibility
  document.querySelectorAll('.toggle-pw').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      const isText = target.type === 'text';
      target.type = isText ? 'password' : 'text';
      btn.textContent = isText ? '👁️' : '🙈';
    });
  });

  form.addEventListener('submit', handleSignup);
}

function updateStrengthBar(pwd) {
  const bar   = document.getElementById('strengthBar');
  const label = document.getElementById('strengthLabel');
  if (!bar || !label) return;

  let score = 0;
  if (pwd.length >= 8)          score++;
  if (/[A-Z]/.test(pwd))        score++;
  if (/[0-9]/.test(pwd))        score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;

  const levels = [
    { label: '',        color: 'transparent', width: '0%' },
    { label: 'Weak',    color: '#ef4444',     width: '25%' },
    { label: 'Fair',    color: '#f59e0b',     width: '50%' },
    { label: 'Good',    color: '#3b82f6',     width: '75%' },
    { label: 'Strong',  color: '#10b981',     width: '100%' },
  ];
  const lvl = levels[score] || levels[0];
  bar.style.width       = lvl.width;
  bar.style.background  = lvl.color;
  label.textContent     = lvl.label;
  label.style.color     = lvl.color;
}

function handleSignup(e) {
  e.preventDefault();
  let valid = true;

  const fullName = document.getElementById('signupName').value.trim();
  const email    = document.getElementById('signupEmail').value.trim();
  const username = document.getElementById('signupUsername').value.trim();
  const password = document.getElementById('signupPassword').value;
  const confirm  = document.getElementById('signupConfirm').value;
  const country  = document.getElementById('signupCountry').value;

  // Validate fields
  if (!fullName) {
    setFieldError('signupName', 'signupNameError', 'Full name is required.'); valid = false;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFieldError('signupEmail', 'signupEmailError', 'Enter a valid email.'); valid = false;
  }
  if (!username || username.length < 3) {
    setFieldError('signupUsername', 'signupUsernameError', 'Username must be at least 3 characters.'); valid = false;
  } else if (Storage.userExists(username)) {
    setFieldError('signupUsername', 'signupUsernameError', 'Username is already taken.'); valid = false;
  }
  if (!password || password.length < 6) {
    setFieldError('signupPassword', 'signupPasswordError', 'Password must be at least 6 characters.'); valid = false;
  }
  if (!country) {
    showAuthToast('Please select your country.', 'warning');
    valid = false;
  }
  if (password !== confirm) {
    setFieldError('signupConfirm', 'signupConfirmError', 'Passwords do not match.'); valid = false;
  }

  if (!valid) return;

  const result = Storage.registerUser({ fullName, email, username, password, country });
  if (!result.ok) {
    setFieldError('signupUsername', 'signupUsernameError', result.msg);
    return;
  }

  showAuthToast('Account created! Redirecting to login…', 'success');
  setTimeout(() => { window.location.href = 'login.html?registered=1'; }, 1600);
}

// ══════════════════════════════════════════════
//  LOGIN
// ══════════════════════════════════════════════
function initLogin() {
  redirectIfLoggedIn();

  // Show success message after signup redirect
  const params = new URLSearchParams(window.location.search);
  if (params.get('registered')) {
    showAuthToast('Account created! Please log in.', 'success');
  }

  const form = document.getElementById('loginForm');
  if (!form) return;

  ['loginUsername','loginPassword'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => clearFieldError(id, id + 'Error'));
  });

  document.querySelectorAll('.toggle-pw').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      const isText = target.type === 'text';
      target.type = isText ? 'password' : 'text';
      btn.textContent = isText ? '👁️' : '🙈';
    });
  });

  form.addEventListener('submit', handleLogin);
}

function handleLogin(e) {
  e.preventDefault();
  let valid = true;

  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;

  if (!username) {
    setFieldError('loginUsername', 'loginUsernameError', 'Username is required.'); valid = false;
  }
  if (!password) {
    setFieldError('loginPassword', 'loginPasswordError', 'Password is required.'); valid = false;
  }
  if (!valid) return;

  const result = Storage.loginUser(username, password);
  if (!result.ok) {
    showAuthToast(result.msg, 'error');
    setFieldError('loginPassword', 'loginPasswordError', result.msg);
    return;
  }

  Storage.setSession(result.user.username);
  showAuthToast(`Welcome back, ${result.user.fullName.split(' ')[0]}!`, 'success');
  setTimeout(() => { window.location.href = 'dashboard.html'; }, 900);
}

// ── Auto-init based on page ────────────────────
document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('signupForm')) initSignup();
  if (document.getElementById('loginForm'))  initLogin();
});
