import type { AccountRecord } from "../../types";

/**
 * F2 出口 IP → 自动时区（本地增强）
 *
 * 纯逻辑：挑出「配了代理但没有时区」的账号；按出口 IP 查 IANA 时区；
 * 时区格式校验与 Rust 侧 platform::parse_account_timezone 保持一致。
 */

export const IPINFO_TZ_ENDPOINT = "https://ipinfo.io";

/** 配了代理（直连代理或代理池）但时区为空的账号 */
export function pickMissingTimezone(accounts: AccountRecord[]): AccountRecord[] {
  return accounts.filter((a) => {
    if (a.timezone && a.timezone.trim()) return false;
    const hasProxy = !!(a.proxyUrl && a.proxyUrl.trim()) || !!a.proxyPoolId;
    return hasProxy;
  });
}

export function accountKeyOf(a: { providerId: string; uuid: string }): string {
  return `${a.providerId}::${a.uuid}`;
}

/** 与 Rust parse_account_timezone 同规则的本地校验 */
export function isValidIanaTimezone(tz: string | null | undefined): boolean {
  const t = (tz ?? "").trim();
  if (!t || t.length > 64) return false;
  if (!/^[A-Za-z0-9_+\-/]+$/.test(t)) return false;
  const upper = t.toUpperCase();
  if (upper === "UTC" || upper === "GMT") return true;
  if (!t.includes("/") || t.startsWith("/") || t.endsWith("/")) return false;
  if (t.includes("//") || t.includes("..")) return false;
  return true;
}

export interface IpTimezoneLookup {
  ok: boolean;
  timezone: string | null;
  message: string;
}

/** 按出口 IP 查 IANA 时区（ipinfo.io，CORS 允许 *，CSP 已放行 https://ipinfo.io） */
export async function resolveTimezoneByIp(ip: string): Promise<IpTimezoneLookup> {
  const clean = (ip ?? "").trim();
  if (!clean) return { ok: false, timezone: null, message: "缺少出口 IP" };
  try {
    const resp = await fetch(`${IPINFO_TZ_ENDPOINT}/${encodeURIComponent(clean)}/json`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!resp.ok) {
      return { ok: false, timezone: null, message: `ipinfo HTTP ${resp.status}` };
    }
    const data = (await resp.json()) as { timezone?: string; country?: string; city?: string };
    const tz = (data.timezone ?? "").trim();
    if (!isValidIanaTimezone(tz)) {
      return { ok: false, timezone: null, message: `ipinfo 未返回合法时区（${tz || "空"}）` };
    }
    return { ok: true, timezone: tz, message: tz };
  } catch (err) {
    return { ok: false, timezone: null, message: `查询时区失败: ${String(err)}` };
  }
}

export type TzStatus = "pending" | "ok" | "fail";

export interface TzResult {
  key: string;
  providerId: string;
  uuid: string;
  alias: string;
  status: TzStatus;
  exitIp?: string;
  timezone?: string;
  message: string;
}

export function summarizeTz(results: TzResult[]): { ok: number; fail: number } {
  let ok = 0;
  let fail = 0;
  for (const r of results) {
    if (r.status === "ok") ok += 1;
    else if (r.status === "fail") fail += 1;
  }
  return { ok, fail };
}
