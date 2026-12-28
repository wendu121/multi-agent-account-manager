import { invoke } from "@tauri-apps/api/core";
import type {
  DesktopExtension,
  DesktopExtensionCommandItem,
  DesktopExtensionContext,
  DesktopExtensionTab,
} from "../index";
import type { AccountRecord, ManagerSnapshot, ProxyPool, ProxyTestResult } from "../../types";
import { downloadText, toCsv } from "./csv";
import {
  STRENGTH_LABEL,
  formatTime,
  pickDefaultKeep,
  scanDuplicates,
  type DupGroup,
} from "./dedupe";
import {
  accountKeyOf,
  pickMissingTimezone,
  resolveTimezoneByIp,
  summarizeTz,
  type TzResult,
} from "./timezone";
import {
  accountsBoundToNode,
  accountsBoundToPool,
  attributePoolResults,
  formatClock,
  formatLatency,
  listPoolNodes,
  maskProxy,
  statusKey,
  summarizePool,
  type NodeStatus,
  type PoolTestResult,
} from "./poolwatch";

/**
 * local-enhance —— 自用增强扩展（fork 自用）
 *
 * 约定：只在本目录新增文件；上游核心文件除 lib.rs 尾部一行命令注册外一律不改。
 * 设计见工作区 DESIGN-local-enhance.md v1.1。
 */

const ENHANCE_TAB_ID = "local-enhance";
const POOL_TAB_ID = "local-pool-watch";

interface EnhanceState {
  groups: DupGroup[];
  /** groupKey -> 保留账号的 uuid */
  keep: Map<string, string>;
  /** groupKey -> 是否参与合并（弱判据默认不参与，需人工勾选） */
  mergeInclude: Map<string, boolean>;
  scanned: boolean;
  busy: boolean;
  message: string;
  confirmApply: boolean;
  /** F2：缺时区账号（key = providerId::uuid） */
  tzCandidates: Array<{ key: string; providerId: string; uuid: string; alias: string }>;
  tzResults: Map<string, TzResult>;
  tzScanned: boolean;
  tzBusy: boolean;
  tzMessage: string;
  /** F2：二次确认（第一次点只置位，第二次才真正写） */
  tzConfirm: boolean;
  /** F3：代理池节点观测状态（key = `${poolId}::${nodeKey}`） */
  poolStatus: Map<string, NodeStatus>;
  poolBusy: boolean;
  poolMessage: string;
  /** 自动测活：默认 5 分钟一次，可关；仅在「池观测」tab 可见时跑 */
  poolAuto: boolean;
  poolIntervalMs: number;
  poolLastRunMs: number;
  poolActiveTab: string;
}

/** 自动测活间隔可选档位（分钟） */
const POOL_INTERVAL_OPTIONS_MIN = [1, 5, 15, 30];
const POOL_INTERVAL_STORAGE_KEY = "local-enhance.poolIntervalMin";

function loadPoolIntervalMs(): number {
  try {
    if (typeof localStorage !== "undefined") {
      const min = Number(localStorage.getItem(POOL_INTERVAL_STORAGE_KEY));
      if (POOL_INTERVAL_OPTIONS_MIN.includes(min)) return min * 60 * 1000;
    }
  } catch {
    /* 存储不可用（Node 测试 / 隐私模式）时回落默认值 */
  }
  return 5 * 60 * 1000;
}

function savePoolIntervalMs(ms: number): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(POOL_INTERVAL_STORAGE_KEY, String(Math.round(ms / 60000)));
    }
  } catch {
    /* 存不进去只影响下次启动的默认值，不影响本次 */
  }
}

const state: EnhanceState = {
  groups: [],
  keep: new Map(),
  mergeInclude: new Map(),
  scanned: false,
  busy: false,
  message: "",
  confirmApply: false,
  tzCandidates: [],
  tzResults: new Map(),
  tzScanned: false,
  tzBusy: false,
  tzMessage: "",
  tzConfirm: false,
  poolStatus: new Map(),
  poolBusy: false,
  poolMessage: "",
  poolAuto: true,
  poolIntervalMs: loadPoolIntervalMs(),
  poolLastRunMs: Date.now(),
  poolActiveTab: "",
};

function providerNameMap(snapshot: ManagerSnapshot): Record<string, string> {
  const map: Record<string, string> = {};
  for (const p of snapshot.providers ?? []) {
    map[p.id] = p.shortName || p.id;
  }
  return map;
}

function poolLabel(ctx: DesktopExtensionContext, poolId: string | null | undefined): string {
  const id = (poolId ?? "").trim();
  if (!id) return "-";
  const pool = (ctx.snapshot.proxyPools ?? []).find((p) => p.id === id);
  return pool?.name || id;
}

