/**
 * dashboard.js
 * ─────────────────────────────────────────────
 * Multi-user Personal Finance Dashboard.
 * All data is scoped to the currently logged-in
 * user via storage.js helpers.
 *
 * Extends the original ExpenseIQ feature set with:
 *  • User authentication guard
 *  • Per-user expense / income / budget data
 *  • Global monthly budget + per-category budgets
 *  • Health category added
 *  • Profile page
 *  • Logout confirmation modal
 *  • Income CSV export
 *  • 3 analytics charts (donut, bar, line trend)
 */

// ── Auth guard ─────────────────────────────────
if (typeof requireAuth === 'function') {
  requireAuth(); // redirect to login.html if no session (defined in auth.js)
}

// ── Current user ───────────────────────────────
let currentUser = Storage.getCurrentUser();

// ── User-scoped reactive state ──────────────────
let expenses = [];
let incomes  = [];
let budgets  = {};

if (currentUser) {
  expenses = Storage.getData(currentUser.username, 'expenses');
  incomes  = Storage.getData(currentUser.username, 'incomes');
  budgets  = Storage.getObject(currentUser.username, 'budgets');  // { global: 0, Food: 0, … }
}

let sortState = { field: 'date', dir: 'desc' };

// ── Category config (Health added) ─────────────
const CATEGORIES = {
  Food:          { icon: '🍔', color: '#f97316', bg: '#fff7ed' },
  Transport:     { icon: '🚗', color: '#3b82f6', bg: '#eff6ff' },
  Shopping:      { icon: '🛍️', color: '#ec4899', bg: '#fdf2f8' },
  Bills:         { icon: '🧾', color: '#8b5cf6', bg: '#f5f3ff' },
  Entertainment: { icon: '🎬', color: '#14b8a6', bg: '#f0fdfa' },
  Education:     { icon: '📚', color: '#10b981', bg: '#ecfdf5' },
  Health:        { icon: '🏥', color: '#0ea5e9', bg: '#f0f9ff' },
  Other:         { icon: '📦', color: '#94a3b8', bg: '#f8fafc' },
};

// ── Chart instances ─────────────────────────────
let categoryChartInst  = null;
let monthlyChartInst   = null;
let analyticsDonutInst = null;
let incomeVsExpInst    = null;
let trendChartInst     = null;

// ══════════════════════════════════════════════
//  PERSISTENCE HELPERS
// ══════════════════════════════════════════════
function saveExpenses() { Storage.setData(currentUser.username, 'expenses', expenses); }
function saveIncomes()  { Storage.setData(currentUser.username, 'incomes',  incomes); }
function saveBudgets()  { Storage.setObject(currentUser.username, 'budgets', budgets); }

// ══════════════════════════════════════════════
//  UTILITIES
// ══════════════════════════════════════════════
function getCurrencyMeta(user = currentUser) {
  const fallback = { currencyCode: 'USD', currencyLocale: 'en-US', currencySymbol: '$' };
  if (!user) return fallback;
  if (user.currencyCode) {
    return {
      currencyCode: user.currencyCode,
      currencyLocale: user.currencyLocale || 'en-US',
      currencySymbol: user.currencySymbol || '$',
    };
  }
  return fallback;
}

