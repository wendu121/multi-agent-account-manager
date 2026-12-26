import type { AccountRecord } from "../../types";

/**
 * F1 账号去重（本地增强）
 *
 * 只做纯计算，不碰 IO：输入 snapshot.accounts，输出重复分组 + 建议保留项。
 * 分组键强度：strong = providerId+uuid；medium = providerId+accountEmail；weak = providerId+alias。
 */

export type DupStrength = "strong" | "medium" | "weak";

export interface DupGroup {
  /** 稳定分组 id：`${strength}|${providerId}|${value}` */
  key: string;
  strength: DupStrength;
  providerId: string;
  providerName: string;
  /** 展示用：uuid=xxx / email=xxx / alias=xxx */
  label: string;
  accounts: AccountRecord[];
}

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function accountKey(account: AccountRecord): string {
  return `${account.providerId}::${account.uuid}`;
}

export function scanDuplicates(
  accounts: AccountRecord[],
  providerNames: Record<string, string>
): DupGroup[] {
  const groups: DupGroup[] = [];
  const claimed = new Set<string>();

  const pass = (
    strength: DupStrength,
    valueOf: (account: AccountRecord) => string,
    labelOf: (value: string) => string
  ) => {
    const buckets = new Map<string, AccountRecord[]>();
    for (const account of accounts) {
      if (claimed.has(accountKey(account))) continue;
      const value = valueOf(account);
      if (!value) continue;
      const id = `${strength}|${account.providerId}|${value}`;
      const list = buckets.get(id);
      if (list) {
        list.push(account);
      } else {
        buckets.set(id, [account]);
      }
    }
    for (const [id, list] of buckets) {
      if (list.length < 2) continue;
      const first = list[0];
      for (const account of list) claimed.add(accountKey(account));
      groups.push({
        key: id,
        strength,
        providerId: first.providerId,
        providerName: providerNames[first.providerId] ?? first.providerId,
        label: labelOf(valueOf(first)),
        accounts: list,
      });
    }
  };

  // strong：同一 provider 下 uuid 相同（理论上不会出现，出现即为脏数据）
  pass("strong", (a) => norm(a.uuid), (v) => `uuid=${v}`);
  // medium：同 provider + 同邮箱
  pass("medium", (a) => norm(a.accountEmail), (v) => `email=${v}`);
  // weak：同 provider + 同别名（仅供人工确认）
  pass("weak", (a) => norm(a.alias), (v) => `alias=${v}`);

  return groups;
}

/** 建议保留：最早创建；同时间优先有邮箱、别名更长者 */
export function pickDefaultKeep(group: DupGroup): AccountRecord {
  return [...group.accounts].sort((a, b) => {
    const t = (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0);
    if (t !== 0) return t;
    const ea = a.accountEmail ? 1 : 0;
    const eb = b.accountEmail ? 1 : 0;
    if (ea !== eb) return eb - ea;
    return (b.alias?.length ?? 0) - (a.alias?.length ?? 0);
  })[0];
}

export function formatTime(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return "-";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export const STRENGTH_LABEL: Record<DupStrength, string> = {
  strong: "同 UUID（强）",
  medium: "同邮箱（中）",
  weak: "同别名（弱，需人工确认）",
};