function keepOf(group: DupGroup): AccountRecord {
  const chosen = state.keep.get(group.key);
  if (chosen) {
    const found = group.accounts.find((a) => a.uuid === chosen);
    if (found) return found;
  }
  return pickDefaultKeep(group);
}

function removable(group: DupGroup): AccountRecord[] {
  const keep = keepOf(group);
  return group.accounts.filter((a) => a.uuid !== keep.uuid);
}

/** 默认参与合并的组：强判据（同 uuid 无需删除）与弱判据（同别名，易误删）都不自动参与 */
function defaultIncluded(g: DupGroup): boolean {
  return g.strength !== "strong" && g.strength !== "weak";
}

/** 该组是否参与本次合并（未设置时按安全默认 = 不参与） */
function groupIncluded(g: DupGroup): boolean {
  return state.mergeInclude.get(g.key) === true;
}

function includedGroups(): DupGroup[] {
  return state.groups.filter(groupIncluded);
}

/** 把扫描结果写入 state（keep / mergeInclude 重置为默认） */
function adoptScanGroups(groups: DupGroup[]): void {
  state.groups = groups;
  state.keep.clear();
  state.mergeInclude.clear();
  for (const g of groups) {
    state.keep.set(g.key, pickDefaultKeep(g).uuid);
    state.mergeInclude.set(g.key, defaultIncluded(g));
  }
}

function doScan(ctx: DesktopExtensionContext): void {
  const snapshot = ctx.snapshot;
  adoptScanGroups(scanDuplicates(snapshot.accounts ?? [], providerNameMap(snapshot)));
  state.scanned = true;
  state.confirmApply = false;
  state.message = state.groups.length
    ? `扫描完成：${state.groups.length} 组疑似重复，涉及 ${state.groups.reduce(
        (n, g) => n + g.accounts.length,
        0
      )} 个账号`
    : "扫描完成：没有发现重复账号";
  ctx.rerender();
}

function exportCsv(ctx: DesktopExtensionContext): void {
  const snapshot = ctx.snapshot;
  const names = providerNameMap(snapshot);
  const rows: Array<Array<string | number>> = [
    [
      "group",
      "strength",
      "provider",
      "uuid",
      "alias",
      "email",
      "groupName",
      "createdAt",
      "timezone",
      "proxyUrl",
      "keep",
    ],
  ];
  for (const g of state.groups) {
    const keep = keepOf(g);
    for (const a of g.accounts) {
      rows.push([
        g.key,
        STRENGTH_LABEL[g.strength],
        names[a.providerId] ?? a.providerId,
        a.uuid,
        a.alias ?? "",
        a.accountEmail ?? "",
        a.groupName ?? "",
        formatTime(a.createdAtMs),
        a.timezone ?? "",
        maskProxy(a.proxyUrl ?? ""),
        a.uuid === keep.uuid ? "yes" : "no",
      ]);
    }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  downloadText(`local-enhance-duplicates-${stamp}.csv`, toCsv(rows));
  state.message = `已导出 CSV（${rows.length - 1} 行）`;
  ctx.rerender();
}

async function applyMerge(ctx: DesktopExtensionContext): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  state.message = "正在合并…";
  ctx.rerender();

  let removed = 0;
  let groupsTouched = 0;
  const errors: string[] = [];
  try {
    for (const g of includedGroups()) {
      const drop = removable(g);
      if (drop.length === 0) continue;
      const accountKeys = drop.map((a) => ({ providerId: a.providerId, uuid: a.uuid }));
      try {
        const updated = await invoke<ManagerSnapshot>("batch_remove_accounts", { accountKeys });
        if (updated?.accounts) ctx.snapshot.accounts = updated.accounts;
        removed += accountKeys.length;
        groupsTouched += 1;
      } catch (err) {
        errors.push(`${g.label}: ${String(err)}`);
      }
    }
    state.message = errors.length
      ? `合并完成（${groupsTouched} 组，删除 ${removed} 个），失败 ${errors.length} 项：${errors
          .slice(0, 3)
          .join("; ")}`
      : `合并完成：${groupsTouched} 组，删除 ${removed} 个重复账号`;
    // 合并后按最新快照重扫，避免残留已删 key / 重复点击重复 invoke
    adoptScanGroups(scanDuplicates(ctx.snapshot.accounts ?? [], providerNameMap(ctx.snapshot)));
  } finally {
    state.busy = false;
    state.confirmApply = false;
    ctx.rerender();
  }
}