function formatCurrency(value, user = currentUser) {
  const meta = getCurrencyMeta(user);
  return new Intl.NumberFormat(meta.currencyLocale, {
    style: 'currency',
    currency: meta.currencyCode,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

const fmt   = n => formatCurrency(n, currentUser);
const uid   = () => '_' + Math.random().toString(36).slice(2, 10);
const today = () => new Date().toISOString().split('T')[0];
const escHtml = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

function formatDate(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ── Toast ───────────────────────────────────────
function showToast(message, type = 'success') {
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span class="toast-icon">${icons[type]}</span><span>${message}</span>`;
  document.getElementById('toastContainer').appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

// ── Delete modal ────────────────────────────────
let pendingDeleteFn = null;
function showDeleteModal(label, onConfirm) {
  document.getElementById('modalMessage').textContent = `Delete "${label}"? This cannot be undone.`;
  document.getElementById('deleteModal').classList.add('open');
  pendingDeleteFn = onConfirm;
}

// ══════════════════════════════════════════════
//  NAVIGATION
// ══════════════════════════════════════════════
const SECTION_TITLES = {
  dashboard: 'Dashboard', expenses: 'Expenses', income: 'Income',
  budget: 'Budget', analytics: 'Analytics', profile: 'Profile',
};

function navigate(id) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  document.getElementById('section-' + id)?.classList.add('active');
  document.querySelector(`.nav-item[data-section="${id}"]`)?.classList.add('active');
  document.getElementById('topbarTitle').textContent = SECTION_TITLES[id] || '';

  if (id === 'analytics') renderAnalyticsCharts();
  if (id === 'profile')   renderProfile();
  closeSidebar();
}

function openSidebar() {
  document.getElementById('sidebar').classList.add('open');
  let ov = document.getElementById('sidebarOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.className = 'sidebar-overlay'; ov.id = 'sidebarOverlay';
    ov.addEventListener('click', closeSidebar);
    document.body.appendChild(ov);
  }
  ov.classList.add('open');
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay')?.classList.remove('open');
}

// ══════════════════════════════════════════════
//  EXPENSE CRUD
// ══════════════════════════════════════════════
function validateExpenseForm() {
  let valid = true;
  const checks = [
    { id: 'expenseTitle',    err: 'titleError',    msg: 'Title is required.' },
    { id: 'expenseCategory', err: 'categoryError', msg: 'Please select a category.' },
    { id: 'expenseDate',     err: 'dateError',     msg: 'Date is required.' },
  ];
  checks.forEach(({ id, err, msg }) => {
    const el = document.getElementById(id);
    const er = document.getElementById(err);
    if (!el.value.trim()) { er.textContent = msg; el.classList.add('error'); valid = false; }
    else                  { er.textContent = '';  el.classList.remove('error'); }
  });
  const amtEl = document.getElementById('expenseAmount');
  const amtPar = amtEl.closest('.input-prefix');
  const amtErr = document.getElementById('amountError');
  if (!amtEl.value || parseFloat(amtEl.value) <= 0) {
    amtErr.textContent = 'Enter a valid amount.'; amtPar.classList.add('error'); valid = false;
  } else { amtErr.textContent = ''; amtPar.classList.remove('error'); }
  return valid;
}

function handleExpenseSubmit(e) {
  e.preventDefault();
  if (!validateExpenseForm()) return;

  const editId = document.getElementById('editId').value;
  const exp = {
    id:       editId || uid(),
    title:    document.getElementById('expenseTitle').value.trim(),
    amount:   parseFloat(document.getElementById('expenseAmount').value),
    category: document.getElementById('expenseCategory').value,
    date:     document.getElementById('expenseDate').value,
  };

  if (editId) {
    const idx = expenses.findIndex(x => x.id === editId);
    if (idx !== -1) expenses[idx] = exp;
    showToast('Expense updated!');
    cancelEdit();
  } else {
    expenses.unshift(exp);
    showToast('Expense added!');
    // Budget warning check
    checkBudgetAlert(exp.category, exp.amount);
  }

  saveExpenses();
  document.getElementById('expenseForm').reset();
  document.getElementById('expenseDate').value = today();
  refreshAll();
}

function checkBudgetAlert(category, amount) {
  const now = new Date();
  const monthSpent = expenses
    .filter(e => { const d = new Date(e.date+'T00:00:00'); return d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth() && e.category===category; })
    .reduce((s, e) => s + e.amount, 0) + amount;
  const catBudget = budgets[category];
  if (catBudget) {
    const pct = (monthSpent / catBudget) * 100;
    if (pct >= 100)  showToast(`⚠️ ${category} budget exceeded! Spent ${fmt(monthSpent)} of ${fmt(catBudget)}`, 'error');
    else if (pct >= 80) showToast(`${category} budget at ${pct.toFixed(0)}% — approaching limit.`, 'warning');
  }
  // Global budget check
  checkGlobalBudget();
}

function checkGlobalBudget() {
  const gb = budgets.global;
  if (!gb) return;
  const now = new Date();
  const monthTotal = expenses
    .filter(e => { const d = new Date(e.date+'T00:00:00'); return d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth(); })
    .reduce((s, e) => s + e.amount, 0);
  const pct = (monthTotal / gb) * 100;
  if (pct >= 100)  showToast(`Monthly budget exceeded! Spent ${fmt(monthTotal)} of ${fmt(gb)}.`, 'error');
  else if (pct >= 80 && pct < 100) showToast(`Monthly budget at ${pct.toFixed(0)}% — slow down!`, 'warning');
}

function editExpense(id) {
  const exp = expenses.find(x => x.id === id);
  if (!exp) return;
  document.getElementById('editId').value          = exp.id;
  document.getElementById('expenseTitle').value    = exp.title;
  document.getElementById('expenseAmount').value   = exp.amount;
  document.getElementById('expenseCategory').value = exp.category;
  document.getElementById('expenseDate').value     = exp.date;
  document.getElementById('formTitle').textContent  = 'Edit Expense';
  document.getElementById('submitBtn').textContent  = 'Update Expense';
  document.getElementById('cancelEdit').style.display = 'inline-flex';
  document.getElementById('addExpenseCard').scrollIntoView({ behavior: 'smooth' });
  navigate('expenses');
}

function cancelEdit() {
  document.getElementById('expenseForm').reset();
  document.getElementById('editId').value = '';
  document.getElementById('expenseDate').value = today();
  document.getElementById('formTitle').textContent = 'Add New Expense';
  document.getElementById('submitBtn').textContent = 'Add Expense';
  document.getElementById('cancelEdit').style.display = 'none';
}

function deleteExpense(id) {
  const exp = expenses.find(x => x.id === id);
  if (!exp) return;
  showDeleteModal(exp.title, () => {
    expenses = expenses.filter(x => x.id !== id);
    saveExpenses(); refreshAll();
    showToast('Expense deleted.', 'info');
  });
}

// ══════════════════════════════════════════════
//  EXPENSE TABLE RENDER
// ══════════════════════════════════════════════
function getFilteredExpenses() {
  const q    = document.getElementById('searchInput').value.toLowerCase();
  const cat  = document.getElementById('filterCategory').value;
  const from = document.getElementById('filterDateFrom').value;
  const to   = document.getElementById('filterDateTo').value;
  return expenses.filter(e => {
    if (q    && !e.title.toLowerCase().includes(q)) return false;
    if (cat  && e.category !== cat) return false;
    if (from && e.date < from) return false;
    if (to   && e.date > to)   return false;
    return true;
  });
}

function getSorted(list) {
  return [...list].sort((a, b) => {
    let va = a[sortState.field], vb = b[sortState.field];
    if (sortState.field === 'amount') { va = Number(va); vb = Number(vb); }
    if (va < vb) return sortState.dir === 'asc' ? -1 : 1;
    if (va > vb) return sortState.dir === 'asc' ?  1 : -1;
    return 0;
  });
}

function renderExpenseTable() {
  const tbody = document.getElementById('expenseTableBody');
  const empty = document.getElementById('emptyState');
  const rows  = getSorted(getFilteredExpenses());
  tbody.innerHTML = '';

  if (!rows.length) { empty.classList.add('visible'); return; }
  empty.classList.remove('visible');

  rows.forEach(exp => {
    const cat = CATEGORIES[exp.category] || CATEGORIES.Other;
    const tr  = document.createElement('tr');
    tr.innerHTML = `
      <td class="title-cell">${escHtml(exp.title)}</td>
      <td class="amount-cell">${fmt(exp.amount)}</td>
      <td><span class="category-badge" style="background:${cat.bg};color:${cat.color}">${cat.icon} ${exp.category}</span></td>
      <td class="date-cell">${formatDate(exp.date)}</td>
      <td><div class="action-btns">
        <button class="action-btn edit"   onclick="editExpense('${exp.id}')">✏️ Edit</button>
        <button class="action-btn delete" onclick="deleteExpense('${exp.id}')">🗑️ Delete</button>
      </div></td>`;
    tbody.appendChild(tr);
  });

  document.querySelectorAll('.expense-table th[data-sort]').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    if (th.dataset.sort === sortState.field) th.classList.add('sort-' + sortState.dir);
  });
}

// ══════════════════════════════════════════════
//  INCOME CRUD
// ══════════════════════════════════════════════
function validateIncomeForm() {
  let valid = true;
  [{ id: 'incomeSource', err: 'incomeSourceError', msg: 'Source is required.' },
   { id: 'incomeDate',   err: 'incomeDateError',   msg: 'Date is required.' }]
  .forEach(({ id, err, msg }) => {
    const el = document.getElementById(id), er = document.getElementById(err);
    if (!el.value.trim()) { er.textContent = msg; el.classList.add('error'); valid = false; }
    else                  { er.textContent = '';  el.classList.remove('error'); }
  });
  const amtEl = document.getElementById('incomeAmount');
  const amtPar = amtEl.closest('.input-prefix');
  const amtErr = document.getElementById('incomeAmountError');
  if (!amtEl.value || parseFloat(amtEl.value) <= 0) {
    amtErr.textContent = 'Enter a valid amount.'; amtPar.classList.add('error'); valid = false;
  } else { amtErr.textContent = ''; amtPar.classList.remove('error'); }
  return valid;
}

function handleIncomeSubmit(e) {
  e.preventDefault();
  if (!validateIncomeForm()) return;
  const editId = document.getElementById('editIncomeId').value;
  const entry  = {
    id:     editId || uid(),
    source: document.getElementById('incomeSource').value.trim(),
    amount: parseFloat(document.getElementById('incomeAmount').value),
    date:   document.getElementById('incomeDate').value,
  };
  if (editId) {
    const idx = incomes.findIndex(x => x.id === editId);
    if (idx !== -1) incomes[idx] = entry;
    showToast('Income updated!'); cancelIncomeEdit();
  } else {
    incomes.unshift(entry); showToast('Income added!');
  }
  saveIncomes();
  document.getElementById('incomeForm').reset();
  document.getElementById('incomeDate').value = today();
  renderIncomeTable(); renderStats();
}

function editIncome(id) {
  const inc = incomes.find(x => x.id === id);
  if (!inc) return;
  document.getElementById('editIncomeId').value = inc.id;
  document.getElementById('incomeSource').value = inc.source;
  document.getElementById('incomeAmount').value = inc.amount;
  document.getElementById('incomeDate').value   = inc.date;
  document.getElementById('incomeFormTitle').textContent = 'Edit Income';
  document.getElementById('incomeSubmitBtn').textContent = 'Update Income';
  document.getElementById('cancelIncomeEdit').style.display = 'inline-flex';
}

function cancelIncomeEdit() {
  document.getElementById('incomeForm').reset();
  document.getElementById('editIncomeId').value = '';
  document.getElementById('incomeDate').value = today();
  document.getElementById('incomeFormTitle').textContent = 'Add Income';
  document.getElementById('incomeSubmitBtn').textContent = 'Add Income';
  document.getElementById('cancelIncomeEdit').style.display = 'none';
}

function deleteIncome(id) {
  const inc = incomes.find(x => x.id === id);
  if (!inc) return;
  showDeleteModal(inc.source, () => {
    incomes = incomes.filter(x => x.id !== id);
    saveIncomes(); renderIncomeTable(); renderStats();
    showToast('Income deleted.', 'info');
  });
}

function renderIncomeTable() {
  const tbody = document.getElementById('incomeTableBody');
  const empty = document.getElementById('incomeEmptyState');
  const sorted = [...incomes].sort((a, b) => b.date.localeCompare(a.date));
  tbody.innerHTML = '';
  if (!sorted.length) { empty.classList.add('visible'); return; }
  empty.classList.remove('visible');
  sorted.forEach(inc => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="font-weight:500">${escHtml(inc.source)}</td>
      <td class="amount-income">${fmt(inc.amount)}</td>
      <td class="date-cell">${formatDate(inc.date)}</td>
      <td><div class="action-btns">
        <button class="action-btn edit"   onclick="editIncome('${inc.id}')">✏️ Edit</button>
        <button class="action-btn delete" onclick="deleteIncome('${inc.id}')">🗑️ Delete</button>
      </div></td>`;
    tbody.appendChild(tr);
  });
}

// ══════════════════════════════════════════════
//  DASHBOARD STATS
// ══════════════════════════════════════════════
function renderStats() {
  const totalExp  = expenses.reduce((s, e) => s + e.amount, 0);
  const totalInc  = incomes.reduce((s, i) => s + i.amount, 0);
  const balance   = totalInc - totalExp;
  const highest   = expenses.length ? Math.max(...expenses.map(e => e.amount)) : 0;

  const now = new Date();
  const monthTotal = expenses
    .filter(e => { const d = new Date(e.date+'T00:00:00'); return d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth(); })
    .reduce((s, e) => s + e.amount, 0);

  const gb        = budgets.global || 0;
  const remaining = gb ? Math.max(gb - monthTotal, 0) : 0;

  document.getElementById('statTotalIncome').textContent    = fmt(totalInc);
  document.getElementById('statTotalExpenses').textContent  = fmt(totalExp);
  document.getElementById('statTransactions').textContent   = expenses.length;
  document.getElementById('statHighest').textContent        = fmt(highest);
  document.getElementById('statMonthSpend').textContent     = fmt(monthTotal);
  document.getElementById('statMonthlyBudget').textContent  = gb ? fmt(gb) : 'Not set';
  document.getElementById('statBudgetRemaining').textContent = gb ? fmt(remaining) : '—';

  const balEl = document.getElementById('statBalance');
  balEl.textContent = fmt(balance);
  balEl.style.color = balance >= 0 ? 'var(--success)' : 'var(--danger)';

  // Budget overview bar
  const pct     = gb ? Math.min((monthTotal / gb) * 100, 100) : 0;
  const fill    = document.getElementById('budgetOverviewFill');
  const badge   = document.getElementById('budgetPctBadge');
  const status  = !gb ? '' : pct >= 100 ? 'progress-over' : pct >= 80 ? 'progress-warn' : 'progress-ok';
  const track   = document.getElementById('budgetOverviewFill').closest('.progress-bar-track');
  if (track) { track.className = 'progress-bar-track budget-overview-track ' + status; }
  fill.style.width = pct + '%';
  badge.textContent = pct.toFixed(0) + '% used';
  document.getElementById('budgetSpentLabel').textContent = `Spent: ${fmt(monthTotal)}`;
  document.getElementById('budgetLimitLabel').textContent = gb ? `Budget: ${fmt(gb)}` : 'Budget: Not set';

  // Greeting
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = currentUser.fullName.split(' ')[0];
  document.getElementById('dashGreeting').textContent = `${greeting}, ${first} — here's your overview`;
}

// ── Recent transactions ────────────────────────
function renderRecentExpenses() {
  const container = document.getElementById('recentExpensesList');
  const recent    = [...expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  if (!recent.length) {
    container.innerHTML = `<div class="empty-state visible"><div class="empty-icon">🧾</div><h3>No expenses yet</h3><p>Add your first expense to see it here.</p></div>`;
    return;
  }
  container.innerHTML = recent.map(exp => {
    const cat = CATEGORIES[exp.category] || CATEGORIES.Other;
    return `<div class="recent-item">
      <div class="recent-icon" style="background:${cat.bg}">${cat.icon}</div>
      <div class="recent-info">
        <div class="recent-title">${escHtml(exp.title)}</div>
        <div class="recent-date">${exp.category} • ${formatDate(exp.date)}</div>
      </div>
      <div class="recent-amount">${fmt(exp.amount)}</div>
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════════
//  BUDGET
// ══════════════════════════════════════════════
function renderBudgets() {
  const grid = document.getElementById('budgetGrid');
  const now  = new Date();

  // Populate global budget input
  const gbInput = document.getElementById('globalBudgetInput');
  if (gbInput) gbInput.value = budgets.global || '';

  // Calculate this-month spending per category
  const monthSpent = {};
  expenses.forEach(e => {
    const d = new Date(e.date + 'T00:00:00');
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
      monthSpent[e.category] = (monthSpent[e.category] || 0) + e.amount;
    }
  });

  grid.innerHTML = Object.entries(CATEGORIES).map(([cat, cfg]) => {
    const spent  = monthSpent[cat] || 0;
    const budget = budgets[cat]    || 0;
    const pct    = budget ? Math.min((spent / budget) * 100, 100) : 0;
    const status = !budget ? '' : pct >= 100 ? 'progress-over' : pct >= 80 ? 'progress-warn' : 'progress-ok';

    return `<div class="budget-card">
      <div class="budget-card-header">
        <div class="budget-category" style="color:${cfg.color}">${cfg.icon} ${cat}</div>
        <div class="budget-amounts">
          <span>${fmt(spent)}</span> / ${budget ? fmt(budget) : 'No limit'}
        </div>
      </div>
      ${budget ? `
        <div class="progress-bar-track ${status}">
          <div class="progress-bar-fill" style="width:${pct}%"></div>
        </div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">${pct.toFixed(0)}% used this month</div>
      ` : ''}
      <div class="budget-input-row">
        <input type="number" id="budget_${cat}" placeholder="Set limit (${getCurrencyMeta(currentUser).currencyCode})" min="0" step="1"
               value="${budget || ''}" />
        <button onclick="setCategoryBudget('${cat}')">Save</button>
      </div>
    </div>`;
  }).join('');
}

function setCategoryBudget(cat) {
  const val = parseFloat(document.getElementById('budget_' + cat).value);
  if (isNaN(val) || val < 0) { showToast('Enter a valid budget amount.', 'error'); return; }
  budgets[cat] = val;
  saveBudgets();
  renderBudgets();
  renderStats();
  showToast(`Budget set for ${cat}!`);
}

function saveGlobalBudget() {
  const val = parseFloat(document.getElementById('globalBudgetInput').value);
  if (isNaN(val) || val < 0) { showToast('Enter a valid budget amount.', 'error'); return; }
  budgets.global = val;
  saveBudgets();
  renderStats();
  renderBudgets();
  showToast('Monthly budget saved!');
}

function deleteGlobalBudget() {
  budgets.global = 0;
  saveBudgets();
  document.getElementById('globalBudgetInput').value = '';
  renderStats();
  renderBudgets();
  showToast('Monthly budget removed.', 'info');
}

// ══════════════════════════════════════════════
//  CHARTS
// ══════════════════════════════════════════════
function getChartTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return {
    textColor: dark ? '#94a3b8' : '#64748b',
    gridColor: dark ? '#334155' : '#e2e8f0',
    surface:   dark ? '#1e293b' : '#ffffff',
  };
}

function buildCategoryData() {
  const totals = {};
  expenses.forEach(e => { totals[e.category] = (totals[e.category] || 0) + e.amount; });
  const labels = Object.keys(totals);
  const data   = Object.values(totals);
  const colors = labels.map(l => (CATEGORIES[l] || CATEGORIES.Other).color);
  return { labels, data, colors };
}

function renderCategoryChart() {
  const { labels, data, colors } = buildCategoryData();
  const theme = getChartTheme();
  const ctx   = document.getElementById('categoryChart').getContext('2d');
  if (categoryChartInst) categoryChartInst.destroy();
  if (!labels.length) { ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); return; }
  categoryChartInst = new Chart(ctx, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 2, borderColor: theme.surface }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { color: theme.textColor, padding: 12, boxWidth: 12 } },
        tooltip: { callbacks: { label: c => ` ${c.label}: ${fmt(c.raw)}` } }
      }
    }
  });
}

function renderMonthlyChart() {
  const yearSelect = document.getElementById('monthlyYear');
  const year  = parseInt(yearSelect.value) || new Date().getFullYear();
  const theme = getChartTheme();
  const ctx   = document.getElementById('monthlyChart').getContext('2d');
  const labels = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const expData = new Array(12).fill(0);
  const incData = new Array(12).fill(0);
  expenses.forEach(e => { const d = new Date(e.date+'T00:00:00'); if (d.getFullYear()===year) expData[d.getMonth()] += e.amount; });
  incomes.forEach(i  => { const d = new Date(i.date+'T00:00:00'); if (d.getFullYear()===year) incData[d.getMonth()] += i.amount; });
  if (monthlyChartInst) monthlyChartInst.destroy();
  monthlyChartInst = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Expenses', data: expData, backgroundColor: 'rgba(239,68,68,.75)',  borderRadius: 6 },
        { label: 'Income',   data: incData, backgroundColor: 'rgba(16,185,129,.75)', borderRadius: 6 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { grid: { color: theme.gridColor }, ticks: { color: theme.textColor } },
        y: { grid: { color: theme.gridColor }, ticks: { color: theme.textColor, callback: v => '$'+v } }
      },
      plugins: {
        legend: { labels: { color: theme.textColor } },
        tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.raw)}` } }
      }
    }
  });
}

