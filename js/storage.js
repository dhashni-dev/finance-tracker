/**
 * storage.js
 * ─────────────────────────────────────────────
 * Centralised Local Storage layer.
 * All data is namespaced per user so no two
 * accounts ever share records.
 *
 * NOTE: This is a demo / portfolio project.
 * Authentication is simulated client-side with
 * Local Storage. In production, use a proper
 * backend with hashed passwords and JWT/sessions.
 */

const Storage = (() => {

  // ── Keys ───────────────────────────────────
  const KEYS = {
    USERS:   'fiq_users',
    SESSION: 'fiq_session',
    THEME:   'fiq_theme',
  };

  const COUNTRY_CURRENCY_MAP = {
    US: { country: 'United States', currencyCode: 'USD', currencyLocale: 'en-US', currencySymbol: '$' },
    IN: { country: 'India', currencyCode: 'INR', currencyLocale: 'en-IN', currencySymbol: '₹' },
    GB: { country: 'United Kingdom', currencyCode: 'GBP', currencyLocale: 'en-GB', currencySymbol: '£' },
    AE: { country: 'United Arab Emirates', currencyCode: 'AED', currencyLocale: 'ar-AE', currencySymbol: 'د.إ' },
    CA: { country: 'Canada', currencyCode: 'CAD', currencyLocale: 'en-CA', currencySymbol: 'C$' },
    AU: { country: 'Australia', currencyCode: 'AUD', currencyLocale: 'en-AU', currencySymbol: 'A$' },
    EU: { country: 'European Union', currencyCode: 'EUR', currencyLocale: 'de-DE', currencySymbol: '€' },
    JP: { country: 'Japan', currencyCode: 'JPY', currencyLocale: 'ja-JP', currencySymbol: '¥' },
    SG: { country: 'Singapore', currencyCode: 'SGD', currencyLocale: 'en-SG', currencySymbol: 'S$' },
    ZA: { country: 'South Africa', currencyCode: 'ZAR', currencyLocale: 'en-ZA', currencySymbol: 'R' },
    NG: { country: 'Nigeria', currencyCode: 'NGN', currencyLocale: 'en-NG', currencySymbol: '₦' },
    PK: { country: 'Pakistan', currencyCode: 'PKR', currencyLocale: 'en-PK', currencySymbol: '₨' },
    BD: { country: 'Bangladesh', currencyCode: 'BDT', currencyLocale: 'bn-BD', currencySymbol: '৳' },
    LK: { country: 'Sri Lanka', currencyCode: 'LKR', currencyLocale: 'si-LK', currencySymbol: 'රු' },
    MY: { country: 'Malaysia', currencyCode: 'MYR', currencyLocale: 'ms-MY', currencySymbol: 'RM' },
    PH: { country: 'Philippines', currencyCode: 'PHP', currencyLocale: 'en-PH', currencySymbol: '₱' },
    NZ: { country: 'New Zealand', currencyCode: 'NZD', currencyLocale: 'en-NZ', currencySymbol: 'NZ$' },
  };

  // ── Helpers ────────────────────────────────
  const userKey = (username, type) => `fiq_${username}_${type}`;

  function getCurrencyMeta(country) {
    return COUNTRY_CURRENCY_MAP[country] || COUNTRY_CURRENCY_MAP.US;
  }

  // ── User accounts ──────────────────────────
  function getUsers() {
    return JSON.parse(localStorage.getItem(KEYS.USERS)) || {};
  }

  function saveUsers(users) {
    localStorage.setItem(KEYS.USERS, JSON.stringify(users));
  }

  function userExists(username) {
    return !!getUsers()[username.toLowerCase()];
  }

  /**
   * Register a new user.
   * Passwords are stored as-is for demo purposes only.
   * A real app would hash with bcrypt or similar server-side.
   */
  function registerUser({ fullName, email, username, password, country }) {
    const users = getUsers();
    const key   = username.toLowerCase();
    if (users[key]) return { ok: false, msg: 'Username already taken.' };

    const currencyMeta = getCurrencyMeta(country);
    users[key] = {
      fullName,
      email,
      username: key,
      password,          // ⚠️ Demo only — never store plain passwords in production
      country: country || 'US',
      countryName: currencyMeta.country,
      currencyCode: currencyMeta.currencyCode,
      currencyLocale: currencyMeta.currencyLocale,
      currencySymbol: currencyMeta.currencySymbol,
      createdAt: new Date().toISOString(),
    };
    saveUsers(users);
    return { ok: true };
  }

  /**
   * Verify credentials and return user object on success.
   */
  function loginUser(username, password) {
    const users = getUsers();
    const user  = users[username.toLowerCase()];
    if (!user)               return { ok: false, msg: 'Username not found.' };
    if (user.password !== password) return { ok: false, msg: 'Incorrect password.' };
    return { ok: true, user };
  }

  // ── Session ────────────────────────────────
  function setSession(username) {
    localStorage.setItem(KEYS.SESSION, username.toLowerCase());
  }

  function getSession() {
    return localStorage.getItem(KEYS.SESSION);
  }

  function clearSession() {
    localStorage.removeItem(KEYS.SESSION);
  }

  function deleteUserAccount(username) {
    const users = getUsers();
    const key = username.toLowerCase();
    if (!users[key]) return { ok: false, msg: 'Account not found.' };

    delete users[key];
    saveUsers(users);

    const dataKeys = Object.keys(localStorage).filter(k => k.startsWith(`fiq_${key}_`));
    dataKeys.forEach(k => localStorage.removeItem(k));

    if (getSession() === key) {
      clearSession();
    }

    return { ok: true };
  }

  function getCurrentUser() {
    const username = getSession();
    if (!username) return null;
    const users = getUsers();
    return users[username] || null;
  }

  // ── User-scoped data ───────────────────────
  function getData(username, type) {
    return JSON.parse(localStorage.getItem(userKey(username, type))) || [];
  }

  function setData(username, type, data) {
    localStorage.setItem(userKey(username, type), JSON.stringify(data));
  }

  function getObject(username, type) {
    return JSON.parse(localStorage.getItem(userKey(username, type))) || {};
  }

  function setObject(username, type, data) {
    localStorage.setItem(userKey(username, type), JSON.stringify(data));
  }

  // ── Theme ──────────────────────────────────
  function getTheme() {
    return localStorage.getItem(KEYS.THEME) || 'light';
  }

  function setTheme(theme) {
    localStorage.setItem(KEYS.THEME, theme);
  }

  return {
    userExists, registerUser, loginUser,
    setSession, getSession, clearSession, deleteUserAccount, getCurrentUser,
    getData, setData, getObject, setObject,
    getCurrencyMeta,
    getTheme, setTheme,
  };
})();