function doTzScan(ctx: DesktopExtensionContext): void {
  const accounts = pickMissingTimezone(ctx.snapshot.accounts ?? []);
  state.tzCandidates = accounts.map((a) => ({
    key: accountKeyOf(a),
    providerId: a.providerId,
    uuid: a.uuid,
    alias: a.alias,
  }));
  state.tzResults.clear();
  state.tzScanned = true;
  state.tzConfirm = false;
  state.tzMessage = state.tzCandidates.length
    ? `扫描完成：${state.tzCandidates.length} 个账号缺时区（已配置代理）`
    : "扫描完成：没有缺时区的代理账号";
  ctx.rerender();
}

async function applyTz(ctx: DesktopExtensionContext): Promise<void> {
  if (state.tzBusy) return;
  state.tzBusy = true;
  state.tzMessage = "正在按出口 IP 补时区…";
  ctx.rerender();

  let ok = 0;
  const fails: string[] = [];
  try {
    for (const cand of state.tzCandidates) {
      const account = (ctx.snapshot.accounts ?? []).find(
        (a) => a.providerId === cand.providerId && a.uuid === cand.uuid
      );
      if (!account) continue;
      // 复查：扫描后用户可能已手工设过时区 → 绝不覆盖
      if ((account.timezone ?? "").trim()) continue;

      const put = (r: TzResult) => {
        state.tzResults.set(cand.key, r);
        ctx.rerender();
      };
      const base = {
        key: cand.key,
        providerId: cand.providerId,
        uuid: cand.uuid,
        alias: cand.alias,
      };

      put({ ...base, status: "pending", message: "测出口 IP…" });
      try {
        const probe = await invoke<ProxyTestResult>("test_account_proxy", {
          providerId: account.providerId,
          proxyUrl: (account.proxyUrl ?? "").trim(),
          accountUuid: account.uuid,
          proxyPoolId: account.proxyPoolId ?? null,
          proxyPoolNodeId: account.proxyPoolNodeId ?? null,
          proxyViaRelay: account.proxyViaRelay ?? false,
          proxyRelayUrl: account.proxyRelayUrl ?? null,
          proxySkipSystemProxy: account.proxySkipSystemProxy ?? false,
        });
        if (!probe?.ok) throw new Error(probe?.message || "代理测试失败");
        const ip = (probe.exitIp ?? "").trim();
        if (!ip) throw new Error("未拿到出口 IP");

        put({
          ...base,
          status: "pending",
          exitIp: ip,
          message: `出口 ${ip}${probe.exitLocation ? " · " + probe.exitLocation : ""}，查时区…`,
        });

        const lookup = await resolveTimezoneByIp(ip);
        if (!lookup.ok || !lookup.timezone) throw new Error(lookup.message);

        const updated = await invoke<ManagerSnapshot>("rename_account", {
          providerId: account.providerId,
          uuid: account.uuid,
          // alias 传空串：Rust 侧 !alias.is_empty() 才改别名，空串既不动别名也不会关掉 auto_alias
          alias: "",
          timezone: lookup.timezone,
          proxyUrl: null,
          proxyPoolId: null,
          proxyPoolNodeId: null,
          proxyViaRelay: null,
          proxyRelayUrl: null,
          proxySkipSystemProxy: null,
          groupName: null,
        });
        if (updated?.accounts) ctx.snapshot.accounts = updated.accounts;

        ok += 1;
        put({
          ...base,
          status: "ok",
          exitIp: ip,
          timezone: lookup.timezone,
          message: `已设为 ${lookup.timezone}`,
        });
      } catch (err) {
        fails.push(`${cand.alias || cand.uuid}: ${String(err)}`);
        put({ ...base, status: "fail", message: String(err) });
      }
    }
    state.tzMessage = `补时区完成：成功 ${ok} 个${
      fails.length ? `，失败 ${fails.length} 个（${fails.slice(0, 3).join("; ")}）` : ""
    }`;
  } finally {
    state.tzBusy = false;
    state.tzConfirm = false;
    ctx.rerender();
  }
}

/** 候选里「快照上时区仍为空」的账号（已经写成功的会从这里消失） */
function remainingTzCandidates(ctx: DesktopExtensionContext) {
  const accounts = ctx.snapshot.accounts ?? [];
  return state.tzCandidates.filter((c) => {
    const a = accounts.find((x) => x.providerId === c.providerId && x.uuid === c.uuid);
    return !!a && !(a.timezone ?? "").trim();
  });
}

