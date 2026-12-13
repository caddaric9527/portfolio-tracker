/* 投资组合月度收益统计 */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const SYM = { CNY: '¥', USD: '$', HKD: 'HK$' };
const state = { overview: null, trendMode: 'returnPct', expanded: new Set(), settings: null };

/* ---------------- 基础工具 ---------------- */
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (res.status === 401) {
    location.replace('/login');
    throw new Error('登录已过期，请重新登录');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), 2600);
}

/* 普通确认（非破坏性操作用，不需要输入关键词） */
function confirmSimple({ title, text, okText = '确定' }) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'modal open';
    box.innerHTML = `
      <div class="modal-box" style="max-width:400px">
        <div class="modal-head"><h3>${esc(title)}</h3></div>
        <p style="margin:0 0 16px;color:var(--muted);line-height:1.65">${esc(text)}</p>
        <div class="modal-foot">
          <button class="btn" data-no>取消</button>
          <button class="btn primary" data-yes>${esc(okText)}</button>
        </div>
      </div>`;
    document.body.appendChild(box);
    const close = (v) => {
      document.removeEventListener('keydown', onKey);
      box.remove();
      resolve(v);
    };
    function onKey(e) { if (e.key === 'Escape') close(false); }
    document.addEventListener('keydown', onKey);
    box.querySelector('[data-yes]').onclick = () => close(true);
    box.querySelector('[data-no]').onclick = () => close(false);
    box.onclick = (e) => { if (e.target === box) close(false); };
  });
}

/* 敏感操作二次确认：必须手动输入关键词（默认「确认」）才能执行 */
function confirmTyping({ title, text, keyword = '确认', okText = '确定执行', danger = true }) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'modal open';
    box.innerHTML = `
      <div class="modal-box" style="max-width:420px">
        <div class="modal-head"><h3>${esc(title)}</h3></div>
        <p style="margin:0 0 14px;color:var(--muted);line-height:1.65">${esc(text)}</p>
        <label class="confirm-typing">请输入 <b>${esc(keyword)}</b> 以继续
          <input type="text" autocomplete="off" spellcheck="false" placeholder="${esc(keyword)}" id="confirmInput">
        </label>
        <p class="confirm-hint" id="confirmHint" hidden>输入不匹配，请检查后重试</p>
        <div class="modal-foot">
          <button class="btn" data-no>取消</button>
          <button class="btn ${danger ? 'danger-fill' : 'primary'}" data-yes disabled>${esc(okText)}</button>
        </div>
      </div>`;
    document.body.appendChild(box);
    const input = box.querySelector('#confirmInput');
    const yes = box.querySelector('[data-yes]');
    const hint = box.querySelector('#confirmHint');
    const close = (v) => { box.remove(); resolve(v); };
    input.addEventListener('input', () => {
      const v = input.value.trim();
      yes.disabled = v !== keyword;
      hint.hidden = !v || v === keyword;
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !yes.disabled) close(true);
      if (e.key === 'Escape') close(false);
    });
    yes.onclick = () => { if (!yes.disabled) close(true); };
    box.querySelector('[data-no]').onclick = () => close(false);
    box.onclick = (e) => { if (e.target === box) close(false); };
    setTimeout(() => input.focus(), 60);
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
/* 负号统一用 U+2212，数字与货币符号对齐（ticks 版式） */
const MINUS = '\u2212';
const num = (v, d = 2) => Math.abs(Number(v)).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (v, cur = 'CNY', d = 2) => (isNum(v) ? (Number(v) < 0 ? MINUS : '') + SYM[cur] + num(v, d) : '—');
const pct = (v) => (isNum(v) ? (Number(v) < 0 ? MINUS : '+') + Math.abs(Number(v)).toFixed(2) + '%' : '—');
const cls = (v) => (!isNum(v) || Math.abs(Number(v)) < 1e-9 ? 'flat' : Number(v) > 0 ? 'up' : 'down');
const signed = (v, cur = 'CNY', d = 2) => (isNum(v) ? (Number(v) < 0 ? MINUS : '+') + SYM[cur] + num(v, d) : '—');
/* 图上轴标签：万为单位，负号统一 */
const axisMoney = (v) => {
  const a = Math.abs(Number(v));
  const body = a >= 10000 ? (a / 10000).toFixed(1) + '万' : Math.round(a).toLocaleString('zh-CN');
  return (Number(v) < 0 ? MINUS : '') + '¥' + body;
};

/* ---------------- 汇率来源提示 ---------------- */
function renderFxNote() {
  const o = state.overview;
  const el = $('#fxNote');
  if (!el) return;
  const f = o?.fx;
  // 只有跨币种折算时才和汇率相关，单一币种不打扰
  const needFx = o && o.summaryCurrency === 'CNY' && (o.portfolios || []).some((p) => p.currency && p.currency !== 'CNY');
  if (!f || !f.source || !needFx) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  const usd = f.toCny?.USD;
  const rate = isNum(usd) ? `1 USD ≈ ${Number(usd).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} CNY` : '';
  const at = f.fetchedAt ? new Date(f.fetchedAt).toLocaleString('zh-CN', { hour12: false }) : '';
  const map = {
    live: { cls: 'ok', icon: '●', text: `实时汇率 ${rate}` },
    manual: { cls: 'neutral', icon: '●', text: `手动汇率 ${rate}（设置里固定）` },
    fallback: { cls: 'warn', icon: '⚠', text: `汇率接口不可用，已按手动汇率 ${rate} 折算` },
  };
  const m = map[f.source] || map.manual;
  let tip = '';
  if (f.source === 'live') tip = at ? `，更新于 ${esc(at)}` : '';
  else if (f.source === 'fallback') tip = f.error ? `（${esc(f.error)}）` : '（接口无响应）';
  el.hidden = false;
  el.className = `fx-note ${m.cls}`;
  el.innerHTML = `<span class="dot">${m.icon}</span><span>${m.text}${tip}</span>`;
}