function populateYearSelect() {
  const years = new Set(expenses.map(e => e.date.slice(0,4)));
  years.add(String(new Date().getFullYear()));
  const sel     = document.getElementById('monthlyYear');
  const current = sel.value || String(new Date().getFullYear());
  sel.innerHTML = [...years].sort((a,b) => b-a)
    .map(y => `<option value="${y}" ${y===current?'selected':''}>${y}</option>`).join('');
}

// ── Analytics charts (full section) ────────────
function renderAnalyticsCharts() {
  const theme = getChartTheme();

  // 1. Pie — category breakdown
  const { labels, data, colors } = buildCategoryData();
  const ctxD = document.getElementById('analyticsDonut').getContext('2d');
  if (analyticsDonutInst) analyticsDonutInst.destroy();
  if (labels.length) {
    analyticsDonutInst = new Chart(ctxD, {
      type: 'pie',
      data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 2, borderColor: theme.surface }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'right', labels: { color: theme.textColor, boxWidth: 12 } },
                   tooltip: { callbacks: { label: c => ` ${c.label}: ${fmt(c.raw)}` } } }
      }
    });
  }

  // 2. Bar — income vs expenses last 6 months
  const ctxI = document.getElementById('incomeVsExpense').getContext('2d');
  if (incomeVsExpInst) incomeVsExpInst.destroy();
  const now = new Date();
  const months = [], expArr = [], incArr = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));
    const y = d.getFullYear(), m = d.getMonth();
    expArr.push(expenses.filter(e => { const ed = new Date(e.date+'T00:00:00'); return ed.getFullYear()===y && ed.getMonth()===m; }).reduce((s,e)=>s+e.amount,0));
    incArr.push(incomes.filter(i  => { const id = new Date(i.date+'T00:00:00'); return id.getFullYear()===y && id.getMonth()===m; }).reduce((s,i)=>s+i.amount,0));
  }
  incomeVsExpInst = new Chart(ctxI, {
    type: 'bar',
    data: {
      labels: months,
      datasets: [
        { label: 'Income',   data: incArr, backgroundColor: 'rgba(16,185,129,.75)', borderRadius: 6 },
        { label: 'Expenses', data: expArr, backgroundColor: 'rgba(239,68,68,.75)',  borderRadius: 6 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { grid: { color: theme.gridColor }, ticks: { color: theme.textColor } },
        y: { grid: { color: theme.gridColor }, ticks: { color: theme.textColor, callback: v => '$'+v } }
      },
      plugins: { legend: { labels: { color: theme.textColor } } }
    }
  });

  // 3. Line — monthly expense trend (last 12 months)
  const ctxT = document.getElementById('monthlyTrendChart').getContext('2d');
  if (trendChartInst) trendChartInst.destroy();
  const tMonths = [], tExpArr = [], tIncArr = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    tMonths.push(d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));
    const y = d.getFullYear(), m = d.getMonth();
    tExpArr.push(expenses.filter(e => { const ed = new Date(e.date+'T00:00:00'); return ed.getFullYear()===y && ed.getMonth()===m; }).reduce((s,e)=>s+e.amount,0));
    tIncArr.push(incomes.filter(i  => { const id = new Date(i.date+'T00:00:00'); return id.getFullYear()===y && id.getMonth()===m; }).reduce((s,i)=>s+i.amount,0));
  }
  trendChartInst = new Chart(ctxT, {
    type: 'line',
    data: {
      labels: tMonths,
      datasets: [
        { label: 'Income',   data: tIncArr, borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,.1)', fill: true, tension: .4, pointBackgroundColor: '#10b981' },
        { label: 'Expenses', data: tExpArr, borderColor: '#ef4444', backgroundColor: 'rgba(239,68,68,.1)',  fill: true, tension: .4, pointBackgroundColor: '#ef4444' }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { grid: { color: theme.gridColor }, ticks: { color: theme.textColor } },
        y: { grid: { color: theme.gridColor }, ticks: { color: theme.textColor, callback: v => '$'+v } }
      },
      plugins: { legend: { labels: { color: theme.textColor } } }
    }
  });
}