function renderTzSection(ctx: DesktopExtensionContext): string {
  const esc = ctx.escapeHtml;
  const sum = summarizeTz([...state.tzResults.values()]);
  const remaining = remainingTzCandidates(ctx);
  const btn = (action: string, text: string, primary = false) =>
    `<button data-cmd-action="${action}" ${state.tzBusy ? "disabled" : ""}
       style="padding:6px 12px;border-radius:8px;border:1px solid ${
         primary ? "#2563eb" : "rgba(127,127,127,.35)"
       };background:${primary ? "rgba(37,99,235,.12)" : "transparent"};cursor:pointer;font-size:13px;">${esc(
      text
    )}</button>`;

  const rows = state.tzCandidates
    .map((c) => {
      const r = state.tzResults.get(c.key);
      const status = r ? (r.status === "ok" ? "✅ " : r.status === "fail" ? "❌ " : "⏳ ") : "";
      return `
        <tr style="border-top:1px solid rgba(127,127,127,.18);">
          <td style="padding:6px 8px;">${esc(c.alias || "-")}</td>
          <td style="padding:6px 8px;font-family:ui-monospace,Consolas,monospace;font-size:11px;opacity:.7;">${esc(
            c.uuid.slice(0, 8)
          )}…</td>
          <td style="padding:6px 8px;">${esc(r?.exitIp ?? "-")}</td>
          <td style="padding:6px 8px;">${esc(r?.timezone ?? "-")}</td>
          <td style="padding:6px 8px;">${esc(status + (r?.message ?? "待处理"))}</td>
        </tr>`;
    })
    .join("");

  return `
    <section style="margin-top:18px;border-top:1px solid rgba(127,127,127,.25);padding-top:14px;">
      <h2 style="margin:0 0 4px;font-size:17px;">本地增强 · 出口 IP 自动时区</h2>
      <p style="margin:0 0 12px;opacity:.75;">找出「配了代理但没设时区」的账号，用其代理测出口 IP，再按 IP 归属地写入 IANA 时区（只补空时区，不覆盖已有值；写入需点两次确认）。<br/>
      出口 IP 会明文发往 <code>https://ipinfo.io/&lt;ip&gt;/json</code> 查归属地（仅 IP，不带任何账号信息）。</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
        ${btn("local:tz-scan", state.tzScanned ? "重新扫描缺时区账号" : "扫描缺时区账号", true)}
        ${
          remaining.length
            ? btn(
                "local:tz-apply",
                state.tzBusy
                  ? "正在补时区…"
                  : state.tzConfirm
                    ? `再点一次确认：写入 ${remaining.length} 个账号时区`
                    : `按出口 IP 补时区（${remaining.length} 个）`
              )
            : ""
        }
        ${state.tzScanned ? btn("local:tz-reset", "清除结果") : ""}
      </div>
      ${
        state.tzMessage
          ? `<div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.12);">${esc(
              state.tzMessage
            )}</div>`
          : ""
      }
      ${
        state.tzCandidates.length
          ? `<div style="margin-bottom:6px;font-size:12px;opacity:.7;">共 ${state.tzCandidates.length} 个候选 · 成功 ${sum.ok} · 失败 ${sum.fail} · 待补 ${remaining.length}</div>
             <table style="width:100%;border-collapse:collapse;font-size:12px;">
               <thead>
                 <tr style="text-align:left;opacity:.65;">
                   <th style="padding:4px 8px;font-weight:500;">别名</th>
                   <th style="padding:4px 8px;font-weight:500;">UUID</th>
                   <th style="padding:4px 8px;font-weight:500;">出口 IP</th>
                   <th style="padding:4px 8px;font-weight:500;">时区</th>
                   <th style="padding:4px 8px;font-weight:500;">状态</th>
                 </tr>
               </thead>
               <tbody>${rows}</tbody>
             </table>`
          : state.tzScanned
            ? `<div style="opacity:.75;">没有「已配代理但缺时区」的账号</div>`
            : ""
      }
    </section>`;
}

// ---------------- F3 代理池可观测 ----------------

let lastPoolCtx: DesktopExtensionContext | null = null;
let poolTimer: ReturnType<typeof setInterval> | null = null;

function ensurePoolTimer(): void {
  if (poolTimer != null) return;
  if (typeof window === "undefined" || typeof document === "undefined") return;
  poolTimer = setInterval(() => {
    if (!state.poolAuto || state.poolBusy) return;
    if (state.poolActiveTab !== POOL_TAB_ID) return; // 不在池观测页 → 暂停
    if (document.visibilityState !== "visible") return; // 窗口不可见 → 暂停
    if (Date.now() - state.poolLastRunMs < state.poolIntervalMs) return;
    const ctx = lastPoolCtx;
    if (!ctx) return;
    void runPoolTests(ctx);
  }, 30_000);
  // Node 下跑离线测试时不要因为定时器挂住进程（浏览器里无 unref，忽略即可）
  (poolTimer as unknown as { unref?: () => void })?.unref?.();
}

