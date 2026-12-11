'use strict';

const API_URL = 'https://co.air-outer.com/desk/v2/open/cost';
const STORAGE_KEY = 'air-outer-usage-dashboard.api-key';
const THEME_KEY = 'air-outer-usage-dashboard.theme';
const HISTORY_KEY = 'air-outer-usage-dashboard.session-history';
const COUNT_KEY = 'air-outer-usage-dashboard.session-count';
const REQUEST_TIMEOUT_MS = 15000;
const REFRESH_INTERVAL_MS = 60000;
const HISTORY_LIMIT = 24;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 52;

const $ = (id) => document.getElementById(id);
const dom = {
  form: $('queryForm'),
  key: $('apiKey'),
  remember: $('rememberKey'),
  toggleKey: $('toggleKey'),
  clearKey: $('clearKey'),
  queryButton: $('queryButton'),
  refreshButton: $('refreshButton'),
  retryButton: $('retryButton'),
  autoRefresh: $('autoRefresh'),
  formError: $('formError'),
  emptyState: $('emptyState'),
  loadingState: $('loadingState'),
  errorState: $('errorState'),
  dashboardState: $('dashboardState'),
  errorMessage: $('errorMessage'),
  refreshError: $('refreshError'),
  remainingValue: $('remainingValue'),
  currencyValue: $('currencyValue'),
  totalValue: $('totalValue'),
  totalCurrency: $('totalCurrency'),
  usedValue: $('usedValue'),
  usedCurrency: $('usedCurrency'),
  remainingMetric: $('remainingMetric'),
  remainingCurrency: $('remainingCurrency'),
  usedLegend: $('usedLegend'),
  remainingLegend: $('remainingLegend'),
  usedMetric: $('usedMetric'),
  usedMetricCurrency: $('usedMetricCurrency'),
  usedPercent: $('usedPercent'),
  periodValue: $('periodValue'),
  periodMetric: $('periodMetric'),
  remainingRatio: $('remainingRatio'),
  queryCount: $('queryCount'),
  gauge: $('gauge'),
  gaugeProgress: $('gaugeProgress'),
  gaugePercent: $('gaugePercent'),
  usedSegment: $('usedSegment'),
  remainingSegment: $('remainingSegment'),
  statusBadge: $('statusBadge'),
  balanceHint: $('balanceHint'),
  updatedAt: $('updatedAt'),
  storageDetail: $('storageDetail'),
  trendChart: $('trendChart'),
  trendHint: $('trendHint'),
  trendDelta: $('trendDelta'),
  rawPre: $('rawPre'),
  themeToggle: $('themeToggle'),
  mobileThemeToggle: $('mobileThemeToggle'),
  connectionCard: $('connectionCard'),
  connectionBody: $('connectionBody'),
  connectionTitle: $('connectionTitle'),
  connectionStatus: $('connectionStatus'),
  keyStorageBadge: $('keyStorageBadge'),
  toggleConnection: $('toggleConnection'),
  navConnect: $('navConnect'),
  emptyConnectButton: $('emptyConnectButton'),
  toast: $('toast'),
};

const state = {
  controller: null,
  requestId: 0,
  activeRequestKey: null,
  inFlight: false,
  timer: null,
  toastTimer: null,
  key: '',
  historyOwner: null,
  history: [],
  queryCount: 0,
  lastUsage: null,
};

const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const axisFormatter = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
const timeFormatter = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

function formatNumber(value) { return numberFormatter.format(value); }
function formatAxis(value) { return axisFormatter.format(value); }
function formatTime(timestamp) { return timeFormatter.format(new Date(timestamp)); }

function storageGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function storageSet(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } }
function storageRemove(key) { try { localStorage.removeItem(key); return true; } catch { return false; } }
function sessionGet(key) { try { return sessionStorage.getItem(key); } catch { return null; } }
function sessionSet(key, value) { try { sessionStorage.setItem(key, value); return true; } catch { return false; } }
function sessionRemove(key) { try { sessionStorage.removeItem(key); return true; } catch { return false; } }