// ══════════════════════════════════════════════
//  MONTHLY SUMMARY TABLE
// ══════════════════════════════════════════════
function renderMonthlySummary() {
  const byMonth = {};
  expenses.forEach(e => {
    const key = e.date.slice(0, 7);
    if (!byMonth[key]) byMonth[key] = { exp: 0, inc: 0, count: 0 };
    byMonth[key].exp   += e.amount;
    byMonth[key].count += 1;
  });
  incomes.forEach(i => {
    const key = i.date.slice(0, 7);
    if (!byMonth[key]) byMonth[key] = { exp: 0, inc: 0, count: 0 };
    byMonth[key].inc += i.amount;
  });

  const rows = Object.entries(byMonth).sort((a,b) => b[0].localeCompare(a[0]));
  const container = document.getElementById('monthlySummaryTable');
  if (!rows.length) {
    container.innerHTML = '<p style="padding:20px;color:var(--text-muted)">No data yet.</p>';
    return;
  }
  container.innerHTML = `<table class="monthly-summary">
    <thead><tr><th>Month</th><th>Income</th><th>Expenses</th><th>Net</th><th>Transactions</th></tr></thead>
    <tbody>${rows.map(([k, v]) => {
      const [y, m] = k.split('-');
      const label  = new Date(y, m-1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const net    = v.inc - v.exp;
      return `<tr>
        <td>${label}</td>
        <td style="color:var(--success);font-weight:600">${fmt(v.inc)}</td>
        <td style="color:var(--danger);font-weight:600">${fmt(v.exp)}</td>
        <td style="font-weight:600;color:${net>=0?'var(--success)':'var(--danger)'}">${fmt(net)}</td>
        <td>${v.count}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>`;
}

// ══════════════════════════════════════════════
//  PROFILE
// ══════════════════════════════════════════════
function renderProfile() {
  const u = currentUser;
  const initial = u.fullName.charAt(0).toUpperCase();
  document.getElementById('profileAvatar').textContent  = initial;
  document.getElementById('profileName').textContent    = u.fullName;
  document.getElementById('profileFullName').textContent = u.fullName;
  document.getElementById('profileEmail').textContent   = u.email;
  document.getElementById('profileUsername').textContent = '@' + u.username;
  document.getElementById('profileExpCount').textContent = expenses.length + ' records';
  document.getElementById('profileIncCount').textContent = incomes.length  + ' records';
  const since = new Date(u.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  document.getElementById('profileSince').textContent = 'Member since ' + since;
}

// ══════════════════════════════════════════════
//  CSV EXPORTS
// ══════════════════════════════════════════════
function getMonthlySummaryExportRows() {
  const byMonth = {};
  expenses.forEach(e => {
    const key = e.date.slice(0, 7);
    if (!byMonth[key]) byMonth[key] = { exp: 0, inc: 0, count: 0 };
    byMonth[key].exp += e.amount;
    byMonth[key].count += 1;
  });
  incomes.forEach(i => {
    const key = i.date.slice(0, 7);
    if (!byMonth[key]) byMonth[key] = { exp: 0, inc: 0, count: 0 };
    byMonth[key].inc += i.amount;
  });

  return Object.entries(byMonth).sort((a, b) => b[0].localeCompare(a[0])).map(([key, value]) => {
    const [y, m] = key.split('-');
    const label = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const net = value.inc - value.exp;
    return [label, value.inc.toFixed(2), value.exp.toFixed(2), net.toFixed(2), value.count];
  });
}

function exportExpensesCSV() {
  if (!expenses.length) { showToast('No expenses to export.', 'warning'); return; }
  const rows = [];
  rows.push(['FinanceIQ Expense Export']);
  rows.push(['User', currentUser?.fullName || '']);
  rows.push(['Username', currentUser?.username || '']);
  rows.push(['Currency', currentUser?.currencyCode || 'USD']);
  rows.push([]);
  rows.push(['Monthly Summary']);
  rows.push(['Month', 'Income', 'Expenses', 'Net', 'Transactions']);
  rows.push(...getMonthlySummaryExportRows());
  rows.push([]);
  rows.push(['Expense Details']);
  rows.push(['Title', 'Amount', 'Category', 'Date']);
  rows.push(...expenses.map(e => [`"${e.title.replace(/"/g,'""')}"`, e.amount.toFixed(2), e.category, e.date]));
  downloadCSV(rows, `expenses_${currentUser.username}_${today()}.csv`);
  showToast('Expenses exported!');
}