async function runPoolTests(ctx: DesktopExtensionContext): Promise<void> {
  if (state.poolBusy) return;
  const pools = ctx.snapshot.proxyPools ?? [];
  if (!pools.length) {
    state.poolLastRunMs = Date.now();
    state.poolMessage = "还没有代理池";
    ctx.rerender();
    return;
  }
  state.poolBusy = true;
  state.poolMessage = "正在测活…";
  ctx.rerender();

  const fails: string[] = [];
  let tested = 0;
  let unmatched = 0;
  try {
    for (const pool of pools) {
      const nodes = listPoolNodes(pool);
      if (!nodes.length) continue;
      const rawProxies = nodes.filter((n) => !n.isSubscription).map((n) => n.proxy);
      const subNodes = (pool.subscriptionNodes ?? []).filter((n) => n.enabled);
      try {
        const res = await invoke<PoolTestResult[]>("test_proxy_pool", {
          providerId: "generic",
          rawProxies,
          subscriptionNodes: subNodes.length ? subNodes : null,
          bypassTun: pool.bypassTun ?? true,
          enableIpv6: null,
        });
        const attributed = attributePoolResults(pool.id, nodes, res ?? [], Date.now());
        for (const item of attributed.statuses) {
          state.poolStatus.set(item.key, item.status);
        }
        tested += attributed.statuses.length;
        unmatched += attributed.unmatched;
      } catch (err) {
        fails.push(`${pool.name || pool.id}: ${String(err)}`);
      }
    }
    state.poolLastRunMs = Date.now();
    state.poolMessage =
      `测活完成：${tested} 个节点` +
      (unmatched ? `（另有 ${unmatched} 条结果无法对应到节点）` : "") +
      (fails.length ? `，失败池 ${fails.length} 个（${fails.slice(0, 3).join("; ")}）` : "");
  } finally {
    state.poolBusy = false;
    ctx.rerender();
  }
}

function renderPoolCard(ctx: DesktopExtensionContext, pool: ProxyPool): string {
  const esc = ctx.escapeHtml;
  const nodes = listPoolNodes(pool);
  const sum = summarizePool(pool.id, nodes, state.poolStatus);
  const bound = accountsBoundToPool(ctx.snapshot.accounts ?? [], pool.id);

  const rows = nodes
    .map((n) => {
      const st = state.poolStatus.get(statusKey(pool.id, n.key));
      const boundCount = n.nodeId
        ? accountsBoundToNode(ctx.snapshot.accounts ?? [], pool.id, n.nodeId).length
        : 0;
      const color = !st ? "rgba(127,127,127,.7)" : st.ok ? "#16a34a" : "#dc2626";
      const label = !st ? "未测" : st.ok ? "正常" : "失效";
      const tip = st?.message ? ` title="${esc(st.message)}"` : "";
      return `
        <tr style="border-top:1px solid rgba(127,127,127,.18);color:${color};">
          <td style="padding:6px 8px;max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"${tip}>${esc(
            n.label
          )}</td>
          <td style="padding:6px 8px;">${n.isSubscription ? "订阅节点" : "手填代理"}</td>
          <td style="padding:6px 8px;">${n.nodeId ? boundCount : "-"}</td>
          <td style="padding:6px 8px;">${esc(formatLatency(st?.latencyMs))}</td>
          <td style="padding:6px 8px;">${esc(label)}${st && !st.ok && st.message ? "：" + esc(st.message) : ""}</td>
          <td style="padding:6px 8px;">${esc(formatClock(st?.checkedAtMs))}</td>
        </tr>`;
    })
    .join("");

  return `
    <section style="border:1px solid rgba(127,127,127,.25);border-radius:10px;padding:10px 12px;margin-bottom:10px;">
      <header style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
        <strong style="font-size:13px;">${esc(pool.name || pool.id)}</strong>
        <span style="font-size:12px;opacity:.75;">节点 ${sum.total} · 正常 ${sum.ok} · 失效 ${sum.fail} · 未测 ${sum.unknown} · 绑定账号 ${bound.length}</span>
      </header>
      ${
        nodes.length
          ? `<table style="width:100%;border-collapse:collapse;font-size:12px;">
               <thead>
                 <tr style="text-align:left;opacity:.65;">
                   <th style="padding:4px 8px;font-weight:500;">节点</th>
                   <th style="padding:4px 8px;font-weight:500;">来源</th>
                   <th style="padding:4px 8px;font-weight:500;">绑定账号</th>
                   <th style="padding:4px 8px;font-weight:500;">延迟</th>
                   <th style="padding:4px 8px;font-weight:500;">状态</th>
                   <th style="padding:4px 8px;font-weight:500;">最近检测</th>
                 </tr>
               </thead>
               <tbody>${rows}</tbody>
             </table>`
          : `<div style="opacity:.7;">该池没有节点</div>`
      }
    </section>`;
}

