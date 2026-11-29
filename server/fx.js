/* 本文件由 DeepSeek v4.1 FLASH 模型编写 */
import { db, getSettings } from './db.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

// source 取值：live（接口成功）/ manual（设置里手选）/ fallback（接口失败回落手动）
let fxCache = { rates: null, at: 0, source: '' };

/**
 * 取汇率。返回 { rates, source }，rates[X] = 1 美元兑多少 X。
 * 失败回落时也写缓存，避免每个请求都白等 8 秒超时。
 */
export async function fetchFx(force = false) {
  const TTL = 6 * 3600 * 1000; // 实时汇率缓存 6 小时
  const FAIL_TTL = 10 * 60 * 1000; // 回落值只缓存 10 分钟，网络恢复后能自动重试
  const ttl = fxCache.source === 'fallback' ? FAIL_TTL : TTL;
  if (!force && fxCache.rates && Date.now() - fxCache.at < ttl) {
    return { rates: fxCache.rates, source: fxCache.source, error: fxCache.error || null, fetchedAt: fxCache.at };
  }

  const s = getSettings();
  // 统一语义：rates[X] = 1 美元兑多少 X，rates.CNY 即「1 美元兑多少人民币」。
  // settings 里存的是「1 单位该币种兑多少人民币」（USD 7.10 / HKD 0.92），
  // 必须先换算成 per-USD，否则 fxToCny 会算成 1/7.1，把美元金额缩小 50 倍。
  const usdCny = Number(s.fx_usd_cny) || 7.1;
  const hkdCny = Number(s.fx_hkd_cny) || 0.92;
  const manual = { USD: 1, CNY: usdCny, HKD: usdCny / hkdCny };

  if (s.fx_source === 'manual') {
    fxCache = { rates: manual, at: Date.now(), source: 'manual' };
    return { rates: manual, source: 'manual', fetchedAt: fxCache.at };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA },
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.result !== 'success' || !data.rates?.CNY) throw new Error('汇率接口异常');
    const rates = { USD: 1, CNY: Number(data.rates.CNY), HKD: Number(data.rates.HKD) || manual.HKD };
    fxCache = { rates, at: Date.now(), source: 'live' };
    return { rates, source: 'live', fetchedAt: fxCache.at };
  } catch (e) {
    const msg = e?.message || String(e);
    fxCache = { rates: manual, at: Date.now(), source: 'fallback', error: msg };
    return { rates: manual, source: 'fallback', error: msg, fetchedAt: fxCache.at };
  }
}

// currency -> CNY 乘数
export function fxToCny(rates, currency) {
  if (currency === 'CNY') return 1;
  const perUsd = rates[currency];
  if (!perUsd) return 1;
  return (Number(rates.CNY) || 1) / perUsd || 1;
}

// 改了汇率设置（来源或手填数值）后必须清缓存，否则最多 6 小时内仍用旧值
export function clearFxCache() {
  fxCache = { rates: null, at: 0, source: '' };
}