function exportIncomeCSV() {
  if (!incomes.length) { showToast('No income to export.', 'warning'); return; }
  const rows = [];
  rows.push(['FinanceIQ Income Export']);
  rows.push(['User', currentUser?.fullName || '']);
  rows.push(['Username', currentUser?.username || '']);
  rows.push(['Currency', currentUser?.currencyCode || 'USD']);
  rows.push([]);
  rows.push(['Monthly Summary']);
  rows.push(['Month', 'Income', 'Expenses', 'Net', 'Transactions']);
  rows.push(...getMonthlySummaryExportRows());
  rows.push([]);
  rows.push(['Income Details']);
  rows.push(['Source', 'Amount', 'Date']);
  rows.push(...incomes.map(i => [`"${i.source.replace(/"/g,'""')}"`, i.amount.toFixed(2), i.date]));
  downloadCSV(rows, `income_${currentUser.username}_${today()}.csv`);
  showToast('Income exported!');
}

function exportAllCSV() {
  const rows = [];
  rows.push(['FinanceIQ Full Export']);
  rows.push(['User', currentUser?.fullName || '']);
  rows.push(['Username', currentUser?.username || '']);
  rows.push(['Currency', currentUser?.currencyCode || 'USD']);
  rows.push([]);
  rows.push(['Monthly Summary']);
  rows.push(['Month', 'Income', 'Expenses', 'Net', 'Transactions']);
  rows.push(...getMonthlySummaryExportRows());
  rows.push([]);
  rows.push(['Expense Details']);
  rows.push(['Title', 'Amount', 'Category', 'Date']);
  rows.push(...expenses.map(e => [`"${e.title.replace(/"/g,'""')}"`, e.amount.toFixed(2), e.category, e.date]));
  rows.push([]);
  rows.push(['Income Details']);
  rows.push(['Source', 'Amount', 'Date']);
  rows.push(...incomes.map(i => [`"${i.source.replace(/"/g,'""')}"`, i.amount.toFixed(2), i.date]));
  downloadCSV(rows, `finance_report_${currentUser.username}_${today()}.csv`);
  showToast('All data exported with monthly summary!');
}

