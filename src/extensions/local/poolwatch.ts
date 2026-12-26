import type { AccountRecord, ProxyPool } from "../../types";

/**
 * F3 代理池可观测性（本地增强）
 *
 * 纯逻辑：把 snapshot.proxyPools 展开成节点列表、算绑定账号数、汇总状态。
 * 不做自动换 IP，只读观测。
 */

export interface PoolNode {
  /** 节点唯一键：`raw:<proxy>` 或 `sub:<nodeId>` */
  key: string;
  nodeId?: string;
  /** 展示名：订阅节点用 name，手填节点用脱敏后的 proxy */
  label: string;
  /** 手填代理原文（订阅节点为空串） */
  proxy: string;
  isSubscription: boolean;
}

/** 订阅节点测速返回的类型（与 main.ts 内 ProxyPoolNodeTestResult 同形） */
export interface PoolTestResult {
  nodeId?: string;
  proxy: string;
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface NodeStatus {
  ok: boolean;
  latencyMs: number;
  message: string;
  checkedAtMs: number;
}

/** 脱敏：隐藏 `scheme://user:pass@host`、`scheme://user@host`、`?password=xxx` 里的凭据 */
export function maskProxy(raw: string): string {
  return (raw ?? "")
    .replace(/\/\/([^:@/]+):([^@/]+)@/g, "//***:***@")
    .replace(/\/\/([^:@/]+)@/g, "//***@")
    .replace(/([?&](?:password|passwd|pass|pwd|token|uuid)=)([^&#]*)/gi, "$1***");
}

export function listPoolNodes(pool: ProxyPool): PoolNode[] {
  const nodes: PoolNode[] = [];
  for (const line of pool.proxies ?? []) {
    const t = (line ?? "").trim();
    if (!t || t.startsWith("#")) continue;
    nodes.push({ key: `raw:${t}`, proxy: t, label: maskProxy(t), isSubscription: false });
  }
  for (const n of pool.subscriptionNodes ?? []) {
    if (!n.enabled) continue;
    nodes.push({
      key: `sub:${n.id}`,
      nodeId: n.id,
      proxy: "",
      label: n.name || n.id,
      isSubscription: true,
    });
  }
  return nodes;
}

export function accountsBoundToPool(accounts: AccountRecord[], poolId: string): AccountRecord[] {
  return accounts.filter((a) => a.proxyPoolId === poolId);
}

export function accountsBoundToNode(
  accounts: AccountRecord[],
  poolId: string,
  nodeId?: string
): AccountRecord[] {
  if (!nodeId) return [];
  return accounts.filter((a) => a.proxyPoolId === poolId && a.proxyPoolNodeId === nodeId);
}

export function statusKey(poolId: string, nodeKey: string): string {
  return `${poolId}::${nodeKey}`;
}

/** 把 test_proxy_pool 的返回按节点键归档 */
export function mapResultsToStatuses(
  poolId: string,
  results: PoolTestResult[],
  nowMs: number
): Array<{ key: string; status: NodeStatus }> {
  const out: Array<{ key: string; status: NodeStatus }> = [];
  for (const r of results) {
    const nodeKey = r.nodeId ? `sub:${r.nodeId}` : `raw:${r.proxy}`;
    out.push({
      key: statusKey(poolId, nodeKey),
      status: {
        ok: !!r.ok,
        latencyMs: r.latencyMs ?? 0,
        message: r.message ?? "",
        checkedAtMs: nowMs,
      },
    });
  }
  return out;
}

/**
 * 手填代理行在 Rust 侧会被 expand_proxy_pool_entries 展开（端口范围 `host:8000-8010`），
 * 测活结果里的 proxy 是展开后的地址，因此这里按同样规则展开后再做归属匹配。
 */
export function expandRawProxyCandidates(proxy: string): string[] {
  const t = (proxy ?? "").trim();
  if (!t) return [];
  const m = /^(.*):(\d+)-(\d+)$/.exec(t);
  if (m) {
    const start = Number(m[2]);
    const end = Number(m[3]);
    if (start > 0 && end >= start && end - start <= 100) {
      const out: string[] = [];
      for (let p = start; p <= end; p += 1) out.push(`${m[1]}:${p}`);
      return out;
    }
  }
  return [t];
}

/** 粗判「手工 singbox 节点链接」：Rust 会把它走订阅通道测活，返回的 proxy 是节点 label 而非 URL */
export function looksLikeSingboxLink(proxy: string): boolean {
  const m = /^([a-z0-9+.-]+):\/\//i.exec((proxy ?? "").trim());
  if (!m) return false;
  // 与 Rust parse_manual_singbox_node 对齐：http/https/socks/socks4/socks4a/socks5/socks5h 都算直连代理
  return !/^(https?|socks|socks4a?|socks5h?)$/i.test(m[1]);
}

export interface PoolAttribution {
  statuses: Array<{ key: string; status: NodeStatus }>;
  /** 结果里有、但节点列表里对不上的条数（例如手工 singbox 链接的 label 对不上） */
  unmatched: number;
}

/**
 * 把 test_proxy_pool 的返回归属到节点：精确匹配 raw:<proxy> → 端口范围展开匹配 → 按 label 匹配（手工 singbox 节点）。
 * 同一节点多条结果（端口范围展开）聚合：任一失败即失败（保留首个失败原因），延迟取最大值。
 */
export function attributePoolResults(
  poolId: string,
  nodes: PoolNode[],
  results: PoolTestResult[],
  nowMs: number
): PoolAttribution {
  const exact = new Set(nodes.map((n) => n.key));
  const expansion = new Map<string, string>();
  const labelIndex = new Map<string, string>();
  for (const n of nodes) {
    if (n.isSubscription) continue;
    for (const c of expandRawProxyCandidates(n.proxy)) {
      const k = `raw:${c}`;
      if (!expansion.has(k)) expansion.set(k, n.key);
    }
    if (!labelIndex.has(n.label)) labelIndex.set(n.label, n.key);
  }

  // 直连代理的结果按 Rust 展开顺序返回（tasks 保序），用于非规范写法（缺 scheme / 尾斜杠等）的顺序兜底
  const ordered: Array<{ cand: string; nodeKey: string }> = [];
  for (const n of nodes) {
    if (n.isSubscription || looksLikeSingboxLink(n.proxy)) continue;
    for (const c of expandRawProxyCandidates(n.proxy)) ordered.push({ cand: c, nodeKey: n.key });
  }

  const agg = new Map<string, NodeStatus>();
  let unmatched = 0;
  let directIdx = 0;
  for (const r of results ?? []) {
    let nodeKey: string | null = null;
    if (r.nodeId) nodeKey = `sub:${r.nodeId}`;
    else {
      if (exact.has(`raw:${r.proxy}`)) nodeKey = `raw:${r.proxy}`;
      else if (expansion.has(`raw:${r.proxy}`)) nodeKey = expansion.get(`raw:${r.proxy}`) as string;
      else if (labelIndex.has(r.proxy)) nodeKey = labelIndex.get(r.proxy) as string;
      else if (directIdx < ordered.length) nodeKey = ordered[directIdx].nodeKey; // 顺序兜底
      directIdx += 1;
    }
    if (!nodeKey) {
      unmatched += 1;
      continue;
    }
    const key = statusKey(poolId, nodeKey);
    const cur = agg.get(key);
    let ok: boolean;
    let message: string;
    if (!cur) {
      ok = r.ok === true;
      message = r.message ?? "";
    } else if (!cur.ok) {
      ok = false;
      message = cur.message; // 已有失败，保留首个失败原因
    } else if (r.ok !== true) {
      ok = false;
      message = r.message ?? "";
    } else {
      ok = true;
      message = r.message ?? cur.message;
    }
    agg.set(key, {
      ok,
      latencyMs: Math.max(cur?.latencyMs ?? 0, r.latencyMs ?? 0),
      message,
      checkedAtMs: nowMs,
    });
  }
  return {
    statuses: [...agg.entries()].map(([key, status]) => ({ key, status })),
    unmatched,
  };
}

export interface PoolSummary {
  total: number;
  ok: number;
  fail: number;
  unknown: number;
}

export function summarizePool(
  poolId: string,
  nodes: PoolNode[],
  statuses: Map<string, NodeStatus>
): PoolSummary {
  let ok = 0;
  let fail = 0;
  let unknown = 0;
  for (const n of nodes) {
    const st = statuses.get(statusKey(poolId, n.key));
    if (!st) unknown += 1;
    else if (st.ok) ok += 1;
    else fail += 1;
  }
  return { total: nodes.length, ok, fail, unknown };
}

export function formatLatency(ms: number | undefined): string {
  if (!ms || ms <= 0) return "-";
  return `${ms} ms`;
}

export function formatClock(ms: number | undefined): string {
  if (!ms || ms <= 0) return "-";
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