function renderPoolStage(ctx: DesktopExtensionContext): string {
  state.poolActiveTab = ctx.activeTab;
  lastPoolCtx = ctx;
  ensurePoolTimer();

  const esc = ctx.escapeHtml;
  const pools = ctx.snapshot.proxyPools ?? [];
  const btn = (action: string, text: string, primary = false) =>
    `<button data-cmd-action="${action}" ${state.poolBusy ? "disabled" : ""}
       style="padding:6px 12px;border-radius:8px;border:1px solid ${
         primary ? "#2563eb" : "rgba(127,127,127,.35)"
       };background:${primary ? "rgba(37,99,235,.12)" : "transparent"};cursor:pointer;font-size:13px;">${esc(
      text
    )}</button>`;

  return `
    <div class="local-pool-stage" style="padding:18px 20px;font-size:13px;">
      <h2 style="margin:0 0 4px;font-size:17px;">本地增强 · 代理池观测</h2>
      <p style="margin:0 0 12px;opacity:.75;">复用官方测速通道（test_proxy_pool）逐池测活，失效节点标红并显示最近失败原因。只读观测，<strong>不自动换 IP</strong>。</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
        ${btn("local:pool-test-all", state.poolBusy ? "正在测活…" : "全部测活", true)}
        ${btn("local:pool-auto", state.poolAuto ? `自动测活：开（每 ${state.poolIntervalMs / 60000} 分钟）` : "自动测活：关（点击开启）")}
        ${btn("local:pool-interval", `自动测活间隔：${state.poolIntervalMs / 60000} 分钟（点击切换）`)}
      </div>
      ${
        state.poolMessage
          ? `<div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.12);">${esc(
              state.poolMessage
            )}</div>`
          : ""
      }
      ${pools.length ? pools.map((p) => renderPoolCard(ctx, p)).join("") : `<div style="opacity:.75;">当前没有代理池</div>`}
    </div>`;
}