function showToast(message, isError = false) {
  clearTimeout(state.toastTimer);
  dom.toast.textContent = message;
  dom.toast.classList.toggle('error', isError);
  dom.toast.hidden = false;
  state.toastTimer = setTimeout(() => { dom.toast.hidden = true; }, 3600);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const label = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
  dom.themeToggle.setAttribute('aria-label', label);
  dom.mobileThemeToggle.setAttribute('aria-label', label);
}

function initTheme() {
  const saved = storageGet(THEME_KEY);
  const preferred = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  setTheme(saved === 'light' || saved === 'dark' ? saved : preferred);
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  storageSet(THEME_KEY, next);
}

function loadSessionHistory() {
  try {
    const parsed = JSON.parse(sessionGet(HISTORY_KEY) || '[]');
    state.history = Array.isArray(parsed) ? parsed.filter((item) =>
      item && Number.isFinite(item.at) && Number.isFinite(item.used) && Number.isFinite(item.total) &&
      (item.unlimited === true || Number.isFinite(item.remaining))
    ).slice(-HISTORY_LIMIT) : [];
    const count = Number(sessionGet(COUNT_KEY));
    state.queryCount = Number.isFinite(count) && count >= 0 ? count : 0;
  } catch {
    state.history = [];
    state.queryCount = 0;
  }
}

function persistSessionHistory() {
  sessionSet(HISTORY_KEY, JSON.stringify(state.history));
  sessionSet(COUNT_KEY, String(state.queryCount));
}

function clearSessionHistory() {
  state.history = [];
  state.queryCount = 0;
  state.historyOwner = null;
  sessionRemove(HISTORY_KEY);
  sessionRemove(COUNT_KEY);
  dom.queryCount.textContent = '0';
  dom.trendChart.innerHTML = '<div class="trend-placeholder">完成两次查询后显示趋势。</div>';
  dom.trendHint.textContent = '趋势仅记录当前会话中成功查询到的数值，不包含 API Key。';
  dom.trendDelta.textContent = '—';
  dom.trendDelta.className = 'trend-delta';
}

function recordSnapshot(usage, key) {
  if (state.historyOwner && state.historyOwner !== key) clearSessionHistory();
  state.historyOwner = key;
  state.queryCount += 1;
  state.history.push({
    at: Date.now(),
    used: usage.used,
    total: usage.total,
    remaining: usage.unlimited ? null : usage.remaining,
    unlimited: usage.unlimited,
    periodKey: usage.periodKey,
  });
  if (state.history.length > HISTORY_LIMIT) state.history = state.history.slice(-HISTORY_LIMIT);
  persistSessionHistory();
  dom.queryCount.textContent = formatNumber(state.queryCount);
  renderTrend();
}

