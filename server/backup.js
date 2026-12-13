import { db, getSettings, setSettings } from './db.js';
import { sendMail, validateMailConfig } from './mailer.js';

/**
 * 每月自动备份到邮箱。
 *
 * 不依赖 cron：每 10 分钟看一眼北京时间，只要「已过本月设定的发送日与小时」且
 * 「本月还没成功发过」，就发一次。NAS 关机错过 5 号，开机后会自动补发。
 */

const TZ = 'Asia/Shanghai';
const TICK_MS = 10 * 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function bjParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(
    fmt.formatToParts(date).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]),
  );
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), min: Number(p.minute) };
}

export const bjDateStamp = (date = new Date()) => {
  const p = bjParts(date);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
};

export const bjMonthKey = (date = new Date()) => {
  const p = bjParts(date);
  return `${p.y}-${pad(p.m)}`;
};

/** 与 GET /api/export 完全一致的载荷 */
export function buildPayload() {
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    portfolios: db.prepare('SELECT * FROM portfolios ORDER BY id').all(),
    records: db.prepare('SELECT * FROM month_records ORDER BY portfolio_id, month').all(),
  };
}

export function payloadSummary(payload) {
  const months = payload.records.map((r) => String(r.month || '')).filter(Boolean).sort();
  return {
    portfolios: payload.portfolios.length,
    records: payload.records.length,
    from: months[0] || '-',
    to: months[months.length - 1] || '-',
  };
}

function renderBody(sum, test) {
  const title = test ? '【测试】投资组合数据备份' : '投资组合数据备份';
  const text = [
    title,
    '',
    `组合 ${sum.portfolios} 个 · 月度记录 ${sum.records} 条 · 覆盖 ${sum.from} ~ ${sum.to}`,
    '',
    '附件 JSON 与网页「设置 → 导出 JSON 备份」内容一致；',
    '新设备恢复时用「设置 → 替换导入」选择该文件即可。',
    '',
    '本邮件由自托管服务「投资组合收益统计」自动发送。',
  ].join('\n');

  const html = `<div style="font:14px/1.7 -apple-system,Segoe UI,Microsoft YaHei,sans-serif;color:#243044">
  <p style="font-size:16px;font-weight:600;margin:0 0 12px">${title}</p>
  <p style="margin:0 0 4px">组合 <b>${sum.portfolios}</b> 个 · 月度记录 <b>${sum.records}</b> 条</p>
  <p style="margin:0 0 14px;color:#6b7789">数据覆盖 ${sum.from} ~ ${sum.to}</p>
  <p style="margin:0 0 6px">附件 JSON 与网页「导出 JSON 备份」内容一致。</p>
  <p style="margin:0 0 14px">新设备恢复时，用「设置 → 替换导入」选择该文件即可。</p>
  <p style="margin:0;color:#8a94a6;font-size:12px">本邮件由自托管服务「投资组合收益统计」自动发送。</p>
</div>`;
  return { text, html };
}

/** 前端点「发测试」时可能没保存配置，用表单值覆盖；密码空/掩码表示沿用已存的 */
function mergeOverride(s) {
  if (!s) return s;
  const o = { ...s };
  if (!o.mail_pass || o.mail_pass === '***') delete o.mail_pass;
  return o;
}

let sending = false;

export async function sendBackup({ test = false, override = null, markMonth = false, monthKey = bjMonthKey() } = {}) {
  if (sending) throw Object.assign(new Error('上一次发送尚未结束，请稍后再试'), { status: 429 });
  sending = true;
  try {
    const stored = getSettings();
    const cfg = { ...stored, ...mergeOverride(override) };
    const v = validateMailConfig(cfg);
    if (!v.ok) {
      const parts = [];
      if (v.missing.length) parts.push(`缺少 ${v.missing.join('、')}`);
      if (v.badTo.length) parts.push(`收件人格式不对：${v.badTo.join('、')}`);
      throw Object.assign(new Error(`邮件配置不完整：${parts.join('；')}`), { status: 400 });
    }

    const payload = buildPayload();
    const sum = payloadSummary(payload);
    const stamp = bjDateStamp();
    const { text, html } = renderBody(sum, test);
    const filename = test ? `portfolio-backup-test-${stamp}.json` : `portfolio-backup-${stamp}.json`;

    const subject = `${test ? '【测试】' : ''}投资组合数据备份 ${stamp}`;
    const info = await sendMail(cfg, {
      subject,
      text,
      html,
      attachments: [{ filename, content: JSON.stringify(payload, null, 2), contentType: 'application/json' }],
    });

    const at = new Date().toISOString();
    if (test) {
      setSettings({ mail_last_at: at, mail_last_status: `测试发送成功（${stamp}）` });
    } else if (markMonth) {
      // 只有「按日程发出」才把本月标记为已发，避免手动备份把当月的自动备份顶掉
      setSettings({ mail_last_month: monthKey, mail_last_at: at, mail_last_status: `发送成功（${stamp}）` });
    } else {
      setSettings({ mail_last_at: at, mail_last_status: `手动发送成功（${stamp}）` });
    }
    return { ok: true, to: v.to, subject, summary: sum, filename, messageId: info.messageId || '' };
  } catch (e) {
    if (!test) setSettings({ mail_last_at: new Date().toISOString(), mail_last_status: `发送失败：${e.message}` });
    throw e;
  } finally {
    sending = false;
  }
}

/** 到点才发；force 用于「立即备份」 */
export async function checkDue(now = new Date(), { force = false } = {}) {
  const s = getSettings();
  if (!force && s.mail_enabled !== '1') return { sent: false, reason: '未启用自动备份' };
  const v = validateMailConfig(s);
  if (!v.ok) return { sent: false, reason: '邮件配置不完整，请到设置里补全' };

  const p = bjParts(now);
  const day = clamp(Number(s.backup_day) || 5, 1, 28);
  const hour = clamp(Number(s.backup_hour) || 9, 0, 23);
  const monthKey = `${p.y}-${pad(p.m)}`;

  if (!force) {
    if (p.d < day || (p.d === day && p.h < hour)) return { sent: false, reason: '未到发送时间' };
    if (s.mail_last_month === monthKey) return { sent: false, reason: '本月已发送' };
  }

  try {
    const r = await sendBackup({ test: false, markMonth: true, monthKey });
    console.log(`[mail] 备份邮件已发送 → ${r.to.join(', ')}（${r.summary.portfolios} 组合 / ${r.summary.records} 条记录）`);
    return { sent: true, ...r };
  } catch (e) {
    console.error('[mail] 备份邮件发送失败：', e.message);
    return { sent: false, reason: e.message };
  }
}

export function startMailScheduler() {
  const run = () => {
    checkDue().catch((e) => console.error('[mail] 定时检查异常：', e.message));
  };
  setTimeout(run, 60 * 1000); // 启动 1 分钟后补一次（关机错过的场景）
  const timer = setInterval(run, TICK_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}