function renderGroupCard(ctx: DesktopExtensionContext, group: DupGroup): string {
  const esc = ctx.escapeHtml;
  const keep = keepOf(group);
  const rows = group.accounts
    .map((a) => {
      const isKeep = a.uuid === keep.uuid;
      return `
        <tr style="border-top:1px solid rgba(127,127,127,.18);">
          <td style="padding:6px 8px;">
            <button data-cmd-action="local:keep" data-cmd-payload="${esc(group.key)}::${esc(a.uuid)}"
              style="padding:2px 8px;border-radius:6px;border:1px solid ${isKeep ? "#2563eb" : "rgba(127,127,127,.35)"};background:${isKeep ? "rgba(37,99,235,.12)" : "transparent"};cursor:pointer;font-size:12px;">
              ${isKeep ? "保留" : "设为保留"}
            </button>
          </td>
          <td style="padding:6px 8px;">${esc(a.alias || "-")}</td>
          <td style="padding:6px 8px;">${esc(a.accountEmail || "-")}</td>
          <td style="padding:6px 8px;">${esc(a.groupName || "-")}</td>
          <td style="padding:6px 8px;">${esc(a.timezone || "-")}</td>
          <td style="padding:6px 8px;">${esc(poolLabel(ctx, a.proxyPoolId))}</td>
          <td style="padding:6px 8px;">${esc(a.quotaText || "-")}</td>
          <td style="padding:6px 8px;">${esc(formatTime(a.createdAtMs))}</td>
          <td style="padding:6px 8px;font-family:ui-monospace,Consolas,monospace;font-size:11px;opacity:.7;">${esc(
            a.uuid.slice(0, 8)
          )}…</td>
        </tr>`;
    })
    .join("");

  const included = groupIncluded(group);
  const toggle =
    group.strength === "strong"
      ? `<span style="font-size:12px;opacity:.6;">同 UUID，无需合并</span>`
      : `<button data-cmd-action="local:toggle-group" data-cmd-payload="${esc(group.key)}"
           style="padding:2px 8px;border-radius:6px;border:1px solid ${
             included ? "#dc2626" : "#2563eb"
           };background:${included ? "rgba(220,38,38,.10)" : "rgba(37,99,235,.10)"};cursor:pointer;font-size:12px;">
           ${included ? "参与合并（点击排除）" : "不参与合并（点击加入）"}
         </button>`;

  return `
    <section style="border:1px solid rgba(127,127,127,.25);border-radius:10px;padding:10px 12px;margin-bottom:10px;">
      <header style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
        <strong style="font-size:13px;">${esc(group.providerName)} · ${esc(group.label)}</strong>
        <span style="display:flex;align-items:center;gap:8px;">
          <span style="font-size:12px;opacity:.7;">${esc(STRENGTH_LABEL[group.strength])} · ${group.accounts.length} 个账号</span>
          ${toggle}
        </span>
      </header>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="text-align:left;opacity:.65;">
            <th style="padding:4px 8px;font-weight:500;">保留</th>
            <th style="padding:4px 8px;font-weight:500;">别名</th>
            <th style="padding:4px 8px;font-weight:500;">邮箱</th>
            <th style="padding:4px 8px;font-weight:500;">分组</th>
            <th style="padding:4px 8px;font-weight:500;">时区</th>
            <th style="padding:4px 8px;font-weight:500;">代理池</th>
            <th style="padding:4px 8px;font-weight:500;">额度</th>
            <th style="padding:4px 8px;font-weight:500;">创建时间</th>
            <th style="padding:4px 8px;font-weight:500;">UUID</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
}

function renderStage(ctx: DesktopExtensionContext): string {
  state.poolActiveTab = ctx.activeTab; // 切回「增强」tab 时让自动测活暂停
  const esc = ctx.escapeHtml;
  const total = ctx.snapshot.accounts?.length ?? 0;
  const dupCount = state.groups.length;
  const inc = includedGroups();
  const removableCount = inc.reduce((n, g) => n + removable(g).length, 0);
  const btn = (action: string, text: string, primary = false) =>
    `<button data-cmd-action="${action}" ${state.busy ? "disabled" : ""}
       style="padding:6px 12px;border-radius:8px;border:1px solid ${
         primary ? "#2563eb" : "rgba(127,127,127,.35)"
       };background:${primary ? "rgba(37,99,235,.12)" : "transparent"};cursor:pointer;font-size:13px;">${esc(
      text
    )}</button>`;

  return `
    <div class="local-enhance-stage" style="padding:18px 20px;font-size:13px;">
      <h2 style="margin:0 0 4px;font-size:17px;">本地增强 · 账号整理</h2>
      <p style="margin:0 0 12px;opacity:.75;">当前账号 ${total} 个。按「同 UUID → 同邮箱 → 同别名」三级扫描重复项，确认后再合并（删除多余账号，保留选中的那个）。<br/>
      弱判据（同别名）默认<strong>不参与</strong>合并，需在下方逐组点「参与合并」；<strong>合并不可撤销</strong>，动手前请先在应用内「导出加密备份（.maam）」。</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
        ${btn("local:scan", state.scanned ? "重新扫描" : "扫描重复账号", true)}
        ${btn("local:export", "导出 CSV 报告")}
        ${
          state.scanned && removableCount > 0
            ? state.confirmApply
              ? btn("local:apply", `再点一次确认：删除 ${removableCount} 个重复账号`)
              : btn("local:apply", `合并重复账号（将删除 ${removableCount} 个）`)
            : ""
        }
        ${state.scanned ? btn("local:reset", "清除结果") : ""}
      </div>
      ${
        state.message
          ? `<div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.12);">${esc(
              state.message
            )}</div>`
          : ""
      }
      ${
        state.scanned && dupCount === 0
          ? `<div style="opacity:.75;">没有重复账号 🎉</div>`
          : state.groups.length
            ? `<div style="margin-bottom:6px;font-size:12px;opacity:.7;">已勾选参与合并 ${inc.length} / ${state.groups.filter((g) => g.strength !== "strong").length} 组，将删除 ${removableCount} 个账号</div>` +
              state.groups.map((g) => renderGroupCard(ctx, g)).join("")
            : ""
      }
      ${renderTzSection(ctx)}
    </div>`;
}

const enhanceTab: DesktopExtensionTab = {
  id: ENHANCE_TAB_ID,
  label: () => "增强",
  railLabel: () => "增强",
  searchPlaceholder: () => "搜索本地增强",
  plusTitle: () => "本地增强",
  fullWidthStage: true,
  // 必须为 true：否则切到本 tab 后原生账号 webview 仍浮在 stage 上方，把我们的界面盖住（实测 2026-12-26）
  hidesNativeWebview: true,
  renderList(ctx: DesktopExtensionContext): string {
    const total = ctx.snapshot.accounts?.length ?? 0;
    return `
      <div class="local-enhance-list" style="padding:12px 14px;font-size:13px;opacity:.8;">
        本地增强 · 账号整理<br/>
        账号 ${total} · 疑似重复 ${state.groups.length} 组
      </div>
    `;
  },
  renderStage,
  onPlusClick(): void {},
  onDeselect(): void {
    // 离开 tab 即解除「已上膛」的确认态，避免回来一点就执行
    state.confirmApply = false;
    state.tzConfirm = false;
  },
};

const poolTab: DesktopExtensionTab = {
  id: POOL_TAB_ID,
  label: () => "池观测",
  railLabel: () => "池观测",
  searchPlaceholder: () => "搜索代理池节点",
  plusTitle: () => "代理池观测",
  fullWidthStage: true,
  // 同 enhanceTab：不隐藏原生 webview 的话，stage 会被账号 webview 盖住
  hidesNativeWebview: true,
  renderList(ctx: DesktopExtensionContext): string {
    const pools = ctx.snapshot.proxyPools ?? [];
    const lines = pools
      .map((p) => {
        const nodes = listPoolNodes(p);
        const sum = summarizePool(p.id, nodes, state.poolStatus);
        return `${ctx.escapeHtml(p.name || p.id)} · 节点 ${sum.total} · 正常 ${sum.ok} · 失效 ${sum.fail}`;
      })
      .join("<br/>");
    return `
      <div class="local-pool-list" style="padding:12px 14px;font-size:13px;opacity:.8;">
        本地增强 · 代理池观测<br/>
        ${pools.length ? lines : "当前没有代理池"}
      </div>
    `;
  },
  renderStage: renderPoolStage,
  onPlusClick(): void {},
  onDeselect(): void {
    state.poolActiveTab = ""; // 离开「池观测」→ 定时测活暂停
  },
};

const extension: DesktopExtension = {
  id: "local-enhance",
  desktopTabs: [enhanceTab, poolTab],
  commandPaletteItems(_ctx: DesktopExtensionContext, query: string): DesktopExtensionCommandItem[] {
    const q = query.trim().toLowerCase();
    const items: DesktopExtensionCommandItem[] = [
      { label: "本地增强：扫描重复账号", tag: "增强", action: "local:scan" },
      { label: "本地增强：导出重复账号 CSV", tag: "增强", action: "local:export" },
      { label: "本地增强：扫描缺时区账号", tag: "增强", action: "local:tz-scan" },
      { label: "本地增强：按出口 IP 补时区", tag: "增强", action: "local:tz-apply" },
      { label: "本地增强：代理池全部测活", tag: "池观测", action: "local:pool-test-all" },
      { label: "本地增强：切换代理池自动测活", tag: "池观测", action: "local:pool-auto" },
      { label: "本地增强：切换自动测活间隔", tag: "池观测", action: "local:pool-interval" },
    ];
    return items.filter((item) => !q || item.label.toLowerCase().includes(q));
  },
  async handleCommandAction(
    action: string,
    payload: string,
    ctx: DesktopExtensionContext
  ): Promise<boolean> {
    if (!action.startsWith("local:")) return false;
    switch (action) {
      case "local:scan":
        doScan(ctx);
        return true;
      case "local:export":
        exportCsv(ctx);
        return true;
      case "local:keep": {
        const sep = payload.lastIndexOf("::");
        if (sep > 0) {
          const key = payload.slice(0, sep);
          const uuid = payload.slice(sep + 2);
          state.keep.set(key, uuid);
          state.confirmApply = false;
          ctx.rerender();
        }
        return true;
      }
      case "local:toggle-group": {
        const g = state.groups.find((x) => x.key === payload);
        if (g) {
          state.mergeInclude.set(g.key, !groupIncluded(g));
          state.confirmApply = false;
          ctx.rerender();
        }
        return true;
      }
      case "local:apply":
        if (!state.confirmApply) {
          state.confirmApply = true;
          ctx.rerender();
          return true;
        }
        await applyMerge(ctx);
        return true;
      case "local:reset":
        state.groups = [];
        state.keep.clear();
        state.mergeInclude.clear();
        state.scanned = false;
        state.confirmApply = false;
        state.message = "";
        ctx.rerender();
        return true;
      case "local:tz-scan":
        doTzScan(ctx);
        return true;
      case "local:tz-apply":
        if (!remainingTzCandidates(ctx).length) return true;
        if (!state.tzConfirm) {
          state.tzConfirm = true;
          ctx.rerender();
          return true;
        }
        await applyTz(ctx);
        return true;
      case "local:pool-test-all":
        if (!state.poolBusy) await runPoolTests(ctx);
        return true;
      case "local:pool-auto":
        state.poolAuto = !state.poolAuto;
        ctx.rerender();
        return true;
      case "local:pool-interval": {
        const cur = Math.round(state.poolIntervalMs / 60000);
        const idx = POOL_INTERVAL_OPTIONS_MIN.indexOf(cur);
        const next = POOL_INTERVAL_OPTIONS_MIN[(idx + 1) % POOL_INTERVAL_OPTIONS_MIN.length];
        state.poolIntervalMs = next * 60 * 1000;
        savePoolIntervalMs(state.poolIntervalMs);
        state.poolMessage = `自动测活间隔已设为每 ${next} 分钟`;
        ctx.rerender();
        return true;
      }
      case "local:tz-reset":
        state.tzCandidates = [];
        state.tzResults.clear();
        state.tzScanned = false;
        state.tzMessage = "";
        state.tzConfirm = false;
        ctx.rerender();
        return true;
      default:
        return false;
    }
  },
};

export default extension;