function downloadCSV(rows, filename) {
  const csv  = rows.map(r => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ══════════════════════════════════════════════
//  THEME
// ══════════════════════════════════════════════
function applyTheme() {
  const theme = Storage.getTheme();
  document.documentElement.dataset.theme = theme;
  const btn = document.getElementById('themeToggle');
  btn.querySelector('.theme-icon').textContent  = theme === 'dark' ? '☀️' : '🌙';
  btn.querySelector('.theme-label').textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
}

function toggleTheme() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  const next   = isDark ? 'light' : 'dark';
  Storage.setTheme(next);
  applyTheme();
  renderCategoryChart();
  renderMonthlyChart();
}

// ══════════════════════════════════════════════
//  SIDEBAR USER INFO
// ══════════════════════════════════════════════
function renderUserInfo() {
  const u = currentUser;
  const avatarEl = document.getElementById('userAvatar');
  const nameEl = document.getElementById('userName');
  const handleEl = document.getElementById('userHandle');

  if (!u) {
    if (avatarEl) avatarEl.textContent = '?';
    if (nameEl) nameEl.textContent = 'Loading…';
    if (handleEl) handleEl.textContent = '@username';
    return;
  }

  if (avatarEl) avatarEl.textContent = (u.fullName || 'User').charAt(0).toUpperCase();
  if (nameEl) nameEl.textContent = u.fullName || 'User';
  if (handleEl) handleEl.textContent = '@' + (u.username || 'username');
}

function deleteAccount() {
  if (!currentUser) return;

  const confirmed = confirm(`Delete account "${currentUser.username}"? This will remove all your data and cannot be undone.`);
  if (!confirmed) return;

  const result = Storage.deleteUserAccount(currentUser.username);
  if (!result.ok) {
    showToast(result.msg || 'Could not delete account.', 'error');
    return;
  }

  showToast('Account deleted. Redirecting...', 'info');
  setTimeout(() => {
    window.location.href = 'login.html';
  }, 900);
}

function updateCurrencyUI() {
  const meta = getCurrencyMeta(currentUser);
  document.querySelectorAll('[data-currency-prefix]').forEach(el => {
    if (el) el.textContent = meta.currencySymbol;
  });
  const budgetLabel = document.getElementById('globalBudgetLabel');
  if (budgetLabel) {
    budgetLabel.textContent = `Monthly Budget (${meta.currencyCode})`;
  }
}

// ══════════════════════════════════════════════
//  MASTER REFRESH
// ══════════════════════════════════════════════
function refreshAll() {
  renderStats();
  renderRecentExpenses();
  renderExpenseTable();
  renderIncomeTable();
  renderBudgets();
  renderMonthlySummary();
  populateYearSelect();
  renderCategoryChart();
  renderMonthlyChart();
}

// ══════════════════════════════════════════════
//  EVENT LISTENERS & INIT
// ══════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {

  // Apply theme & populate user info
  applyTheme();
  renderUserInfo();
  updateCurrencyUI();

  // Default date fields to today
  document.getElementById('expenseDate').value = today();
  document.getElementById('incomeDate').value  = today();

  // ── Navigation ──────────────────────────────
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', e => { e.preventDefault(); navigate(item.dataset.section); });
  });
  document.querySelectorAll('[data-goto]').forEach(el => {
    el.addEventListener('click', e => { e.preventDefault(); navigate(el.dataset.goto); });
  });

  // ── Sidebar (mobile) ────────────────────────
  document.getElementById('hamburger').addEventListener('click', openSidebar);
  document.getElementById('sidebarClose').addEventListener('click', closeSidebar);

  // ── Expense form ─────────────────────────────
  document.getElementById('expenseForm').addEventListener('submit', handleExpenseSubmit);
  document.getElementById('cancelEdit').addEventListener('click', cancelEdit);

  // Toggle form collapse
  const toggleBtn   = document.getElementById('toggleForm');
  const expFormBody = document.getElementById('expenseForm');
  toggleBtn.addEventListener('click', () => {
    const hidden = expFormBody.style.display === 'none';
    expFormBody.style.display = hidden ? '' : 'none';
    toggleBtn.textContent = hidden ? '▲' : '▼';
  });

  // ── Expense filters ──────────────────────────
  document.getElementById('searchInput').addEventListener('input', renderExpenseTable);
  document.getElementById('filterCategory').addEventListener('change', renderExpenseTable);
  document.getElementById('filterDateFrom').addEventListener('change', renderExpenseTable);
  document.getElementById('filterDateTo').addEventListener('change', renderExpenseTable);
  document.getElementById('clearFilters').addEventListener('click', () => {
    ['searchInput','filterCategory','filterDateFrom','filterDateTo']
      .forEach(id => { document.getElementById(id).value = ''; });
    renderExpenseTable();
  });

  // ── Table sorting ────────────────────────────
  document.querySelectorAll('.expense-table th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      if (sortState.field === th.dataset.sort) {
        sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
      } else {
        sortState.field = th.dataset.sort;
        sortState.dir   = 'asc';
      }
      renderExpenseTable();
    });
  });

  // ── Quick-add / Export buttons (topbar) ──────
  document.getElementById('quickAddBtn').addEventListener('click', () => {
    navigate('expenses');
    document.getElementById('addExpenseCard').scrollIntoView({ behavior: 'smooth' });
  });
  document.getElementById('exportExpBtn').addEventListener('click', exportExpensesCSV);

  // ── Income form ──────────────────────────────
  document.getElementById('incomeForm').addEventListener('submit', handleIncomeSubmit);
  document.getElementById('cancelIncomeEdit').addEventListener('click', cancelIncomeEdit);
  document.getElementById('exportIncBtn').addEventListener('click', exportIncomeCSV);

  // ── Budget ───────────────────────────────────
  document.getElementById('saveGlobalBudget').addEventListener('click', saveGlobalBudget);
  document.getElementById('deleteGlobalBudget').addEventListener('click', deleteGlobalBudget);

  // ── Monthly year selector ────────────────────
  document.getElementById('monthlyYear').addEventListener('change', renderMonthlyChart);

  // ── Theme toggle ─────────────────────────────
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);

  // ── Delete modal ─────────────────────────────
  document.getElementById('modalCancel').addEventListener('click', () => {
    document.getElementById('deleteModal').classList.remove('open');
    pendingDeleteFn = null;
  });
  document.getElementById('modalConfirm').addEventListener('click', () => {
    document.getElementById('deleteModal').classList.remove('open');
    if (pendingDeleteFn) { pendingDeleteFn(); pendingDeleteFn = null; }
  });
  document.getElementById('deleteModal').addEventListener('click', e => {
    if (e.target === e.currentTarget) {
      e.currentTarget.classList.remove('open');
      pendingDeleteFn = null;
    }
  });

  // ── Logout modal ─────────────────────────────
  function showLogoutModal() {
    document.getElementById('logoutModal').classList.add('open');
  }
  document.getElementById('logoutBtn').addEventListener('click', showLogoutModal);
  document.getElementById('profileLogoutBtn')?.addEventListener('click', showLogoutModal);
  document.getElementById('sidebarDeleteAccountBtn')?.addEventListener('click', deleteAccount);
  document.getElementById('logoutCancel').addEventListener('click', () => {
    document.getElementById('logoutModal').classList.remove('open');
  });
  document.getElementById('logoutConfirm').addEventListener('click', () => {
    document.getElementById('logoutModal').classList.remove('open');
    Storage.clearSession();
    showToast('Logged out. See you soon!', 'info');
    setTimeout(() => { window.location.href = 'login.html'; }, 1000);
  });
  document.getElementById('logoutModal').addEventListener('click', e => {
    if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
  });

  // ── Profile export all / delete account ─────
  document.getElementById('exportAllBtn')?.addEventListener('click', exportAllCSV);
  document.getElementById('deleteAccountBtn')?.addEventListener('click', deleteAccount);

  // ── Initial render ────────────────────────────
  refreshAll();
  navigate('dashboard');
});