function renderTrend() {
  if (state.history.length < 2) {
    dom.trendChart.innerHTML = '<div class="trend-placeholder">再查询一次即可生成本次会话趋势。</div>';
    dom.trendHint.textContent = '趋势仅记录当前会话中成功查询到的数值，不包含 API Key。';
    dom.trendDelta.textContent = '—';
    dom.trendDelta.className = 'trend-delta';
    return;
  }

  const unlimited = state.history[state.history.length - 1].unlimited === true;
  const values = state.history.map((item) => unlimited ? item.used : item.remaining);
  const first = values[0];
  const last = values[values.length - 1];
  const delta = last - first;
  const positive = unlimited ? delta <= 0 : delta >= 0;
  dom.trendDelta.textContent = `${delta > 0 ? '+' : ''}${formatNumber(delta)}`;
  dom.trendDelta.className = `trend-delta ${positive ? 'positive' : 'negative'}`;
  dom.trendHint.textContent = unlimited ? '不限额账户展示已使用额度的会话变化。' : '展示剩余额度在当前会话中的变化。';

  const width = 640;
  const height = 174;
  const pad = { left: 64, right: 14, top: 14, bottom: 28 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const spread = maxValue - minValue;
  const lower = spread === 0 ? minValue - Math.max(Math.abs(minValue) * 0.08, 1) : minValue - spread * 0.12;
  const upper = spread === 0 ? maxValue + Math.max(Math.abs(maxValue) * 0.08, 1) : maxValue + spread * 0.12;
  const x = (index) => pad.left + (index / (values.length - 1)) * plotWidth;
  const y = (value) => pad.top + (1 - (value - lower) / (upper - lower)) * plotHeight;
  const points = values.map((value, index) => `${x(index).toFixed(2)},${y(value).toFixed(2)}`);
  const area = `M ${x(0).toFixed(2)} ${(pad.top + plotHeight).toFixed(2)} L ${points.join(' L ')} L ${x(values.length - 1).toFixed(2)} ${(pad.top + plotHeight).toFixed(2)} Z`;

  let grid = '';
  const yLabels = [];
  for (let i = 0; i < 4; i += 1) {
    const ratio = i / 3;
    const value = upper - ratio * (upper - lower);
    const lineY = pad.top + ratio * plotHeight;
    grid += `<line class="grid-line" x1="${pad.left}" y1="${lineY.toFixed(2)}" x2="${width - pad.right}" y2="${lineY.toFixed(2)}"></line>`;
    yLabels.push({ text: formatAxis(value), top: (lineY / height) * 100 });
  }

  const labelIndexes = [...new Set([0, Math.floor((values.length - 1) / 2), values.length - 1])];
  const xLabels = labelIndexes.map((index, position) => ({
    text: formatTime(state.history[index].at),
    left: (x(index) / width) * 100,
    align: position === 0 ? 'start' : position === labelIndexes.length - 1 ? 'end' : 'middle',
  }));
  const dots = values.map((value, index) => `<circle class="trend-point" cx="${x(index).toFixed(2)}" cy="${y(value).toFixed(2)}" r="3"></circle>`).join('');
  dom.trendChart.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="本次会话额度趋势"><path class="trend-area" d="${area}"></path>${grid}<polyline class="trend-line" points="${points.join(' ')}"></polyline>${dots}</svg>`;

  const overlay = document.createElement('div');
  overlay.className = 'trend-axis-overlay';
  for (const label of yLabels) {
    const node = document.createElement('span');
    node.className = 'trend-axis-label trend-axis-y';
    node.textContent = label.text;
    node.style.top = `${label.top}%`;
    node.style.left = `${((pad.left - 8) / width) * 100}%`;
    overlay.appendChild(node);
  }
  for (const label of xLabels) {
    const node = document.createElement('span');
    node.className = `trend-axis-label trend-axis-x ${label.align}`;
    node.textContent = label.text;
    node.style.left = `${label.left}%`;
    node.style.top = `${((height - 20) / height) * 100}%`;
    overlay.appendChild(node);
  }
  dom.trendChart.appendChild(overlay);
}

function initKey() {
  const saved = storageGet(STORAGE_KEY);
  if (saved) {
    state.key = saved;
    state.historyOwner = saved;
    dom.key.value = saved;
    dom.remember.checked = true;
    dom.refreshButton.disabled = false;
    dom.connectionStatus.textContent = '本地 Key 已就绪，等待查询';
    dom.keyStorageBadge.textContent = '已本地保存';
    dom.storageDetail.textContent = '浏览器 localStorage';
    loadSessionHistory();
    dom.queryCount.textContent = formatNumber(state.queryCount);
    if (state.history.length >= 2) renderTrend();
  } else {
    clearSessionHistory();
  }
}

function persistKey() {
  if (dom.remember.checked) {
    const key = dom.key.value.trim();
    if (!key) return;
    state.key = key;
    if (!storageSet(STORAGE_KEY, key)) {
      showToast('浏览器阻止了本地存储；本次查询仍可继续，但关闭页面后 Key 会消失。', true);
    }
  } else {
    state.key = dom.key.value.trim();
    storageRemove(STORAGE_KEY);
  }
}

function updateStorageLabels() {
  const remembered = dom.remember.checked;
  dom.keyStorageBadge.textContent = remembered ? '已本地保存' : '仅本次会话';
  dom.storageDetail.textContent = remembered ? '浏览器 localStorage' : '仅当前页面内存';
}

function setView(name) {
  for (const view of ['emptyState', 'loadingState', 'errorState', 'dashboardState']) dom[view].hidden = view !== name;
}

function setLoading(loading) {
  state.inFlight = loading;
  dom.queryButton.disabled = loading;
  dom.refreshButton.disabled = loading || !dom.key.value.trim();
  dom.retryButton.disabled = loading;
  dom.refreshButton.classList.toggle('is-loading', loading);
  dom.queryButton.querySelector('.button-label').textContent = loading ? '查询中…' : '查询额度';
  dom.form.setAttribute('aria-busy', String(loading));
}

function showFormError(message) {
  dom.formError.textContent = message;
  dom.formError.hidden = false;
}

function clearFormError() {
  dom.formError.textContent = '';
  dom.formError.hidden = true;
}

function setConnectionCollapsed(collapsed) {
  dom.connectionCard.classList.toggle('is-collapsed', collapsed);
  dom.toggleConnection.setAttribute('aria-expanded', String(!collapsed));
}

function openConnection() {
  setConnectionCollapsed(false);
  dom.connectionCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => dom.key.focus(), 180);
}

function normalizeUsage(payload) {
  const data = payload?.data ?? payload;
  const summary = data?.usage_summary ?? data;
  if (!summary || typeof summary !== 'object') throw new Error('接口返回中缺少 usage_summary。');
  const used = Number(summary.used);
  if (!Number.isFinite(used) || used < 0) throw new Error('接口返回的 used 字段无效。');
  const unlimited = summary.unlimited === true;
  const total = Number(summary.total);
  if (!unlimited && (!Number.isFinite(total) || total < 0)) throw new Error('接口返回的 total 字段无效。');
  const currency = typeof summary.cost_currency === 'string' && summary.cost_currency.trim() ? summary.cost_currency.trim() : '额度';
  const periodKey = typeof summary.period_key === 'string' ? summary.period_key : '';
  const remaining = unlimited ? null : Math.max(total - used, 0);
  const percent = unlimited ? 0 : total > 0 ? Math.min((used / total) * 100, 100) : 0;
  return { used, total, unlimited, currency, periodKey, remaining, percent };
}

function renderUsage(usage, key) {
  const { used, total, unlimited, currency, periodKey, remaining, percent } = usage;
  state.lastUsage = usage;
  dom.remainingValue.textContent = unlimited ? '∞' : formatNumber(remaining);
  dom.currencyValue.textContent = unlimited ? '不限额' : currency;
  dom.totalValue.textContent = unlimited ? '∞' : formatNumber(total);
  dom.totalCurrency.textContent = unlimited ? '不限额' : currency;
  dom.usedValue.textContent = formatNumber(used);
  dom.usedCurrency.textContent = currency;
  dom.remainingMetric.textContent = unlimited ? '∞' : formatNumber(remaining);
  dom.remainingCurrency.textContent = unlimited ? '不限额' : currency;
  dom.usedLegend.textContent = formatNumber(used);
  dom.remainingLegend.textContent = unlimited ? '∞' : formatNumber(remaining);
  dom.usedMetric.textContent = formatNumber(used);
  dom.usedMetricCurrency.textContent = currency;
  dom.usedPercent.textContent = unlimited ? '不限额度' : `已使用 ${percent.toFixed(percent < 1 && percent > 0 ? 2 : 1)}%`;
  dom.periodValue.textContent = periodKey || '当前周期';
  dom.periodMetric.textContent = periodKey || '当前周期';
  dom.remainingRatio.textContent = unlimited ? '∞' : `${(100 - percent).toFixed(1)}%`;
  dom.gaugePercent.textContent = unlimited ? '∞' : `${Math.round(percent)}%`;
  dom.gaugeProgress.style.strokeDashoffset = String(GAUGE_CIRCUMFERENCE * (1 - (unlimited ? 1 : percent / 100)));
  dom.usedSegment.style.width = `${unlimited ? 0 : percent}%`;
  dom.remainingSegment.style.width = `${unlimited ? 100 : 100 - percent}%`;
  dom.updatedAt.textContent = new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date());
  dom.rawPre.textContent = JSON.stringify({
    total: unlimited ? null : total,
    used,
    remaining,
    cost_currency: currency,
    period_key: periodKey || null,
    unlimited,
  }, null, 2);

  dom.statusBadge.className = 'status-badge';
  if (unlimited) {
    dom.statusBadge.textContent = '不限额';
    dom.balanceHint.textContent = '当前账户不限额，可持续使用';
    dom.gaugeProgress.style.stroke = 'var(--cyan)';
  } else if (remaining <= 0) {
    dom.statusBadge.textContent = '已用尽';
    dom.statusBadge.classList.add('danger');
    dom.balanceHint.textContent = '当前周期额度已用尽';
    dom.gaugeProgress.style.stroke = 'var(--danger)';
  } else if (percent >= 90) {
    dom.statusBadge.textContent = '余额偏低';
    dom.statusBadge.classList.add('warning');
    dom.balanceHint.textContent = '已使用超过 90%，建议关注剩余额度';
    dom.gaugeProgress.style.stroke = 'var(--warning)';
  } else {
    dom.statusBadge.textContent = '正常';
    dom.balanceHint.textContent = '额度状态正常，可安心使用';
    dom.gaugeProgress.style.stroke = 'var(--primary)';
  }

  updateStorageLabels();
  dom.connectionStatus.textContent = `已连接 · 更新于 ${formatTime(Date.now())}`;
  dom.refreshError.hidden = true;
  dom.refreshError.textContent = '';
  recordSnapshot(usage, key);
  setView('dashboardState');
  setConnectionCollapsed(true);
}

function errorMessageFor(error, response) {
  if (error?.name === 'AbortError') return '请求超时（15 秒）。请检查网络后重试。';
  if (response?.status === 401) return 'API Key 无效或已过期，请检查后重新输入。';
  if (response?.status === 403) return '当前 Key 没有访问用量接口的权限。';
  if (response?.status === 429) return '请求过于频繁，请稍后再试。';
  if (response?.status >= 500) return '额度服务暂时不可用，请稍后再试。';
  if (error instanceof TypeError) return '无法连接额度接口，请检查网络或浏览器跨域设置。';
  return error instanceof Error ? error.message : '查询失败，请稍后重试。';
}

async function queryUsage() {
  if (state.inFlight) return;
  clearFormError();
  const key = dom.key.value.trim();
  if (!key) {
    showFormError('请先输入 API Key。');
    dom.key.focus();
    return;
  }

  persistKey();
  const requestId = ++state.requestId;
  setLoading(true);
  if (!state.lastUsage) setView('loadingState');
  const controller = new AbortController();
  state.controller = controller;
  state.activeRequestKey = key;
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(API_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      throw { error, response };
    }
    const payload = await response.json();
    renderUsage(normalizeUsage(payload), key);
  } catch (caught) {
    if (requestId !== state.requestId) return;
    const error = caught?.error ?? caught;
    const response = caught?.response;
    if (error?.name === 'AbortError' && !timedOut) return;
    const message = timedOut ? '请求超时（15 秒）。请检查网络后重试。' : errorMessageFor(error, response);
    if (state.lastUsage) {
      dom.refreshError.textContent = `${message} 当前仍显示上次成功查询的数据。`;
      dom.refreshError.hidden = false;
      dom.connectionStatus.textContent = '刷新失败 · 显示上次数据';
    } else {
      dom.errorMessage.textContent = message;
      setView('errorState');
    }
  } finally {
    clearTimeout(timeout);
    if (requestId === state.requestId) {
      state.controller = null;
      state.activeRequestKey = null;
      setLoading(false);
    }
  }
}

function clearKey() {
  state.requestId += 1;
  state.controller?.abort();
  state.controller = null;
  state.activeRequestKey = null;
  state.key = '';
  state.lastUsage = null;
  dom.key.value = '';
  dom.remember.checked = false;
  storageRemove(STORAGE_KEY);
  clearSessionHistory();
  clearFormError();
  setLoading(false);
  setView('emptyState');
  setConnectionCollapsed(false);
  dom.connectionStatus.textContent = '尚未连接';
  updateStorageLabels();
  dom.refreshError.hidden = true;
  dom.refreshError.textContent = '';
  dom.rawPre.textContent = '尚未查询。';
  dom.key.focus();
  showToast('本地保存的 API Key 已清除。');
}

function configureAutoRefresh() {
  clearInterval(state.timer);
  state.timer = null;
  if (!dom.autoRefresh.checked) return;
  state.timer = setInterval(() => {
    if (document.visibilityState === 'visible' && dom.key.value.trim() && !state.inFlight) queryUsage();
  }, REFRESH_INTERVAL_MS);
}

dom.form.addEventListener('submit', (event) => { event.preventDefault(); queryUsage(); });
dom.refreshButton.addEventListener('click', queryUsage);
dom.retryButton.addEventListener('click', queryUsage);
dom.clearKey.addEventListener('click', clearKey);
dom.autoRefresh.addEventListener('change', configureAutoRefresh);
dom.toggleConnection.addEventListener('click', () => setConnectionCollapsed(!dom.connectionCard.classList.contains('is-collapsed')));
dom.navConnect.addEventListener('click', openConnection);
dom.emptyConnectButton.addEventListener('click', openConnection);
dom.key.addEventListener('input', () => {
  clearFormError();
  dom.refreshButton.disabled = state.inFlight || !dom.key.value.trim();
  const nextKey = dom.key.value.trim();
  if (!dom.remember.checked) state.key = nextKey;
  if (state.inFlight && nextKey !== state.activeRequestKey) {
    state.requestId += 1;
    state.controller?.abort();
    state.controller = null;
    state.activeRequestKey = null;
    setLoading(false);
    setView(state.lastUsage ? 'dashboardState' : 'emptyState');
    dom.refreshError.hidden = true;
  }
  if (state.historyOwner && nextKey !== state.historyOwner) {
    state.lastUsage = null;
    clearSessionHistory();
    setView('emptyState');
    dom.refreshError.hidden = true;
  }
});
dom.remember.addEventListener('change', () => {
  if (!dom.remember.checked) storageRemove(STORAGE_KEY);
  updateStorageLabels();
});
dom.toggleKey.addEventListener('click', () => {
  const visible = dom.key.type === 'password';
  dom.key.type = visible ? 'text' : 'password';
  dom.toggleKey.textContent = visible ? '隐藏' : '显示';
  dom.toggleKey.setAttribute('aria-label', visible ? '隐藏 API Key' : '显示 API Key');
  dom.toggleKey.setAttribute('aria-pressed', String(visible));
});
dom.themeToggle.addEventListener('click', toggleTheme);
dom.mobileThemeToggle.addEventListener('click', toggleTheme);
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    queryUsage();
  }
});
window.addEventListener('pagehide', () => {
  clearInterval(state.timer);
  state.controller?.abort();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && dom.autoRefresh.checked && dom.key.value.trim() && !state.inFlight) queryUsage();
});

initTheme();
initKey();
setView('emptyState');