/* ---------------- 迷你折线（KPI 主卡） ---------------- */
function heroSpark() {
  const vals = (state.overview.trend || []).map((t) => t.returnPct).filter(isNum).slice(-8);
  if (vals.length < 2) return '';
  const W = 120, H = 34, P = 4;
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const X = (i) => P + (i / (vals.length - 1)) * (W - P * 2);
  const Y = (v) => H - P - ((v - min) / span) * (H - P * 2);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const stroke = vals[vals.length - 1] >= vals[0] ? 'var(--gain)' : 'var(--loss)';
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${X(vals.length - 1).toFixed(1)}" cy="${Y(vals[vals.length - 1]).toFixed(1)}" r="2.8" fill="${stroke}"/>
  </svg>`;
}

/* ---------------- 状态横幅：把「待录入」收敛到一处 ---------------- */
function renderBanner() {
  const o = state.overview;
  const el = $('#banner');
  const txt = $('#bannerText');
  if (!o || !el) return;
  const s = o.summary;
  const month = s.currentMonth;
  const all = o.portfolios || [];
  const pending = all.filter((p) => !p.history.some((r) => r.month === month));

  if (!all.length) {
    txt.innerHTML = '<b>还没有组合</b><span class="sep">·</span>先创建第一个组合，再按月录入快照。';
    el.hidden = false;
    return;
  }
  if (!pending.length) {
    el.hidden = true;
    return;
  }
  txt.innerHTML = `<b>${esc(month)} 尚未录入</b><span class="sep">·</span>${pending.length} 个组合在等本月快照，录完后走势会自动续上。`;
  el.hidden = false;
}

/* ---------------- 汇总 KPI：一主三次 ---------------- */
function renderSummary() {
  const o = state.overview;
  const s = o.summary;
  const cur = s.currency;
  const months = new Set((o.portfolios || []).flatMap((p) => p.history.map((r) => r.month))).size;
  const lastTrend = (o.trend || []).slice(-2);
  const prev = lastTrend.length > 1 ? lastTrend[0].returnPct : null;

  $('#kpiCards').innerHTML = `
    <div class="kpi-card hero">
      <div class="kpi-label">总收益率</div>
      <div class="kpi-value ${cls(s.returnPct)}">${pct(s.returnPct)}</div>
      <div class="hero-foot">
        <span class="kpi-sub">累计收益 <b class="${cls(s.gain)}">${signed(s.gain, cur)}</b>${
          isNum(prev) ? ` <span class="muted">· 上期 ${pct(prev)}</span>` : ''
        }</span>
        ${heroSpark()}
      </div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">当前市值</div>
      <div class="kpi-value">${money(s.value, cur)}</div>
      <div class="kpi-sub">较投入 <span class="${cls(s.returnPct)}">${pct(s.returnPct)}</span></div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">累计投入</div>
      <div class="kpi-value">${money(s.invested, cur)}</div>
      <div class="kpi-sub">${s.portfolioCount} 个组合 · 已录 ${s.recordedPortfolios} 个 · ${months} 期</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">本月盈亏</div>
      <div class="kpi-value ${cls(s.monthPnl)}">${signed(s.monthPnl, cur)}</div>
      <div class="kpi-sub">本月投入 <b>${money(s.monthInvested, cur)}</b></div>
    </div>`;

  const meta = $('#topMeta');
  if (meta) meta.textContent = `数据截至 ${s.currentMonth}`;
  const hint = $('#pfHint');
  if (hint) hint.textContent = `组合按各自币种显示；汇总折${cur === 'CNY' ? '人民币' : cur}计价`;

  renderBanner();
  renderFxNote();
}

/* ---------------- 组合卡片 ---------------- */
function sparkline(history) {
  const pts = history.map((r) => r.returnPct).filter(isNum);
  const W = 124, H = 30, P = 3;
  if (pts.length < 2) return '<span class="muted" style="font-size:11px">数据不足</span>';
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  const X = (i) => P + (i / (pts.length - 1)) * (W - P * 2);
  const Y = (v) => H - P - ((v - min) / span) * (H - P * 2);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const stroke = pts[pts.length - 1] >= 0 ? 'var(--gain)' : 'var(--loss)';
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${X(pts.length - 1).toFixed(1)}" cy="${Y(pts[pts.length - 1]).toFixed(1)}" r="2.6" fill="${stroke}"/>
  </svg>`;
}

