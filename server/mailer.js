import nodemailer from 'nodemailer';

/**
 * SMTP 传输层。只做两件事：校验配置是否齐全、建一个可复用的 transporter。
 * 配置全部来自 settings 表（前端「设置 → 邮件备份」写入）。
 */

const pick = (s, k) => String(s?.[k] ?? '').trim();

/** 校验配置，返回 { ok, missing: [...], config } */
export function validateMailConfig(s) {
  const missing = [];
  if (!pick(s, 'mail_host')) missing.push('SMTP 服务器');
  if (!pick(s, 'mail_user')) missing.push('邮箱账号');
  if (!pick(s, 'mail_pass')) missing.push('密码/授权码');
  if (!pick(s, 'mail_to')) missing.push('收件人');
  let port = Number(pick(s, 'mail_port')) || 0;
  if (!port || port < 1 || port > 65535) missing.push('端口');
  const to = pick(s, 'mail_to').split(/[,;，；\s]+/).filter(Boolean);
  const badTo = to.filter((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a));
  return {
    ok: missing.length === 0 && badTo.length === 0,
    missing,
    badTo,
    to,
    from: pick(s, 'mail_from') || pick(s, 'mail_user'),
    host: pick(s, 'mail_host'),
    port,
    secure: String(s?.mail_secure ?? '1') !== '0',
    user: pick(s, 'mail_user'),
    pass: String(s?.mail_pass ?? ''),
  };
}

export function buildTransport(s) {
  const c = validateMailConfig(s);
  if (!c.ok) {
    const parts = [];
    if (c.missing.length) parts.push(`缺少 ${c.missing.join('、')}`);
    if (c.badTo.length) parts.push(`收件人格式不对：${c.badTo.join('、')}`);
    throw Object.assign(new Error(`邮件配置不完整：${parts.join('；')}`), { status: 400 });
  }
  const opts = {
    host: c.host,
    port: c.port,
    secure: c.secure,
    auth: { user: c.user, pass: c.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 25000,
  };
  // 587 / 25 且服务端支持时升级为 TLS；对方不支持也不会失败
  if (!c.secure) opts.requireTLS = false;
  return { transport: nodemailer.createTransport(opts), config: c };
}

export async function sendMail(s, { subject, text, html, attachments = [] }) {
  const { transport, config } = buildTransport(s);
  try {
    return await transport.sendMail({
      from: `"投资组合收益统计" <${config.from}>`,
      to: config.to.join(', '),
      subject,
      text,
      html,
      attachments,
    });
  } finally {
    transport.close();
  }
}