function historyTable(pf) {
  const cur = pf.currency;
  const rows = [...pf.history].reverse().map((r) => `
    <tr>
      <td>${esc(r.month)}</td>
      <td class="num">${money(r.invested, cur)}</td>
      <td class="num">${money(r.value, cur)}</td>
      <td class="num ${cls(r.gain)}">${signed(r.gain, cur)}</td>
      <td class="num ${cls(r.returnPct)}">${pct(r.returnPct)}</td>
      <td class="num">${isNum(r.monthInvested) ? money(r.monthInvested, cur) : '—'}</td>
      <td class="num ${cls(r.monthPnl)}">${isNum(r.monthPnl) ? signed(r.monthPnl, cur) : '—'}</td>
      <td><span class="note">${esc(r.note || '')}</span></td>
      <td class="num">
        <div class="row-act">
          <button class="btn sm ghost" data-edit-rec="${r.id}" data-pf="${pf.id}">编辑</button>
          <button class="btn sm ghost danger-text" data-del-rec="${r.id}">删除</button>
        </div>
      </td>
    </tr>`).join('');
  return `
    <div class="pf-history">
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>月份</th><th class="num">投入本金</th><th class="num">当前市值</th>
            <th class="num">收益金额</th><th class="num">收益率</th>
            <th class="num">本月投入</th><th class="num">本月盈亏</th><th>备注</th><th class="num">操作</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="9" class="empty-note">还没有录入数据</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
}

function renderPortfolios() {
  const items = state.overview.portfolios;
  $('#pfCount').textContent = items.length ? `${items.length} 个组合` : '';
  if (!items.length) {
    $('#pfList').innerHTML = '<p class="empty-note">还没有组合，点右上角「＋ 新增组合」创建第一个。</p>';
    return;
  }
  const curMonth = state.overview.summary.currentMonth;
  $('#pfList').innerHTML = items.map((pf) => {
    const cur = pf.currency;
    const l = pf.latest;
    const recordedThisMonth = pf.history.some((r) => r.month === curMonth);
    const metrics = l
      ? `
      <div class="m"><span class="m-label">投入本金（${esc(l.month)}）</span><span class="m-value">${money(l.invested, cur)}</span></div>
      <div class="m"><span class="m-label">当前市值</span><span class="m-value">${money(l.value, cur)}</span></div>
      <div class="m"><span class="m-label">累计收益</span><span class="m-value ${cls(l.gain)}">${signed(l.gain, cur)}</span><span class="m-sub">收益率 <b class="${cls(l.returnPct)}">${pct(l.returnPct)}</b></span></div>
      <div class="m"><span class="m-label">本月盈亏</span><span class="m-value ${cls(l.monthPnl)}">${isNum(l.monthPnl) ? signed(l.monthPnl, cur) : '—'}</span><span class="m-sub">本月投入 <b>${isNum(l.monthInvested) ? money(l.monthInvested, cur) : '—'}</b></span></div>`
      : `<div class="m" style="grid-column:1/-1"><span class="m-label">尚无数据</span><span class="m-value muted">—</span><span class="m-sub">点下方「录入 / 更新本月」开始记录</span></div>`;
    const plan = pf.dca_plan || pf.dcaPlan || '';
    return `
    <div class="pf pf-card" data-pf="${pf.id}">
      <div class="pf-head">
        <div class="pf-title">
          <span class="pf-name">${esc(pf.name)}</span>
          <span class="pill" title="计价币种 ${esc(cur)}">${esc(cur)}</span>
          <span class="pf-alloc">${esc(pf.allocation || '')}</span>
        </div>
        ${recordedThisMonth
          ? '<div class="pf-status done"><span class="dot"></span>本月已录</div>'
          : `<div class="pf-status"><span class="dot"></span>${esc(curMonth)} 待录入</div>`}
      </div>
      ${plan ? `<div class="pf-plan"><span>定投方案</span><span>${esc(plan)}</span></div>` : ''}
      <div class="pf-body">
        <div class="pf-metrics">${metrics}</div>
        <div class="pf-spark"><span class="m-label">收益率走势</span>${sparkline(pf.history)}</div>
      </div>
      <div class="pf-foot">
        <button class="btn sm primary" data-rec="${pf.id}">录入 / 更新本月</button>
        <button class="btn sm" data-toggle-his="${pf.id}">${state.expanded.has(pf.id) ? '收起历史' : `历史（${pf.recordCount} 个月）`}</button>
        <button class="btn sm ghost" data-edit-pf="${pf.id}">编辑</button>
        <button class="btn sm ghost danger-text" data-del-pf="${pf.id}">删除</button>
      </div>
      ${state.expanded.has(pf.id) ? historyTable(pf) : ''}
    </div>`;
  }).join('');
}

/* ---------------- 走势图 ---------------- */
function niceTicks(min, max, count) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step * 0.5; v += step) out.push(+v.toFixed(6));
  return out;
}

function renderTrend() {
  const trend = state.overview.trend || [];
  const mode = state.trendMode;
  const cur = state.overview.summaryCurrency;
  const box = $('#trendChart');
  const legend = $('#legend');
  const meta = $('#trendMeta');
  const empty = $('#trendEmpty');

  if (!trend.length) {
    box.innerHTML = '';
    legend.innerHTML = '';
    if (meta) meta.textContent = '';
    empty.hidden = false;
    return;
  }
  if (meta) meta.textContent = trend.length > 1 ? `${trend[0].month} — ${trend[trend.length - 1].month}` : trend[0].month;

  if (trend.length < 2) {
    const t = trend[0];
    empty.hidden = true;
    legend.innerHTML = '';
    box.innerHTML = `<p class="empty-note">已录 ${esc(t.month)}：投入 ${money(t.invested, cur)} · 市值 ${money(t.value, cur)} ·
      收益 <span class="${cls(t.gain)}">${signed(t.gain, cur)}（${pct(t.returnPct)}）</span>　再录一个月即可看到走势</p>`;
    return;
  }
  empty.hidden = true;

  const W = 900, H = 240, CB = { l: 62, r: 18, t: 14, b: 28 };
  const iw = W - CB.l - CB.r, ih = H - CB.t - CB.b;

  let series, ticks, yMin, yMax;
  if (mode === 'invested') {
    const vals = [...trend.map((d) => d.invested), ...trend.map((d) => d.value)].filter(isNum);
    ticks = niceTicks(Math.min(...vals), Math.max(...vals), 4);
    series = [
      { k: '当前市值', cls: 'chart-1', key: 'value', fill: false },
      { k: '累计投入', cls: 'chart-2', key: 'invested', dash: true },
    ];
  } else {
    const key = mode === 'gain' ? 'gain' : 'returnPct';
    const vals = trend.map((d) => d[key]).filter(isNum);
    ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
    series = [{ k: mode === 'gain' ? '累计收益' : '收益率', cls: 'chart-1', key, fill: true }];
  }
  yMin = ticks[0];
  yMax = ticks[ticks.length - 1];

  const X = (i) => CB.l + (trend.length === 1 ? iw / 2 : (i / (trend.length - 1)) * iw);
  const Y = (v) => CB.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;
  const axis = (v) => (mode === 'returnPct' ? `${v < 0 ? MINUS : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%` : axisMoney(v));

  let s = '';
  ticks.forEach((t) => {
    const y = Y(t);
    const zero = Math.abs(t) < 1e-9;
    s += `<line x1="${CB.l}" x2="${W - CB.r}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"
      stroke="${zero ? 'var(--chart-zero)' : 'var(--chart-grid)'}" stroke-width="1" ${zero ? 'stroke-dasharray="5 4"' : ''}/>`;
    s += `<text x="${CB.l - 10}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="11"
      fill="${zero ? 'var(--text-2)' : 'var(--chart-axis)'}" font-weight="${zero ? 600 : 400}">${axis(t)}</text>`;
  });

  // x 轴：首尾贴边，中间按步长抽稀
  const step = Math.max(1, Math.ceil(trend.length / 10));
  trend.forEach((d, i) => {
    const last = i === trend.length - 1;
    if (!(i % step === 0 || last)) return;
    const anchor = i === 0 ? 'start' : last ? 'end' : 'middle';
    const x = i === 0 ? CB.l : last ? W - CB.r : X(i);
    s += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" font-size="11" fill="var(--chart-axis)">${d.month}</text>`;
  });

  series.forEach((se) => {
    const pts = trend.map((d, i) => (isNum(d[se.key]) ? [i, Number(d[se.key])] : null)).filter(Boolean);
    if (!pts.length) return;
    const d = pts.map(([i, v], j) => `${j ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    s += `<path d="${d}" fill="none" stroke="var(--${se.cls})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${se.dash ? 'stroke-dasharray="6 5"' : ''}/>`;
    if (se.fill) {
      const baseY = Y(Math.max(yMin, 0)).toFixed(1);
      s += `<path d="${d} L${X(pts[pts.length - 1][0]).toFixed(1)},${baseY} L${X(pts[0][0]).toFixed(1)},${baseY} Z" fill="var(--chart-1)" opacity=".07"/>`;
    }
    pts.forEach(([i, v]) => {
      s += `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3.4" fill="#fff" stroke="var(--${se.cls})" stroke-width="2"/>`;
    });
  });

  trend.forEach((d, i) => {
    s += `<rect class="hit" data-i="${i}" x="${(X(i) - iw / (trend.length * 2)).toFixed(1)}" y="${CB.t}"
      width="${(iw / trend.length).toFixed(1)}" height="${ih}" fill="transparent" style="cursor:crosshair"/>`;
  });

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="收益走势图">${s}</svg>`;

  legend.innerHTML =
    series
      .map((se) => `<span><i class="${se.dash ? 'dash' : ''}" style="${se.dash ? '' : `background:var(--${se.cls})`}"></i>${se.k}</span>`)
      .join('') +
    `<span style="margin-left:auto" class="muted">单位：${mode === 'returnPct' ? '%' : cur}</span>`;

  // 悬浮提示
  const tip = $('#tip');
  const wrap = box.parentElement;
  box.querySelectorAll('.hit').forEach((r) => {
    r.addEventListener('mousemove', (e) => {
      const d = trend[+r.dataset.i];
      tip.innerHTML = `<div class="t">${esc(d.month)}</div>
        <div class="r"><span>收益率</span><b class="${cls(d.returnPct)}">${pct(d.returnPct)}</b></div>
        <div class="r"><span>累计收益</span><b class="${cls(d.gain)}">${signed(d.gain, cur)}</b></div>
        <div class="r"><span>市值 / 投入</span><b>${money(d.value, cur)} / ${money(d.invested, cur)}</b></div>`;
      const bx = wrap.getBoundingClientRect();
      tip.style.left = Math.min(Math.max(e.clientX - bx.left, 90), bx.width - 90) + 'px';
      tip.style.top = e.clientY - bx.top + 'px';
      tip.classList.add('on');
    });
    r.addEventListener('mouseleave', () => tip.classList.remove('on'));
  });
}

/* ---------------- 月度明细表（按月分组 + 小计） ---------------- */
function renderDetail() {
  const o = state.overview;
  const cur = o.summaryCurrency;
  const trendByMonth = Object.fromEntries((o.trend || []).map((t) => [t.month, t]));
  const byMonth = new Map();
  for (const pf of o.portfolios) {
    for (const r of pf.history) {
      if (!byMonth.has(r.month)) byMonth.set(r.month, []);
      byMonth.get(r.month).push({ pf, r });
    }
  }
  const months = [...byMonth.keys()].sort((a, b) => b.localeCompare(a));
  const total = months.reduce((n, m) => n + byMonth.get(m).length, 0);
  $('#detailHint').textContent = total ? `${total} 条记录 · ${months.length} 个月份` : '';

  const tbody = $('#detailTable tbody');
  if (!total) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-note">暂无记录，点右上角「＋ 录入本月」开始</td></tr>';
    return;
  }

  tbody.innerHTML = months
    .map((m) => {
      const list = byMonth.get(m).sort((a, b) => a.pf.id - b.pf.id);
      const t = trendByMonth[m];
      const sum = t
        ? `<span class="sum">${list.length} 个组合 · 折${cur === 'CNY' ? '人民币' : esc(cur)} 投入 <b>${money(t.invested, cur)}</b>　市值 <b>${money(t.value, cur)}</b>　收益 <b class="${cls(t.gain)}">${signed(t.gain, cur)}</b></span>`
        : `<span class="sum">${list.length} 个组合</span>`;
      const rows = list
        .map(({ pf, r }) => `
        <tr>
          <td><div class="pf-cell">${esc(pf.name)}<span class="mini-pill">${esc(pf.currency)}</span></div></td>
          <td class="num">${money(r.invested, pf.currency)}</td>
          <td class="num">${money(r.value, pf.currency)}</td>
          <td class="num ${cls(r.gain)}">${signed(r.gain, pf.currency)}</td>
          <td class="num ${cls(r.returnPct)}">${pct(r.returnPct)}</td>
          <td class="num">${isNum(r.monthInvested) ? money(r.monthInvested, pf.currency) : '—'}</td>
          <td class="num ${cls(r.monthPnl)}">${isNum(r.monthPnl) ? signed(r.monthPnl, pf.currency) : '—'}</td>
          <td><span class="note" title="${esc(r.note || '')}">${esc(r.note || '')}</span></td>
          <td class="num"><div class="row-act">
            <button class="btn sm ghost" data-edit-rec="${r.id}" data-pf="${pf.id}" aria-label="编辑 ${esc(pf.name)} ${esc(r.month)} 的记录">编辑</button>
            <button class="btn sm ghost danger-text" data-del-rec="${r.id}" aria-label="删除 ${esc(pf.name)} ${esc(r.month)} 的记录">删除</button>
          </div></td>
        </tr>`)
        .join('');
      return `<tr class="grp"><td colspan="9"><div class="g"><span>${esc(m)}</span>${sum}</div></td></tr>${rows}`;
    })
    .join('');
}

function renderAll() {
  renderSummary();
  renderPortfolios();
  renderTrend();
  renderDetail();
}

/* ---------------- 弹窗 ---------------- */
const openModal = (sel) => $(sel).classList.add('open');
const closeModal = (sel) => $(sel).classList.remove('open');

/* ---------------- 分享图（1080 宽 PNG，纯 Canvas 绘制） ---------------- */
const SHARE_FONT = '"PingFang SC","Microsoft YaHei","Hiragino Sans GB","Noto Sans SC",sans-serif';
const SHARE_W = 1080;
const SHARE_PX = 72;

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipsis(ctx, text, maxW) {
  const s = String(text ?? '');
  if (ctx.measureText(s).width <= maxW) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function buildShareCanvas() {
  const o = state.overview;
  const s = o.summary;
  const cur = s.currency;
  const withData = o.portfolios.filter((p) => p.latest);
  const shown = withData.slice(0, 6);
  const CW = SHARE_W - SHARE_PX * 2;
  const LIST_TOP = 772, ROW_H = 112;
  const moreH = withData.length > shown.length ? 56 : 0;
  const H = Math.max(1280, LIST_TOP + shown.length * ROW_H + moreH + 200);

  const cvs = document.createElement('canvas');
  cvs.width = SHARE_W;
  cvs.height = H;
  const ctx = cvs.getContext('2d');
  const F = (weight, size) => `${weight} ${size}px ${SHARE_FONT}`;
  const csv = (n, fb) => (getComputedStyle(document.documentElement).getPropertyValue(n) || '').trim() || fb;
  const C = {
    text: csv('--text', '#111827'),
    muted: csv('--text-2', '#5a6474'),
    sub: csv('--text-3', '#7d8695'),
    line: csv('--border', '#e3e7ee'),
    up: csv('--gain', '#c81e1e'),
    down: csv('--loss', '#067647'),
    flat: csv('--flat', '#5a6474'),
  };
  const tone = (v) => (!isNum(v) || Math.abs(Number(v)) < 1e-9 ? C.flat : Number(v) > 0 ? C.up : C.down);

  /* 背景 */
  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(0, 0, SHARE_W, H);
  const bg = ctx.createLinearGradient(0, 0, SHARE_W * 0.7, 470);
  bg.addColorStop(0, '#e8f0ff');
  bg.addColorStop(1, '#f4f6f9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SHARE_W, 470);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  /* 品牌行 */
  ctx.fillStyle = '#2e6be6';
  ctx.beginPath();
  ctx.arc(SHARE_PX + 8, 62, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = F(600, 26);
  ctx.fillStyle = C.text;
  ctx.fillText('投资组合收益统计', SHARE_PX + 28, 71);
  ctx.textAlign = 'right';
  ctx.font = F(400, 26);
  ctx.fillStyle = C.muted;
  ctx.fillText(`截至 ${s.currentMonth}`, SHARE_W - SHARE_PX, 71);
  ctx.textAlign = 'left';

  /* 标题 */
  ctx.font = F(700, 44);
  ctx.fillStyle = C.text;
  ctx.fillText('月度收益报告', SHARE_PX, 152);

  /* 主卡 */
  const cardY = 192, cardH = 316;
  ctx.save();
  ctx.shadowColor = 'rgba(16,24,40,.10)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#fff';
  roundRectPath(ctx, SHARE_PX, cardY, CW, cardH, 30);
  ctx.fill();
  ctx.restore();

  ctx.font = F(500, 26);
  ctx.fillStyle = C.muted;
  ctx.fillText('总收益率', SHARE_PX + 48, cardY + 64);

  ctx.font = F(700, 104);
  ctx.fillStyle = tone(s.returnPct);
  ctx.fillText(pct(s.returnPct), SHARE_PX + 44, cardY + 174);

  ctx.font = F(500, 30);
  ctx.fillStyle = C.muted;
  ctx.fillText(`累计收益 ${signed(s.gain, cur)}`, SHARE_PX + 48, cardY + 234);

  ctx.font = F(400, 23);
  ctx.fillStyle = C.sub;
  ctx.fillText(`${s.portfolioCount} 个组合 · 已录 ${s.recordedPortfolios} 个`, SHARE_PX + 48, cardY + 274);

  /* 主卡右侧：近 8 期收益率走势 */
  const hist = (o.trend || []).map((t) => t.returnPct).filter(isNum).slice(-8);
  if (hist.length >= 2) {
    const bw = 300, bh = 132;
    const bx = SHARE_PX + CW - bw - 48, by = cardY + 92;
    const min = Math.min(...hist, 0);
    const max = Math.max(...hist, 0);
    const span = max - min || 1;
    const X = (i) => bx + (i / (hist.length - 1)) * bw;
    const Y = (v) => by + bh - ((v - min) / span) * bh;
    const lineCol = tone(hist[hist.length - 1]);

    ctx.save();
    ctx.strokeStyle = '#eef1f5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by + bh);
    ctx.lineTo(bx + bw, by + bh);
    ctx.stroke();

    const grad = ctx.createLinearGradient(0, by, 0, by + bh);
    grad.addColorStop(0, lineCol + '3d');
    grad.addColorStop(1, lineCol + '05');
    ctx.beginPath();
    hist.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
    ctx.lineTo(X(hist.length - 1), by + bh);
    ctx.lineTo(bx, by + bh);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    hist.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(X(hist.length - 1), Y(hist[hist.length - 1]), 6, 0, Math.PI * 2);
    ctx.fillStyle = lineCol;
    ctx.fill();
    ctx.restore();

    ctx.font = F(400, 21);
    ctx.fillStyle = C.sub;
    ctx.textAlign = 'right';
    ctx.fillText(`近 ${hist.length} 期走势`, bx + bw, by - 18);
    ctx.textAlign = 'left';
  }

  /* 三项指标条 */
  const statY = cardY + cardH + 28, statH = 128;
  ctx.save();
  ctx.shadowColor = 'rgba(16,24,40,.06)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#fff';
  roundRectPath(ctx, SHARE_PX, statY, CW, statH, 26);
  ctx.fill();
  ctx.restore();

  const cols = [
    { label: '累计投入', value: money(s.invested, cur), color: C.text },
    { label: '当前市值', value: money(s.value, cur), color: C.text },
    { label: '累计收益', value: signed(s.gain, cur), color: tone(s.gain) },
  ];
  const colW = CW / 3;
  cols.forEach((c, i) => {
    const cx = SHARE_PX + colW * i + colW / 2;
    if (i) {
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(SHARE_PX + colW * i, statY + 30);
      ctx.lineTo(SHARE_PX + colW * i, statY + statH - 30);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.font = F(400, 23);
    ctx.fillStyle = C.sub;
    ctx.fillText(c.label, cx, statY + 46);
    ctx.font = F(600, 36);
    ctx.fillStyle = c.color;
    ctx.fillText(c.value, cx, statY + 96);
  });
  ctx.textAlign = 'left';

  /* 组合明细标题 */
  ctx.font = F(600, 30);
  ctx.fillStyle = C.text;
  ctx.fillText('组合明细', SHARE_PX, 720);
  ctx.textAlign = 'right';
  ctx.font = F(400, 23);
  ctx.fillStyle = C.sub;
  ctx.fillText(`${cur} 计价`, SHARE_W - SHARE_PX, 720);
  ctx.textAlign = 'left';

  /* 组合行 */
  shown.forEach((pf, i) => {
    const y = LIST_TOP + i * ROW_H;
    const rh = 96;
    const l = pf.latest;
    const lineCol = tone(l.returnPct);

    ctx.save();
    ctx.shadowColor = 'rgba(16,24,40,.05)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#fff';
    roundRectPath(ctx, SHARE_PX, y, CW, rh, 22);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = lineCol;
    roundRectPath(ctx, SHARE_PX, y + 22, 6, rh - 44, 3);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.font = F(600, 30);
    ctx.fillStyle = C.text;
    ctx.fillText(ellipsis(ctx, pf.name, 440), SHARE_PX + 34, y + 42);

    ctx.font = F(400, 22);
    ctx.fillStyle = C.sub;
    ctx.fillText(ellipsis(ctx, pf.allocation || '未填写配置', 600), SHARE_PX + 34, y + 74);

    ctx.textAlign = 'right';
    ctx.font = F(700, 34);
    ctx.fillStyle = lineCol;
    ctx.fillText(pct(l.returnPct), SHARE_PX + CW - 34, y + 44);
    ctx.font = F(400, 23);
    ctx.fillStyle = C.sub;
    ctx.fillText(signed(l.gain, pf.currency), SHARE_PX + CW - 34, y + 76);
    ctx.textAlign = 'left';
  });

  if (moreH) {
    ctx.textAlign = 'center';
    ctx.font = F(400, 23);
    ctx.fillStyle = C.sub;
    ctx.fillText(`等共 ${withData.length} 个组合`, SHARE_W / 2, LIST_TOP + shown.length * ROW_H + 8);
    ctx.textAlign = 'left';
  }

  /* 页脚 */
  const footY = H - 92;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(SHARE_PX, footY - 36);
  ctx.lineTo(SHARE_W - SHARE_PX, footY - 36);
  ctx.stroke();

  ctx.font = F(400, 22);
  ctx.fillStyle = C.sub;
  ctx.fillText('数据为手动录入的月度快照，仅供参考', SHARE_PX, footY + 4);
  ctx.textAlign = 'right';
  ctx.fillText(`生成于 ${new Date().toLocaleDateString('sv-SE')}`, SHARE_W - SHARE_PX, footY + 4);
  ctx.textAlign = 'left';

  return cvs;
}

function openShare() {
  const o = state.overview;
  if (!o || !o.portfolios.some((p) => p.latest)) {
    toast('还没有已录入数据的组合，先录一条再分享', true);
    return;
  }
  const cvs = buildShareCanvas();
  const url = cvs.toDataURL('image/png');
  $('#shareImg').src = url;
  $('#shareMeta').textContent = `尺寸 ${cvs.width} × ${cvs.height} · PNG · 长按或点「下载图片」保存`;
  $('#btnDownloadShare').onclick = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = `投资组合收益-${o.summary.currentMonth}.png`;
    a.click();
  };
  openModal('#modalShare');
}

function openPortfolioModal(pf) {
  const f = $('#formPortfolio');
  f.reset();
  f.id.value = pf?.id || '';
  f.name.value = pf?.name || '';
  f.allocation.value = pf?.allocation || '';
  f.dcaPlan.value = pf?.dca_plan || pf?.dcaPlan || '';
  f.currency.value = pf?.currency || 'USD';
  $('#pfModalTitle').textContent = pf ? '编辑组合' : '新增组合';
  openModal('#modalPortfolio');
  setTimeout(() => f.name.focus(), 50);
}

function openRecordModal(pfId, record) {
  const f = $('#formRecord');
  f.reset();
  const sel = $('#recPortfolio');
  sel.innerHTML = state.overview.portfolios
    .map((p) => `<option value="${p.id}">${esc(p.name)}（${SYM[p.currency]}）</option>`)
    .join('');
  if (!sel.options.length) {
    toast('请先新增一个组合', true);
    return;
  }
  f.recordId.value = record?.id || '';
  f.portfolioId.value = pfId ?? sel.options[0].value;
  f.month.value = record?.month || state.overview.summary.currentMonth;
  if (record) {
    f.invested.value = record.invested;
    f.value.value = record.value;
    f.note.value = record.note || '';
  }
  updateRecHint();
  openModal('#modalRecord');
  setTimeout(() => f.invested.focus(), 50);
}

function updateRecHint() {
  const pf = state.overview.portfolios.find((p) => String(p.id) === $('#recPortfolio').value);
  const m = $('#recMonth').value;
  const exist = pf?.history.find((r) => r.month === m);
  $('#recHint').textContent = exist
    ? `⚠ ${pf.name} 在 ${m} 已有记录（投入 ${money(exist.invested, pf.currency)}），保存将覆盖。`
    : `投入本金填累计数；计价币种 ${pf ? SYM[pf.currency] : ''}。同一月份重复提交会覆盖旧值。`;
}

async function openSettings() {
  state.settings = await api('/settings');
  const f = $('#formSettings');
  const s = state.settings;
  const m = s.mail || {};
  f.fx_source.value = s.fx_source;
  f.fx_usd_cny.value = s.fx_usd_cny;
  f.fx_hkd_cny.value = s.fx_hkd_cny;

  f.mail_enabled.checked = m.mail_enabled === '1';
  f.mail_host.value = m.mail_host || '';
  f.mail_port.value = m.mail_port || '465';
  f.mail_secure.value = m.mail_secure === '0' ? '0' : '1';
  f.mail_user.value = m.mail_user || '';
  f.mail_pass.value = '';
  f.mail_pass.placeholder = m.mail_pass_set === '1' ? '已设置，留空表示不修改' : '邮箱授权码';
  f.mail_to.value = m.mail_to || '';
  f.mail_from.value = m.mail_from || '';
  f.backup_day.value = m.backup_day || '5';
  f.backup_hour.value = m.backup_hour || '9';
  renderMailStatus(m);
  openModal('#modalSettings');
}

function renderMailStatus(m) {
  const el = $('#mailStatus');
  if (!el) return;
  const parts = [];
  if (m.last_at) {
    const at = new Date(m.last_at).toLocaleString('zh-CN', { hour12: false });
    parts.push(`${m.last_status || '上次发送'} · ${at}`);
  }
  if (m.missing && m.missing.length) parts.push(`还缺：${m.missing.join('、')}`);
  el.textContent = parts.join(' · ');
  el.className = `mail-status ${m.last_status && m.last_status.startsWith('发送失败') ? 'bad' : m.last_status ? 'ok' : ''}`;
}

/** 把表单里的邮件配置读成对象（测试发送可先不保存） */
function readMailForm(f) {
  return {
    mail_enabled: f.mail_enabled.checked ? '1' : '0',
    mail_host: f.mail_host.value.trim(),
    mail_port: f.mail_port.value.trim() || '465',
    mail_secure: f.mail_secure.value,
    mail_user: f.mail_user.value.trim(),
    mail_pass: f.mail_pass.value,
    mail_from: f.mail_from.value.trim(),
    mail_to: f.mail_to.value.trim(),
    backup_day: f.backup_day.value.trim() || '5',
    backup_hour: f.backup_hour.value.trim() || '9',
  };
}

/* ---------------- 涨跌配色（红涨绿跌 / 绿涨红跌） ---------------- */
const UPDOWN_LABEL = { red: '红涨绿跌', green: '绿涨红跌' };
const updownNow = () => (document.documentElement.dataset.updown === 'green' ? 'green' : 'red');

function applyUpDown(mode, { persist = false } = {}) {
  const m = mode === 'green' ? 'green' : 'red';
  const root = document.documentElement;
  if (m === 'green') root.dataset.updown = 'green';
  else delete root.dataset.updown; // red 走默认值，删属性最干净

  const label = UPDOWN_LABEL[m];
  const btn = $('#btnUpDown');
  if (btn) {
    btn.title = `涨跌配色：${label}（点击切换）`;
    btn.setAttribute('aria-label', `涨跌配色：${label}，点击切换`);
  }
  const lbl = $('#upDownLbl');
  if (lbl) lbl.textContent = label;
  const mi = $('#moreUpDown');
  if (mi) mi.textContent = `涨跌配色：${label}`;

  if (persist) {
    try { localStorage.setItem('pf_updown', m); } catch { /* 隐私模式忽略 */ }
  }
  return m;
}

async function toggleUpDown() {
  const prev = updownNow();
  const next = prev === 'green' ? 'red' : 'green';
  applyUpDown(next, { persist: true });
  toast(`涨跌配色：${UPDOWN_LABEL[next]}`);
  try {
    await api('/settings', { method: 'PATCH', body: JSON.stringify({ updown: next }) });
  } catch (err) {
    applyUpDown(prev, { persist: true }); // 保存失败回滚
    toast(`配色保存失败，已恢复：${err.message}`, true);
  }
}

/* ---------------- 事件绑定 ---------------- */
function bind() {
  $('#btnAddPortfolio').onclick = () => openPortfolioModal();
  $('#btnAddRecord').onclick = () => openRecordModal();
  $('#btnSettings').onclick = openSettings;
  $('#btnShare').onclick = openShare;
  $('#btnUpDown')?.addEventListener('click', toggleUpDown);
  const bannerBtn = $('#btnBanner');
  if (bannerBtn) bannerBtn.onclick = () => openRecordModal();

  // 窄屏「更多」菜单
  const moreBtn = $('#btnMore');
  const moreMenu = $('#moreMenu');
  if (moreBtn && moreMenu) {
    const closeMore = () => { moreMenu.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); };
    moreBtn.onclick = (e) => {
      e.stopPropagation();
      const open = moreMenu.hidden;
      moreMenu.hidden = !open;
      moreBtn.setAttribute('aria-expanded', String(open));
    };
    document.addEventListener('click', (e) => { if (!moreMenu.contains(e.target) && !moreBtn.contains(e.target)) closeMore(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMore(); });
    moreMenu.onclick = (e) => {
      const b = e.target.closest('[data-more]');
      if (!b) return;
      closeMore();
      const map = { 'add-portfolio': '#btnAddPortfolio', share: '#btnShare', settings: '#btnSettings', logout: '#btnLogout', updown: '#btnUpDown' };
      $(map[b.dataset.more])?.click();
    };
  }

  // 月度明细导出 CSV（Excel 可直接打开）
  const csvBtn = $('#btnCsv');
  if (csvBtn) {
    csvBtn.onclick = () => {
      const o = state.overview;
      const rows = [];
      for (const pf of o.portfolios) {
        for (const r of pf.history) {
          rows.push([r.month, pf.name, pf.currency, r.invested, r.value, r.gain, r.returnPct, r.monthInvested ?? '', r.monthPnl ?? '', r.note || '']);
        }
      }
      if (!rows.length) return toast('还没有记录可导出', true);
      rows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
      const cell = (v) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const head = ['月份', '组合', '计价币种', '投入本金', '当前市值', '收益金额', '收益率(%)', '本月投入', '本月盈亏', '备注'];
      const csv = '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `投资组合月报-${o.summary.currentMonth}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    };
  }

  const logout = $('#btnLogout');
  if (logout) {
    logout.onclick = async () => {
      const ok = await confirmSimple({
        title: '退出登录',
        text: '退出后需要重新输入密码才能查看数据。在公共设备上建议退出。',
        okText: '退出登录',
      });
      if (!ok) return;
      try { await fetch('/api/logout', { method: 'POST' }); } catch { /* 忽略 */ }
      location.replace('/login');
    };
  }

  $$('.modal [data-close]').forEach((b) => (b.onclick = (e) => e.target.closest('.modal').classList.remove('open')));

  $('#formPortfolio').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const payload = { name: f.name.value, allocation: f.allocation.value, dcaPlan: f.dcaPlan.value, currency: f.currency.value };
    if (f.id.value) {
      const old = state.overview.portfolios.find((p) => String(p.id) === String(f.id.value));
      const ok = await confirmTyping({
        title: '修改组合',
        text: `将修改组合「${old?.name || ''}」的信息。已有 ${old?.recordCount ?? 0} 个月度记录会保留；如改了计价币种，历史金额不会自动换算。`,
        okText: '保存修改',
        danger: false,
      });
      if (!ok) return;
    }
    try {
      if (f.id.value) await api(`/portfolios/${f.id.value}`, { method: 'PATCH', body: JSON.stringify(payload) });
      else await api('/portfolios', { method: 'POST', body: JSON.stringify(payload) });
      closeModal('#modalPortfolio');
      toast('已保存');
      await refresh();
    } catch (err) { toast(err.message, true); }
  };

  $('#formRecord').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const pfId = Number(f.portfolioId.value);
    const pf = state.overview.portfolios.find((p) => p.id === pfId);
    const payload = { portfolioId: pfId, month: f.month.value, invested: f.invested.value, value: f.value.value, note: f.note.value };
    const isEdit = !!f.recordId.value;
    const exist = pf?.history.find((r) => r.month === f.month.value);
    if (pf && (isEdit || exist)) {
      const text = isEdit
        ? `将「${pf.name}」${f.month.value} 的记录改为：投入 ${money(payload.invested, pf.currency)}、市值 ${money(payload.value, pf.currency)}。`
        : `「${pf.name}」在 ${f.month.value} 已有记录（投入 ${money(exist.invested, pf.currency)}、市值 ${money(exist.value, pf.currency)}），继续将覆盖为新数据。`;
      const ok = await confirmTyping({
        title: isEdit ? '修改记录' : '覆盖已有记录',
        text,
        okText: isEdit ? '保存修改' : '覆盖保存',
        danger: false,
      });
      if (!ok) return;
    }
    try {
      await api('/records', { method: 'POST', body: JSON.stringify(payload) });
      closeModal('#modalRecord');
      toast(isEdit ? '已更新' : '已录入');
      await refresh();
    } catch (err) { toast(err.message, true); }
  };

  $('#recPortfolio').onchange = updateRecHint;
  $('#recMonth').onchange = updateRecHint;

  $('#formSettings').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          fx_source: f.fx_source.value,
          fx_usd_cny: f.fx_usd_cny.value,
          fx_hkd_cny: f.fx_hkd_cny.value,
          ...readMailForm(f),
        }),
      });
      closeModal('#modalSettings');
      toast('设置已保存');
      await refresh(true);
    } catch (err) { toast(err.message, true); }
  };

  $('#btnMailTest').onclick = async (e) => {
    const btn = e.currentTarget;
    const f = $('#formSettings');
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = '发送中…';
    try {
      const r = await api('/mail/test', { method: 'POST', body: JSON.stringify(readMailForm(f)) });
      toast(`测试邮件已发往 ${r.to.join('、')}，检查收件箱和垃圾箱`);
      const s = await api('/settings');
      state.settings = s;
      renderMailStatus(s.mail || {});
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  };

  $('#btnBackupNow').onclick = async (e) => {
    const ok = await confirmSimple({
      title: '立即备份',
      text: '把当前全部组合与月度记录打包成 JSON，发送到设置里的收件邮箱。',
      okText: '发送',
    });
    if (!ok) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = '发送中…';
    try {
      const f = $('#formSettings');
      const r = await api('/backup/send', { method: 'POST', body: JSON.stringify(readMailForm(f)) });
      toast(`已发送 ${r.file}（${r.summary.portfolios} 组合 / ${r.summary.records} 条记录）`);
      const s = await api('/settings');
      state.settings = s;
      renderMailStatus(s.mail || {});
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  };

  $('#btnExport').onclick = async () => {
    const data = await api('/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `portfolio-backup-${new Date().toLocaleDateString('sv-SE')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const doImport = async (file, mode) => {
    if (mode === 'replace') {
      const ok = await confirmTyping({
        title: '替换导入',
        text: '将清空当前全部组合与月度记录，再导入文件内容。此操作不可恢复，建议先导出备份。',
        okText: '清空并导入',
      });
      if (!ok) return;
    }
    const text = await file.text();
    try {
      const r = await api('/import', { method: 'POST', body: JSON.stringify({ data: text, mode }) });
      toast(`导入成功：${r.portfolios} 个组合、${r.records} 条记录`);
      await refresh();
    } catch (err) { toast(err.message, true); }
  };

  $('#fileImport').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await doImport(file, 'merge');
  };

  $('#fileImportReplace').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await doImport(file, 'replace');
  };

  $('#trendMode').onclick = (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    state.trendMode = b.dataset.mode;
    $$('#trendMode button').forEach((x) => {
      const on = x === b;
      x.classList.toggle('active', on);
      x.setAttribute('aria-pressed', String(on));
    });
    renderTrend();
  };

  // 组合卡片操作（事件委托）
  $('#pfList').onclick = async (e) => {
    const card = e.target.closest('.pf-card');
    const pfId = card?.dataset.pf;
    const pf = state.overview.portfolios.find((p) => String(p.id) === pfId);
    if (e.target.closest('[data-rec]')) return openRecordModal(Number(pfId));
    if (e.target.closest('[data-edit-pf]')) return openPortfolioModal(pf);
    if (e.target.closest('[data-toggle-his]')) {
      state.expanded.has(Number(pfId)) ? state.expanded.delete(Number(pfId)) : state.expanded.add(Number(pfId));
      return renderPortfolios();
    }
    if (e.target.closest('[data-del-pf]')) {
      const ok = await confirmTyping({
        title: '删除组合',
        text: `将删除「${pf.name}」及其全部 ${pf.recordCount} 个月度记录，汇总会重新计算，此操作不可恢复。`,
        okText: '永久删除',
      });
      if (!ok) return;
      try { await api(`/portfolios/${pfId}`, { method: 'DELETE' }); toast('已删除'); await refresh(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (e.target.closest('[data-edit-rec]')) {
      const btn = e.target.closest('[data-edit-rec]');
      const rec = pf.history.find((r) => String(r.id) === btn.dataset.editRec);
      return openRecordModal(Number(btn.dataset.pf || pfId), rec);
    }
    if (e.target.closest('[data-del-rec]')) {
      const id = e.target.closest('[data-del-rec]').dataset.delRec;
      const ok = await confirmTyping({
        title: '删除记录',
        text: `将删除该月记录，汇总与走势会重新计算，此操作不可恢复。`,
        okText: '永久删除',
      });
      if (!ok) return;
      try { await api(`/records/${id}`, { method: 'DELETE' }); toast('已删除'); await refresh(); }
      catch (err) { toast(err.message, true); }
    }
  };

  // 明细表操作
  $('#detailTable').onclick = async (e) => {
    const editBtn = e.target.closest('[data-edit-rec]');
    const delBtn = e.target.closest('[data-del-rec]');
    if (editBtn) {
      const pf = state.overview.portfolios.find((p) => String(p.id) === editBtn.dataset.pf);
      const rec = pf?.history.find((r) => String(r.id) === editBtn.dataset.editRec);
      if (rec) openRecordModal(pf.id, rec);
      return;
    }
    if (delBtn) {
      const ok = await confirmTyping({
        title: '删除记录',
        text: '将删除该月记录，汇总与走势会重新计算，此操作不可恢复。',
        okText: '永久删除',
      });
      if (!ok) return;
      try { await api(`/records/${delBtn.dataset.delRec}`, { method: 'DELETE' }); toast('已删除'); await refresh(); }
      catch (err) { toast(err.message, true); }
    }
  };
}

async function refresh(forceFx = false) {
  state.overview = await api('/overview' + (forceFx ? '?force=1' : ''));
  applyUpDown(state.overview?.ui?.updown, { persist: true }); // 服务端为准，顺带校准本地缓存
  renderAll();
}

bind();
refresh().catch((err) => {
  document.body.insertAdjacentHTML('beforeend', `<div style="padding:40px;text-align:center;color:var(--danger)">加载失败：${esc(err.message)}</div>`);
});
