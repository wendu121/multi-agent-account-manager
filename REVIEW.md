# REVIEW.md — local-enhance 独立审议

**结论（第 9 轮）：PASS** — 第 9 轮 delta（`VERIFICATION.md` 新增「M9 真实上游同步」一节，docs-only，+25 行）已逐条实测核实：上游 `f06b40e..1e1f28c` 11 提交 / 58 files +11903−1101；5 个本地提交重放到 `1e1f28c` 之上、reflog 无冲突；L2 numstat 24/1·1/1·4/1；净 diff 12 files +2152−3；`if became_authenticated {` 清理块上游未改（守卫 6023 / 调用 6057）；`src/extensions/index.ts` 上游未动；社区版判定链路与代码一致；`npx tsc --noEmit` 退出码 0；离线断言 124/124 PASS；`cargo test --lib` 247 passed。无阻断项，仅 2 条上游提交旁白性描述不准（`v0.9.17` tag 实不存在、CI 提交数为 6 非 9，建议项 S1/S2）。第 4 轮 PASS 记录保留在下方。

> 第 3 轮结论 **PASS**（4 条小改逐条核实、`tsc` 0、断言 113/113、`cf.py` 十项对照一致）；第 2 轮 **PASS**（已解决第 1 轮阻断 B1）；第 1 轮 **BLOCK**（阻断 B1：F1 弱判据组默认参与删除、无组级开关）。前几轮记录原样保留在下方，作为处置对照。

---

# 第 1 轮记录（结论：BLOCK）

阻断项只有 1 条（F1 删除路径缺「按组勾选/排除」且无备份提示，属不可逆数据操作，违反设计 §5 F1-2 / §5 F1-6）；其余为建议与吹毛求疵，不阻断。

---

## 1. 审议范围

- 仓库：`E:/第二电脑/account diedao/multi-agent-account-manager`，分支 `local-enhance`，基线 `f06b40e`
- 审议对象（`git status --short` 暂存区 8 个文件 + 1 个未跟踪文件）：

| 文件 | 状态 | 说明 |
|---|---|---|
| `src/extensions/local/index.ts` (772 行) | A | 扩展本体（F1/F2/F3 + 两个 tab） |
| `src/extensions/local/dedupe.ts` (106) | A | 去重纯逻辑 |
| `src/extensions/local/timezone.ts` (87) | A | IP→时区纯逻辑 + 校验 |
| `src/extensions/local/poolwatch.ts` (135) | A | 池观测纯逻辑 + 脱敏 |
| `src/extensions/local/csv.ts` (27) | A | CSV 导出 |
| `.gitignore` | M | 放行 `src/extensions/local/` |
| `src/extensions/index.ts` | M | `LOCAL_ONLY_EXTENSION_IDS` + `hasProExtensions()` |
| `src-tauri/tauri.conf.json` | M | CSP `connect-src` 加 `https://ipinfo.io` |
| `VERIFICATION.md` | ?? 未跟踪 | 验证记录 + 对照实验 |

- 对照设计文档：`E:/第二电脑/account diedao/DESIGN-local-enhance.md` v1.1（`index.ts` 头部自述「设计见工作区 DESIGN-local-enhance.md v1.1」，故以其为规格）

## 2. 实际执行的命令与结果

| 命令 | 结果 |
|---|---|
| `git diff --cached --stat` | 8 files changed, 1134 insertions(+), 2 deletions(-)；核心文件仅 `.gitignore`(2) / `src/extensions/index.ts`(5) / `src-tauri/tauri.conf.json`(1) |
| `git diff --cached --name-only -- src-tauri/src` | 空 → **Rust 零改动**，确认 |
| `npx tsc --noEmit` | 退出码 0，无输出（通过） |
| `node .workbuddy/tests/local-enhance.test.mjs` | `==== 84/84 PASS ====`，退出码 0 |
| `python .workbuddy/tools/cf.py`（自行复跑对照实验） | A 83/84（`poolTab.hidesNativeWebview = true` 红）；B 83/84（`providerId=generic` 红）；C 82/84（两条打码断言红）；D 82/84（两条 statusKey 断言红）；还原后 84/84 绿 —— **与 VERIFICATION.md 记录逐条一致** |
| `git check-ignore -v src/extensions/local/index.ts src/extensions/local/newfile.ts` | 退出码 1、无输出 → 反忽略生效，新文件不会被 `.gitignore` 吞掉 |
| `git diff --name-only`（cf.py 后） | 空 → 脚本已把工作区原样还原，无残留改动 |

### 逐项核查结论

1. **L2 预算**：核心文件改动 = 3（`.gitignore` / `src/extensions/index.ts` / `src-tauri/tauri.conf.json`），**≤ 3 合规**；每文件 diff 1–5 行 ≤ 30；Rust 零改动。`// [local]` 标记：`index.ts`、`.gitignore` 有；`tauri.conf.json` 是 JSON 无法写注释（可接受）。
2. **XSS**：`ctx.escapeHtml` 实测为 `src/i18n.ts:35` 的 `escapeHtml`（转义 `& < > " '`，含双引号），由 `buildDesktopExtensionContext` 注入。全文逐行核对 `index.ts` 的模板插值：所有来自 snapshot / invoke / fetch 的字段（`alias`、`accountEmail`、`groupName`、`uuid`、`pool.name`、节点 `label`、`st.message`、`exitIp`、`timezone`、`state.message` 内的 `String(err)`）**均经过 `esc()`**；`data-cmd-payload="${esc(group.key)}::${esc(a.uuid)}"`、`title="${esc(st.message)}"` 亦在转义范围内；未转义的插值只剩常量、数字、颜色值。**未发现 XSS 注入点**。
3. **`batch_remove_accounts`**：两次点击确认（首次 `confirmApply=true` 仅改按钮文案并 `rerender`，二次才 `invoke`；测试第 131–132 行断言「第一次点未调用 invoke」通过）。**确认机制存在**。但见阻断项。
4. **`rename_account`**：`index.ts:278-290` 只传 `timezone`，`proxyUrl/proxyPoolId/proxyPoolNodeId/proxyViaRelay/proxyRelayUrl/proxySkipSystemProxy/groupName` 全为 `null`，参数名与 `src-tauri/src/lib.rs:131` 签名逐一对齐（camelCase→snake_case）。核对 `accounts_proxy.rs:829 update_account_settings`：`Option::None` 分支均走「不修改」路径（`raw_proxy_pool_id` 为 None 且 `proxy_update` 为 None 时不动 `proxy_url`；`proxy_via_relay` 为 None 且非池/非直连时不动），**不会误清代理配置**。唯一副作用见「建议 2」。
5. **`test_proxy_pool` / `test_account_proxy` 参数**：`providerId / rawProxies / subscriptionNodes / bypassTun / enableIpv6` ↔ Rust `provider_id / raw_proxies / subscription_nodes / bypass_tun / enable_ipv6`；`providerId / proxyUrl / accountUuid / proxyPoolId / proxyPoolNodeId / proxyViaRelay / proxyRelayUrl / proxySkipSystemProxy` ↔ Rust 同名 snake_case。`AccountKey`（`storage.rs:912`）与 `SubscriptionNode`（`storage.rs:953`）均 `#[serde(rename_all = "camelCase")]`，前端传 `{providerId, uuid}` 与 camelCase 节点对象可被反序列化；`ProxyPoolNodeTestResult`（`session_manager/mod.rs:195`）也是 camelCase，与 `poolwatch.PoolTestResult` 对齐。`providerId: "generic"` 在 `accounts_proxy.rs:1591` 有显式分支（回落 `muse` + 无 target_url），**非无效值**。四个命令均在 `src-tauri/capabilities/manager.json` 白名单内（`allow-rename-account` / `allow-batch-remove-accounts` / `allow-test-account-proxy` / `allow-test-proxy-pool`），webview label 校验为 `manager`，扩展渲染在 manager webview 内，一致。
6. **代理凭据打码**：`poolwatch.maskProxy` 用 `//([^:@/]+):([^@/]+)@` → `//***:***@`，覆盖 `user:pass@` 形式；UI 表格用 `esc(n.label)`，`st.message` 走 Rust 侧文案（实测为「节点不可用: …」「连接被重置」，不含 URL）。**但**见「建议 4」（vless 类 UUID 链接与 CSV 导出未脱敏）。
7. **时区校验一致性**：`timezone.ts:isValidIanaTimezone` 与 `platform.rs:236 parse_account_timezone` 规则逐条相同（≤64、字符集、UTC/GMT 特判、必须含 `/`、禁止首尾 `/`、`//`、`..`）。
8. **对照实验真实性**：脚本可复跑、4 条回退全部产生预期变红断言、还原后 84/84，**非事后编造**。

---

## 3. 发现的问题

### 阻断（必须修）

**B1. F1 合并路径没有「按组勾选 / 排除某组」的能力，弱判据（同别名）组与强/中判据组一并被删除；执行前也没有设计要求的备份提示。**

- 位置：`src/extensions/local/index.ts:175-208`（`applyMerge`）、`:544-589`（`renderGroupCard`）、`:612-618`（合并按钮）
- 事实：`applyMerge` 遍历 `state.groups` 全量执行，`for (const g of state.groups) { if (g.strength === "strong") continue; ... batch_remove_accounts }`。UI 只允许对每组「设为保留」，**没有任何跳过/排除某组的开关**——用户一旦点确认，所有组的多余账号都会被删。
- 与设计冲突：设计 §5 F1-2 明确「键 C（弱）：同 providerId + alias 相同 → **仅提示，必须人工勾选**」；§5 F1-6「操作前提示先 `export_sync_bundle` 导出 `.maam` 备份」。实现两条都没有。
- 风险：`alias` 是用户可自由填写的字段，多个不同账号共用一个别名（例如都叫「claude」）会被归入 weak 组，默认保留最早创建者、其余全删；`batch_remove_accounts` 会同时清 cookie 缓存、cue/hark/dot 会话与 profile 目录（`accounts_proxy.rs:2921+`），应用内不可撤销；且 snapshot 无 cookie 字段（设计 §3 实测基线），删掉即丢登录态。
- 必须修：①弱判据组默认不参与删除，或给每个组一个「参与合并」勾选（默认 weak=off），`applyMerge` 只处理被勾选的组；②执行前至少弹一次「先导出 `.maam` 备份」的显式确认（或直接调 `export_sync_bundle` 生成一份再删）。

### 建议

1. **F2 写时区只有单次点击，没有二次确认**（`index.ts:749-751` `local:tz-apply` 直接 `applyTz`）。删除有二次确认、写时区没有，与本次核查项不符；且 `applyTz` 用的是 `tz-scan` 时的候选快照，循环内只按 `providerId+uuid` 重新找账号，**不复查 `account.timezone` 是否仍为空**（`index.ts:236-239`）——扫描后用户手动设了时区，再点「补时区」会被覆盖，与 UI 文案「只补空时区，不覆盖已有值」不符。建议加一次确认 + 写入前 `if (account.timezone && account.timezone.trim()) continue;`。
2. **`rename_account` 的 `alias` 传参会把 `auto_alias` 置 false**：`index.ts:281` 传 `alias: account.alias ?? ""`，Rust `update_account_settings:868-874` 在 `alias` 非空时无条件 `updated.auto_alias = false`。即「补时区」会顺带关掉账号的自动别名标记。传 `alias: ""` 即可（Rust 侧 `alias.is_empty() && raw_timezone.is_none()` 才报错，`timezone` 有值时允许空 alias，且空 alias 不进入该分支），不动 alias/auto_alias。
3. **`applyMerge` 丢弃 `batch_remove_accounts` 返回值，合并后状态不刷新**：`index.ts:191` `await invoke<ManagerSnapshot>(...)` 未接返回值，`state.groups` 与 `ctx.snapshot.accounts` 都不更新（对比 `applyTz:291` 至少回写了 `accounts`）。后果：列表仍显示已删账号与「疑似重复 N 组」；再点一次合并会重复 `invoke` 已删 key，Rust 返回 `Err("未找到匹配的账号记录")`（`accounts_proxy.rs:2971`），界面变成「合并完成（0 组…）失败 N 项」。建议照 `applyTz` 回写 `ctx.snapshot.accounts` 并重新 `doScan`（或清空 groups）。
4. **凭据脱敏只覆盖 `user:pass@` 一种形式，且 CSV 导出完全不打码**：
   - `poolwatch.maskProxy` 对 `vless://<uuid>@host:port?...`、`socks5://user@host`、`?password=xxx`/`?token=xxx` 这类不匹配正则，节点 `label` 会原样显示 UUID/口令（`listPoolNodes:47`）。
   - `exportCsv:164` 直接写 `a.proxyUrl ?? ""`，把 `user:pass@` 原文明文写进 CSV 文件——UI 打码、导出不打码，前后不一致。
   - 建议：`maskProxy` 额外处理「userinfo 无冒号」与 query 中的 `password/token/uuid`；CSV 的 `proxyUrl` 列改用 `maskProxy`。
5. **F3 自动测活首次会在无点击的情况下触发**：`state.poolLastRunMs` 初始 0（`index.ts:89`），定时器 30s 一跳，`Date.now() - 0 < 300000` 为假 → 打开「池观测」tab 后最多 30 秒就会对全部池全量测活（50 节点规模即 50 次探测），而 UI 只说「自动测活：开（每 5 分钟）」。建议首次渲染时把 `poolLastRunMs = Date.now()` 初始化为当前时间，首次自动测活落在 5 分钟后。
6. **F3 手填节点的状态键在「端口范围 / 模板 / 手工 singbox 链接」下必然对不上**：`mapResultsToStatuses:87` 用 `raw:${r.proxy}`，而 `listPoolNodes:47` 用原始整行 `raw:${t}`。Rust `test_proxy_pool` 会先把 raw 行经 `expand_proxy_pool_entries`（`session_manager/mod.rs:3027`，`host:1080-1085` 会展开成多条）与 `resolve_proxy_url_template`（`platform.rs:711`，含 `{session}` 等占位符会被替换）处理，手工 vless 行则走 `manual:` 分支返回 `node_id=None` + `proxy=label`。这几种情况下状态永远落到「未测」，`tested += nodes.length` 也虚高。建议对 raw 节点按「输入顺序」而非字符串匹配归档（或按 `expand` 前的原始行做 join）。
7. **F2 设计里两条隐私/配置项没落地**：设计 §5 F2-1 要求设置区开关 + IP 服务可配（当前写死 `https://ipinfo.io`），§5 F2-5 要求「出站请求清单写入 README-local」——仓库与工作区都没有 `README-local`。另外出口 IP 会明文发给第三方 ipinfo.io，无任何开关/提示，且 CSP 为此全局放行了 `https://ipinfo.io`（`tauri.conf.json`，对 manager webview 全站生效）。建议至少补一份出站请求说明，并在 UI 上标注会请求 ipinfo。
8. **F1 未按设计做字段合并**：设计 §5 F1-5 要求执行时用 `rename_account`（alias）/`batch_set_account_group`（groupName）把保留项缺的字段补齐，实现只删除、不合并（更安全，但与设计不符，建议在 VERIFICATION 或注释里显式记为「有意收敛」）。

### 吹毛求疵

- `pickDefaultKeep` 排序与设计 §5 F1-3 不一致：设计是「非空字段数最多者，并列取 `createdAtMs` 最早」，实现是先按 `createdAtMs` 最早、再按有无邮箱、再按 alias 长度（`dedupe.ts:82-91`）。
- 差异预览表缺设计 §5 F1-4 要求的 `timezone / proxyPoolId / quotaText` 列（`renderGroupCard` 只有 alias/email/groupName/createdAt/uuid）。
- `hasProExtensions()` 改成白名单排除后，若将来上游 Pro 构建也带 `src/extensions/local/` 扩展，Pro 入口（`gateway` / `进行中任务` / 批量创建等 9 处）会被一起关掉。自用 fork 可接受，但建议用「仅当本地扩展是唯一扩展时排除」之类的判定，减少语义漂移。
- `tauri.conf.json` 是 JSON，无法加设计 §2.2 要求的 `// [local]` 标记；可在 VERIFICATION 的改动面表格里显式注明豁免。
- `csv.ts` 未做 CSV 公式注入防护（`= + - @` 开头字段在 Excel 打开时可能被求值），数据源是本人账号别名/邮箱，风险低。
- 工作区里 200+ 个 `src-tauri/permissions/autogenerated/*.toml` 在 `git status` 显示为 ` M`，但 `git diff --name-only` 为空（纯 CRLF/LF 状态噪声，无内容差异）；提交前注意别被 `git add -A` 卷进去造成无意义 diff。
- `VERIFICATION.md` 目前是未跟踪状态（`?? VERIFICATION.md`），按治理门禁应与代码同批入库。
- 未覆盖项（VERIFICATION 已自陈）：F3 5 分钟自动测活未做长时间实机观察；F2 补时区后不自动重扫候选。

---

## 4. 与 VERIFICATION.md 的一致性核对

| VERIFICATION 声明 | 本次实测 | 结论 |
|---|---|---|
| 84 条离线断言 | `84/84 PASS` | 一致 |
| `npx tsc --noEmit` 通过 | 退出码 0 | 一致 |
| 对照实验 A/B/C/D 分别 83/83/82/82 且还原后 84 | 复跑 `cf.py` 输出完全一致 | 一致，脚本真实 |
| L2 预算 3/3、Rust 零改动 | `git diff --cached` 核实为 3 个核心文件、`src-tauri/src` 空 | 一致 |
| F2 只补空时区、不覆盖已有值 | 扫描阶段成立；执行阶段缺复查（建议 1） | 部分成立 |

---

# 第 2 轮复审（修订后）

**结论：PASS**（不阻断提交；下列建议建议本轮顺手改掉 2 条文案/脚本订正）

修订后的改动面：`git diff --cached --stat` = 10 files changed, 1410 insertions(+), 2 deletions(-)——`.gitignore`(2) / `README-local.md`(28) / `VERIFICATION.md`(67) / `src-tauri/tauri.conf.json`(1) / `src/extensions/index.ts`(5) / `local/csv.ts`(27) / `dedupe.ts`(106) / `index.ts`(860) / `poolwatch.ts`(228) / `timezone.ts`(87)。L2 仍为 3/3（`.gitignore`、`src/extensions/index.ts`、`tauri.conf.json`），Rust 零改动（`git diff --cached --name-only -- src-tauri/src` 空）。

## 5.1 本轮实际执行的命令与真实输出

| 命令 | 实测输出 |
|---|---|
| `git diff --cached --stat` | 10 files changed, 1410 insertions(+), 2 deletions(-)（明细见上） |
| `git diff --name-only` / `--ignore-cr-at-eol` | 均 0 行；`git status --short` 里 200+ 条 ` M src-tauri/permissions/autogenerated/*.toml` 仍是 CRLF 状态噪声，无内容差异（与第 1 轮一致） |
| `npx tsc --noEmit` | 退出码 0，无输出 |
| `node .workbuddy/tests/local-enhance.test.mjs` | `==== 109/109 PASS ====`，退出码 0 |
| `python .workbuddy/tools/cf.py` | A 108/109（1 红）· B 108/109（1 红）· **C `PATTERN NOT FOUND`（未执行）** · D **104/109（5 红）** · E 94/109（15 红）· F 108/109（1 红）· G 106/109（3 红）· H 107/109（2 红）· I 107/109（2 红）· 还原后 109/109；退出码 0 |
| `md5sum -c`（cf.py 后） | 5 个 `local/*.ts` 全部 OK；`git diff --name-only` = 0 → 脚本已原样还原工作区 |

## 5.2 第 1 轮问题处置核实（读代码 + 跑断言，不只看自述）

**B1（阻断）→ 已解决（②仅部分完成，降级为建议 1）**

- `defaultIncluded()`（index.ts:123-125）：`g.strength !== "strong" && g.strength !== "weak"` → 强/弱判据都不默认参与，只有 medium 默认参与。✔
- `mergeInclude` Map + `adoptScanGroups()`（:137-145）：每次扫描按默认值重建 `keep` / `mergeInclude`；`groupIncluded()` 只认 `=== true`，键缺失即不参与（安全默认）；`includedGroups()` 是 `applyMerge` 与统计的唯一入口（:128-134）。✔
- UI：`renderGroupCard`（:623-632）每组一个 `local:toggle-group` 开关，strong 组只显示「同 UUID，无需合并」不给开关；统计行 `已勾选参与合并 N / M 组，将删除 K 个账号`（:702），M 只数非 strong 组；合并按钮只在 `removableCount > 0` 时渲染（:683-687）。✔
- `applyMerge`（:203-238）：只遍历 `includedGroups()`；接住 `batch_remove_accounts` 返回值并回写 `ctx.snapshot.accounts`（`ctx.snapshot` 就是 `buildDesktopExtensionContext` 传入的实时 `snapshot` 对象，main.ts:4112-4114，所以主列表也会刷新）；失败按组收集进 `errors` 不中断；`finally` 里 `busy=false` / `confirmApply=false`；结束后 `adoptScanGroups(scanDuplicates(...))` 重扫，杜绝「重复点合并重复 invoke 已删 key」。✔
- 断言侧：`第一次点合并 未调用 invoke`、`第二次点合并 -> 调用 batch_remove_accounts 2 次`、`删除的是未被保留的 u2 / u3`、`合并后快照账号剩 2 个（u1/u4）`、`合并后不再有参与合并开关` 全绿；对照实验 E（把 `defaultIncluded` 放宽为「非 strong 都参与」）15 条断言变红 → 该判定有真实鉴别力，不是自证。✔
- 残留：设计 §5 F1-6「操作前提示先 `export_sync_bundle` 导出 `.maam` 备份」仍未落地，UI 只写「合并前请先导出 CSV 报告留档」（:678），而 CSV 是重复组清单、**不能恢复账号**，措辞有误导（应用内已有「导出加密备份（.maam）」入口，main.ts:12413）。降级理由：不可逆风险的主路径（弱判据组默认被删、一次点击删全部）已封死，现在删除必须逐组显式勾选 + 两次点击，`export_sync_bundle` 又要求 `passphrase` 参数（lib.rs:2533）不适合静默调用；但文案应指向 `.maam` 而不是 CSV。

**建议 1（F2 二次确认 + 写入前复查）→ 已解决**

- `local:tz-apply`（:831-838）：首点只置 `tzConfirm=true` 并 rerender，二点才 `applyTz`；`doTzScan`(:250)、`applyTz` finally(:345)、`tz-reset`(:851) 都会清 `tzConfirm`。对照实验 I（去掉确认）→ 2 条断言红。✔
- `applyTz` 写入前 `if ((account.timezone ?? "").trim()) continue;`（:272），复查的是 `ctx.snapshot.accounts` 的实时值（不是扫描快照）；对照实验 G（删掉复查）→ 3 条断言红，其中 `只测了 1 个账号的出口 IP` 说明复查发生在测 IP 之前，省掉了无谓探测。✔
- `remainingTzCandidates()`（:351-357）+ 按钮条件（:395-406）：补完即隐藏，断言 `写完后候选剩余 0 -> 隐藏补时区按钮` 绿。✔
- 页面写明出站目标 `https://ipinfo.io/<ip>/json` 且「仅 IP，不带任何账号信息」（:392）。✔

**建议 2（alias 传 ""）→ 已解决**，并回读 Rust 双确认：`accounts_proxy.rs:846-853` 的「别名不能为空」校验在 `raw_timezone.is_some()` 时放行；`:867-875` 只有 `!alias.is_empty()` 才改 `alias` 并置 `auto_alias=false`。传 `""` 确实既不动别名也不关自动别名。对照实验 F 变红验证了该断言有鉴别力。✔

**建议 3（applyMerge 丢弃返回值 / 不重扫）→ 已解决**（见 B1 条目）。✔

**建议 4（脱敏）→ 基本解决**

- `maskProxy`（poolwatch.ts:38-43）：`//user:pass@` → `//***:***@`，`//user@` → `//***@`，`[?&](password|passwd|pass|pwd)=` → `=***`（`gi`）。三条 replace 的顺序正确（第一条产物 `***:***` 含冒号，不会被第二条 `[^:@/]+@` 二次命中）。`listPoolNodes` 的 label 与 `exportCsv` 的 proxyUrl 列都走它（index.ts:192）。✔
- 残留（吹毛求疵）：三条 replace 都没加 `/g`，一行里第二个凭据（如 `?password=a&password=b`）只遮第一个；`?token=` / `?uuid=` 未覆盖。

**建议 5（F3 首测即跑）→ 已解决**：`poolLastRunMs: Date.now()`（:96），定时器判据 `Date.now() - poolLastRunMs < poolIntervalMs` 成立 → 首次自动测活在加载满 5 分钟后。✔

**建议 6（端口范围 / 手工节点归属）→ 结构已修，但与真实 Rust 返回仍有两处对不上**（详见「建议 2」「建议 3」）：`expandRawProxyCandidates` + 三级归属 + 同节点聚合 + `unmatched` 如实计数，且对照实验 H 有鉴别力（2 红）。✔/⚠

**建议 7（出站清单 / 开关）→ 部分解决**：`README-local.md` 已写出站请求清单（ipinfo 一行 + 测活复用官方 `test_proxy_pool`）；开关与 IP 服务可配仍未做，VERIFICATION 已如实记为待办。✔（可接受）

**建议 8（不做 alias/groupName 字段合并）→ 已在 `README-local.md`「已知限制」写明有意收敛。** ✔

## 5.3 本轮新发现

### 建议（不阻断提交，建议本轮顺手改）

1. **`.maam` 备份提示仍缺，且现有文案把不可恢复的 CSV 说成「留档」**（index.ts:678）。设计 §5 F1-6 要「操作前提示先 `export_sync_bundle` 导出 `.maam` 备份」。`export_sync_bundle` 已在 `capabilities/manager.json:148` 白名单内（`lib.rs:2533`，必填 `passphrase`），应用内已有「导出加密备份（.maam）」入口（main.ts:12413）。最小改法：把文案改成「合并前请先在『同步』里导出加密备份（.maam）；CSV 只是清单，不能恢复账号」。一行文案即可消除误导。

2. **手工 singbox 节点的「label 归属」在真实返回下永远不会命中**（poolwatch.ts:149、159）。Rust 侧手工节点走 `test_subscription_nodes_temp`：`node_id = "manual:<raw>"` → `accounts_proxy.rs:1645-1646` 把 `node_id` 置 `None`，`proxy` 填 **label**，而 label 是 `singbox_sidecar.rs:3571/3622` 的 `format!("[{}] {}", protocol.to_ascii_uppercase(), node.name)`（形如 `[VLESS] h.example`），**不是**脱敏后的 URL 行。前端 `labelIndex` 的键是 `maskProxy(raw)`，两者不可能相等 → 这类节点必然计入 `unmatched`、永远显示「未测」。测试 12.8c 喂的是自造的 `proxy: manualNodes[0].label`，所以断言绿是假象。`README-local.md:26` 与 `VERIFICATION.md:37` 的「手工 singbox 链接按脱敏 label 匹配」与事实不符。建议：代码行为已经如实报 `unmatched`（不误导用户），把文档从「已修」改为「手工 singbox 节点无法归属，会在消息里报 N 条无法对应」即可；若要真修，labelIndex 需按 `[PROTOCOL] name` 建键（前端拿不到 `node.name`，成本高）。

3. **手填代理行会被 Rust 规范化，规范化后与前端 key 对不上**。`expand_proxy_pool_entries`（session_manager/mod.rs:3027-3070）对每条直接代理都做 `format_account_proxy(parse_account_proxy(candidate))`：`1.2.3.4:8080` → `http://1.2.3.4:8080`；`http://h:8080/` → 去尾斜杠；`socket5://` / `socks://` → `socks5://`；`http://1.2.3.4` → 补 `:80`；带 path 的被重建掉。`test_proxy_pool` 返回的 `proxy` 就是这个规范化结果（`accounts_proxy.rs:1609-1622`），而前端节点键是用户原文 `raw:<原文>`，`expandRawProxyCandidates` 只做字符串展开、不做规范化。后果：只要原文不是规范形式（含 `1.2.3.4:8000-8002` 这种无 scheme 的范围写法），精确/展开两级都命中不了 → 落 `unmatched`、节点永远「未测」。建议二选一：①`expandRawProxyCandidates` 之后补一层与 Rust 等价的规范化（补 scheme、去尾斜杠、`socket5/socks→socks5`、补默认端口）；②对直接代理改用「按发送顺序」归属——`rawProxies` 是我们按 `nodes` 顺序拼的，Rust `for proxy in direct_proxies` 后按 `tasks` 顺序 `await` 收集（`accounts_proxy.rs:1601-1631`）保序，可按结果下标回填，顺带把范围展开也修掉。②更稳。

4. **`VERIFICATION.md` 对照实验表有 2 行已不可复现**：
   - C 行：`cf.py:13-15` 的 pattern 还是旧的单行 `return (raw ?? "").replace(/\/\/([^:@/]+):([^@/]+)@/, "//***:***@");`，`maskProxy` 改成三连 replace 后匹配不到，本次实跑输出 `[C. maskProxy 不再打码] PATTERN NOT FOUND in src/extensions/local/poolwatch.ts`，实验**根本没执行**，而 VERIFICATION 仍写「107/109、两条红」。
   - D 行：VERIFICATION 写「107/109、4 条」，本次实跑是 **104/109、5 条红**（`statusKey` 改动现在还会带红 `端口范围 3 条结果聚合到 1 个节点`、`手工 singbox 节点按脱敏 label 归属`）。
   - 建议：把 cf.py 的 C 用例改成替换整段 `maskProxy` 函数体（或匹配新的第一行 replace），重跑一次，再按实测更新 C/D 两行的数字与断言名。其余 A/B/E/F/G/H/I 与实测逐条一致（含 E 的 94/109、15 条红）。

### 吹毛求疵

- 二次确认的「已上膛」状态没有超时，也不在切 tab 时清除：`confirmApply` / `tzConfirm` 是模块级 state，`enhanceTab` 没有 `onDeselect`。点一次后切走再切回，按钮仍显示「再点一次确认…」，此时一次点击即可删/写。加 `onDeselect(){ state.confirmApply = false; state.tzConfirm = false; }` 或 30s 超时更稳。
- `local:reset`（:820-827）没清 `state.mergeInclude`，留下与 `state.groups` 脱节的键（下次 `adoptScanGroups` 会 clear，无实际影响，纯洁癖）。
- `applyMerge` 结束后重扫会把用户勾选重置回默认（weak → 不参与）：若某组删除失败、或用户先只勾了 weak 组，重扫后勾选丢失。方向保守可接受，可在合并消息里补一句「已重新扫描，勾选已按默认重置」。
- `attributePoolResults` 聚合时「全部成功」分支用 `r.message ?? cur.message` 取最新而非首个，同节点多端口时 message 不稳定（都是成功文案，无实质影响）。
- `runPoolTests` 空池早退分支（:462-466）不更新 `poolLastRunMs`，无池时定时器每 5 分钟空跑一次 `rerender`。
- `maskProxy` 三条 replace 缺 `/g`（见建议 4 残留）。
- 无候选时命令面板项「本地增强：按出口 IP 补时区」仍可点，会白走一次「已确认但 0 候选 → 成功 0 个」；无害。
- `VERIFICATION.md` 的「109 条断言」「E 的 94/109」等数字与实测一致，但「已知限制」里应补一条：手工 singbox 节点与非常规格式手填代理无法归属（见建议 2/3）。

## 5.4 与 VERIFICATION.md 的一致性核对（第 2 轮）

| VERIFICATION 声明 | 本次实测 | 结论 |
|---|---|---|
| 109 条离线断言 | `109/109 PASS` | 一致 |
| `npx tsc --noEmit` 通过 | 退出码 0 | 一致 |
| 对照实验 A/B/E/F/G/H/I | 逐条一致（A 1 红、B 1 红、E 94/109 15 红、F 1 红、G 3 红、H 2 红、I 2 红） | 一致 |
| 对照实验 C「107/109」 | `PATTERN NOT FOUND`，未执行 | **不一致**（建议 4） |
| 对照实验 D「107/109、4 条」 | 104/109、5 条红 | **不一致**（建议 4） |
| 「手工 singbox 链接按脱敏 label 匹配」 | 真实 Rust 返回 label 形如 `[VLESS] name`，对不上 | **不成立**（建议 2） |
| 「修订只跑离线断言、未重跑实机」 | 本次也只做离线复核 | 一致（仍属未覆盖项） |
| 出站请求清单已写 README-local | `README-local.md:15-22` 存在 | 一致 |

---

# 第 3 轮确认（轻量）

**结论：PASS** — 第 2 轮 4 条建议的落地已逐条读代码核实，命令实跑与 `VERIFICATION.md` 表格逐条一致。无阻断项。

## 6.1 实际执行的命令与真实输出

| 命令 | 实测输出 |
|---|---|
| `npx tsc --noEmit` | 退出码 0，无输出 |
| `node .workbuddy/tests/local-enhance.test.mjs` | `==== 113/113 PASS ====`，退出码 0 |
| `python .workbuddy/tools/cf.py` | A 112/113(1 红) · B 112/113(1) · C 108/113(5) · D 107/113(6) · E 98/113(15) · F 112/113(1) · G 110/113(3) · H 111/113(2) · H2 112/113(1) · I 112/113(1) · 还原后 113/113；10 个用例全部命中 pattern，无 `PATTERN NOT FOUND` |
| `md5sum -c`（cf.py 前后） | 5 个 `local/*.ts` 全部 OK → 脚本原样还原工作区 |
| `git diff --name-only`（剔除 `permissions/autogenerated` 噪声） | 空；暂存区 10 files / 1455 insertions |

## 6.2 delta 核实（读代码，非看自述）

1. **`poolwatch.ts`**
   - `maskProxy`（:38-43）三条 replace 均已加 `/g`，第三条扩到 `password|passwd|pass|pwd|token|uuid`（`gi`）；替换顺序仍正确（`***:***` 不会被第二条二次命中）。断言「覆盖 ?token= / ?uuid= 并全局替换」实测输出 `http://***:***@h?token=***&token=***&uuid=***`。✔
   - `looksLikeSingboxLink`（:125-129）按 scheme 判；`ordered` 构造（:160-164）跳过订阅节点与 singbox 链接。✔
   - 顺序兜底（:176）：`directIdx` 只在非订阅结果分支自增，订阅结果不消耗下标。✔
   - 与 Rust 顺序核对：`test_proxy_pool` 先把全部直连代理按 `tasks` 顺序 `await` 收集（`accounts_proxy.rs:1601-1631`），订阅节点与手工 singbox 结果**追加在其后**（:1633-1664）→ `ordered`（仅直连）与结果数组前段一一对齐，兜底下标成立。✔
   - 测试改成了真实 Rust 形状（`nodeId=null` + `proxy="[PROTOCOL] name"`）并断言 `statuses=0 unmatched=1`，不再自证。✔
2. **`index.ts`**：F1 文案改指「导出加密备份（.maam）」（:679）；`local:reset` 清 `mergeInclude`（:829）；`enhanceTab.onDeselect` 清 `confirmApply` + `tzConfirm`（:731-735）；`local:tz-apply` 无剩余候选直接返回（:839）；空池早退刷新 `poolLastRunMs`（:463）。✔
3. **`cf.py`**：C 用例已改为整段 `maskProxy` 函数体替换（:13-15），H 去掉兜底行（:24-25）、H2 把 `ordered` 的 `expandRawProxyCandidates` 换成不展开（:26-28）；实跑全部命中。✔
4. **文档**：`VERIFICATION.md` 表格数字与本次实测逐行一致（含 C 的 5 条红、D 的「等 6 条」实测确为 6 条、H 2 条、H2 1 条）；`README-local.md:26-27` 与 `VERIFICATION.md:81` 已把「手工 singbox 对不上 → 未测 + unmatched」写成已知限制，与代码行为一致。✔

## 6.3 残留吹毛求疵（不阻断，可不改）

1. **`socks://` 归类前后端不一致**：Rust `parse_manual_singbox_node` 显式把 `socks://` 归为直连（`singbox_sidecar.rs:2272-2279`），前端 `looksLikeSingboxLink` 的正则 `^(https?|socks4a?|socks5h?)$` 漏了 `socks` → 该行被判成 singbox、不进 `ordered`，而 Rust 又把它规范化成 `socks5://…` 放进直连结果前段 → 该节点自己永远未测，且 `directIdx` 错位会把它的结果记到下一个直连节点头上。一行修法：正则补 `socks` 分支（`^(https?|socks4a?|socks5h?|socks)$`）。
2. **`expand_proxy_pool_entries` 的 `seen` 去重会缩短结果数组**（`session_manager/mod.rs:3030-3072`）：池里若同时有 `1.2.3.4:8080` 与 `http://1.2.3.4:8080` 这类规范化后相同的两行，Rust 只返回 1 条，`ordered` 长度比结果多 1，后续下标整体错一位（只在这种重复写法下出现）。
3. `local:tz-apply` 无候选早退不清 `tzConfirm`（按钮此时已隐藏，无害）；`labelIndex` 一级在真实返回下恒不命中（已是文档化的已知限制，属死代码但无害）。

---

# 第 4 轮确认（一行）

**结论（第 4 轮）：PASS** — `socks://` 归类补齐：`poolwatch.ts` 的 `looksLikeSingboxLink` 正则补 `socks` 分支（`/^(https?|socks|socks4a?|socks5h?)$/i`），与 Rust `singbox_sidecar.rs:2270-2277` 的 `parse_manual_singbox_node` 对齐；测试补 `socks://1.1.1.1:1080` 用例，实跑 `node .workbuddy/tests/local-enhance.test.mjs` → `==== 113/113 PASS ====`。
- 核实：`git diff -- src/extensions/local/poolwatch.ts`（工作区，未暂存）仅该行 + 注释变更；Rust 对 `http/https/socks/socks5/socks5h` 返回 `None`（直连），`parse_uri_line` 的 `"socks5"|"socks5h"|"socks"` 分支不认 `socks4/4a` → 前端正则判定与 Rust 一致。

## 第 5 轮（M6：B2 / #129）

**结论：PASS** — 根因链逐点读代码成立；守卫只排除 `view_instance_id == 0`（协议探活），真实 WebView 路径全为 `view_counter` 实值（≥1），不误伤；其它 `clear_deferred_windows_cookies` 调用点未动；单测有鉴别力（改回 `became_authenticated` 实测变红，已还原）；全量 `227 passed` / `tsc` 退出码 0 / `113/113 PASS`；`.gitignore` 与 upstream `f06b40e` 完全一致，L2 3/3 不超预算；CI YAML 可解析、与上游 workflow 无触发冲突。无阻断项，仅 4 条建议。

### 5.1 实跑命令与真实输出

| 命令 | 实测输出 |
|---|---|
| `git status --short`（初始） | `M  .gitignore` / ` M README-local.md` / ` M VERIFICATION.md` / ` M src-tauri/src/session_manager/webview_lifecycle.rs` / `?? .github/workflows/local-ci.yml` |
| `git diff --numstat -- src-tauri/src/session_manager/webview_lifecycle.rs` | `24  1`（+24/-1，净 +23） |
| `git diff f06b40e -- .gitignore` | 空（暂存版 `.gitignore` 与 upstream `f06b40e` 逐字节一致，末尾仍是 `src/extensions/local/`） |
| `git diff --name-status f06b40e` | 上游被改文件仅 `webview_lifecycle.rs` / `tauri.conf.json` / `src/extensions/index.ts` = **L2 3/3**；其余全为新增（`src/extensions/local/*.ts` 5 个 + 3 个 md） |
| `git ls-files src/extensions/local` | 5 个 `.ts` 仍全部被跟踪 |
| `git check-ignore -v src/extensions/local/foo.ts` | `.gitignore:33:src/extensions/local/` → 新文件确实必须 `git add -f`（与 `README-local.md` 说明一致） |
| `cargo test --lib --manifest-path src-tauri/Cargo.toml` | `test result: ok. 227 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 3.87s`（含 `local_should_clear_deferred_cookies_only_for_real_webview ... ok`） |
| `npx tsc --noEmit` | 退出码 0，无输出 |
| `node "E:/第二电脑/account diedao/.workbuddy/tests/local-enhance.test.mjs"` | `==== 113/113 PASS ====`，退出码 0 |
| 对照实验（把函数体改回 `became_authenticated`）→ `cargo test --lib local_should_clear_deferred` | `panicked at src\session_manager\webview_lifecycle.rs:6110:5: assertion failed: !SessionManager::should_clear_deferred_cookies(true, 0)` · `test result: FAILED. 0 passed; 1 failed; 226 filtered out` |
| 还原后 → `cargo test --lib local_should_clear_deferred` | `test result: ok. 1 passed; 0 failed; 0 ignored; 226 filtered out`（`git diff --stat` 回到 `24 insertions(+), 1 deletion(-)`，与初始一致） |
| `npx --yes js-yaml .github/workflows/local-ci.yml` | 解析成功（`name: local-ci`、`on.push.branches=["local-enhance"]`、`jobs` 两个）；全文无制表符 |
| `git checkout -- src-tauri/permissions` | 已清掉 `cargo test` 造成的 `permissions/autogenerated/*.toml` CRLF 噪音，工作区回到初始 5 行状态 |

### 5.2 根因链逐点核实（读 upstream `f06b40e` 源码）

1. `cloud_sync.rs:1749`：导入 `.maam` 时在 `#[cfg(windows)]` 且 `!in_warm_pool` 下调 `save_deferred_windows_cookies(&profile_dir, &specs, &clear_hosts)`，成功后把 cookie header 写进 `windows_protocol_cookie_cache`、把 `specs` 写进 `sync_cookie_cache`——即 deferred 文件是唯一落盘副本，而两个内存缓存刚被播种。✔
2. `direct_chat.rs:1010/1082/1144/1214/1288` 与 `auth_providers.rs:258/1717/2727` 共 8 处调用，第三个实参全部是字面量 `0`。✔
3. `webview_lifecycle.rs` 上游 5727–5735：`if target.auth_state != AuthState::Authenticated { … became_authenticated = true; }`——不看 `view_instance_id`；`is_view_instance_valid`（:5355-5364）对 `view_instance_id == 0` 只放行 `cue/hark/muse/xiaodou/dot/gemini`，所以 bug 面正是这几家协议探活路径。✔
4. 上游 5907 `if became_authenticated {` → 失效两个缓存 + `clear_deferred_windows_cookies(&pdir)`，把唯一副本删掉。✔
5. 先例：同函数体内 `view_instance_id > 0` 写法确为 3 处——`5953`（cue）、`5969`（muse）、`6021`（xiaodou），语义与本改动一致。✔

### 5.3 守卫是否过度

- 真实 WebView 侧 4 个调用点（`webview_lifecycle.rs:751` 的 `vid`、`4239` 移动端事件 `view_instance_id`、`4908` `probe_meta_account_center_email`、`5141` 监听循环）全部来自 `view_counter.fetch_add(1)`，而 `mod.rs:1306` 初始化为 `AtomicU64::new(1)` → 实值恒 ≥1，`> 0` 判定对真实 WebView 恒真，不误伤。✔
- 其它清理点未改动：`accounts_proxy.rs:2400`（flush 成功）、`:2551`、`:3076`（删号）、`:3241`、`notes_desktop_tools.rs:3385`、`webview_lifecycle.rs:5544`（登出）——逐行看上下文均保持原语义。✔
- 附带效果：协议探活路径也不再失效 `windows_protocol_cookie_cache` / `sync_cookie_cache`，与 `cloud_sync.rs` 播种缓存的逻辑自洽（若只删文件不清缓存反而会留下陈旧缓存），改动正确。✔

### 5.4 VERIFICATION.md / README-local.md 一致性

- 227 / 113 / `tsc` 数字与实测一致；`cargo test --lib local_should_clear_deferred` 的 `1 passed; 226 filtered out` 与对照实验 panic 文案（含 `:6110:5`）逐字一致。✔
- 「#129 实机 5 步复现」在 M6 节与「已知限制」两处均标 **未执行**；CI 标 **未实跑** —— 如实，无夸大。✔
- L2 行数/预算：3/3，`.gitignore` 已撤出并回到 upstream 原样；`README-local.md` 的 `git add -f` 说明与实际忽略行为一致。✔

### 5.5 建议（不阻断）

1. **行数口径小偏差**：`VERIFICATION.md:14` 与 `:114` 写「插入 25 行」，`git diff --numstat` 实为 `24 1`（净 +23）。预算 ≤30 仍满足，改口径为「+24/-1（净 +23）」更严谨。
2. **先例行号列错一处**：`VERIFICATION.md:107` 写「已有 3 处同样写法——`5942/5953/5969/6021`」，但 `5942` 是 `became_authenticated && key.provider_id.is_hark()`，**没有** `&& view_instance_id > 0`。真正带该判定的是 `5953 / 5969 / 6021`，删掉 `5942` 即可。
3. **`local-ci.yml` 尚未 `git add`**：当前是 `??` 未跟踪；它在 `.github/workflows/` 下不受忽略，普通 `git add .github/workflows/local-ci.yml` 即可，别漏进提交（`VERIFICATION.md` 已把它列为 L0 新增）。
4. **`rust-cache` 写法可对齐上游**：本文件 `workspaces: src-tauri`，上游 `release.yml:102` 用 `workspaces: ./src-tauri -> target`。两者等价（缺省 target 即 `<path>/target`），想完全一致可照抄上游写法；另 `externalBin`（sing-box）只出现在 `tauri.desktop.conf.json`，`cargo test --lib` 不编桌面包，CI 不拉 sidecar 二进制不影响。

## 第 6 轮（CI 证据补录，docs-only）

**结论：PASS**

### 6.1 增量边界

`git status --porcelain` 只有 `M VERIFICATION.md`（工作区唯一改动，无其它文件、无未跟踪夹带）。

`git diff VERIFICATION.md` 逐块核对，只含两处：
1. `@@ -130,6 +130,10 @@` 新增 4 行（1 个空行 + 1 段 CI 实跑记录 3 行）：run 链接、head、success、`tsc` 15s、`cargo test` 6m51s 与两条日志行。
2. `@@ -141,7 +145,6 @@` 删除 1 行：`已知限制` 里的「`.github/workflows/local-ci.yml` 未在 GitHub Actions 实跑（本地无 runner），首次 push 后需看 Actions 结果。」

无代码/配置/依赖改动，无其它文档措辞改写 → docs-only 成立。

### 6.2 与真实 run 逐项比对（均带 `--repo wendu121/multi-agent-account-manager`）

| 文档声称 | 实测 | 判定 |
| --- | --- | --- |
| run `51928282368` | `gh run view 51928282368 --repo wendu121/... --json headSha,conclusion,url` → `8eb15c9c0ef144fb6c6b5e902fd8806069e01cf7` / `success` / `https://github.com/wendu121/multi-agent-account-manager/actions/runs/51928282368`（workflow `local-ci`，`2026-12-26T09:28:41Z`） | ✔ |
| head `8eb15c9` | `headSha` 前缀 `8eb15c9` 一致 | ✔ |
| success | `conclusion=success`，两 job 均 `success` | ✔ |
| 链接 | URL 与文档内链接逐字一致 | ✔ |
| `tsc --noEmit`（ubuntu-latest）✓ 15s | job `tsc --noEmit`：`09:28:47Z → 09:29:02Z` = 15s，`success` | ✔ |
| `cargo test --lib`（windows-latest）✓ 6m51s | job `cargo test --lib (windows)`：`09:28:44Z → 09:35:35Z` = 6m51s，`success`（Runner: Windows Server 2025 / `windows-2025-vs2026`） | ✔ |
| 日志 `local_should_clear_deferred_cookies_only_for_real_webview ... ok` | `--job 160551236610 --log` 中该行原样存在（`09:34:39.7007008Z`） | ✔ |
| `test result: ok. 227 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 7.91s` | 日志 `09:34:45.0491858Z` 逐字一致；另有 `Finished \`test\` profile [unoptimized + debuginfo] target(s) in 4m 51s` | ✔ |

### 6.3 分支跟踪

`git branch -vv` → `* local-enhance 8eb15c9 [origin/local-enhance] fix(local): M6 修复 #129 误删 deferred cookie + 本地 CI 门禁`

- 已跟踪 `origin/local-enhance` ✔
- 本地 head `8eb15c9` 与 run 的 `headSha` 前缀一致，即被 CI 实跑的正是当前分支头 ✔

### 6.4 备注（不阻断）

- 本轮新增段落中的数字与时间均为 job 级 wall-clock（含 checkout / setup / cache），与 `Finished ... in 4m 51s`（编译）和 `finished in 7.91s`（测试执行）口径不同但无矛盾，文档已把 6m51s 挂在 job 上、7.91s 挂在日志行上，口径自洽。
- 上一轮 5.5 的三条非阻断建议（行数口径 25→+24/-1、先例行号 `5942` 应删、`local-ci.yml` 需 `git add`）在本轮未动，仍属可选项。

## 第 7 轮（M7 同步演练记录，docs-only）

**结论：PASS**

### 7.1 增量边界

`git status --short` → 仅 ` M VERIFICATION.md`（无未跟踪夹带、无代码/配置改动）。

`git diff VERIFICATION.md`：`1 file changed, 24 insertions(+)`，唯一 hunk `@@ -142,6 +142,30 @@`，新增「## M7 上游同步演练（合成上游提交，非真实 upstream 变更）」整节，位置在「## 已知限制 / 未覆盖」之前，无删改既有行、无其它措辞改动 → docs-only 成立。

### 7.2 upstream 真实增量

| 命令 | 实测 |
| --- | --- |
| `git fetch upstream` | 无新 ref 输出 |
| `git rev-parse --short upstream/main` | `f06b40e` |
| `git rev-parse upstream/main` | `f06b40e028e9517d05b0f5421d0a078e90f18844` |
| `git merge-base HEAD upstream/main` | `f06b40e028e9517d05b0f5421d0a078e90f18844` |
| `git rev-list --count HEAD..upstream/main` | `0` |

fork 基线即 `f06b40e`、真实增量 0 → 文档「真实同步没有可演练的增量」属实。演练前 `git worktree list` 仅主工作区、`git branch` 无 `m7-local`/`m7-sim-upstream` → 文档「已删除」属实。

### 7.3 合成上游 + rebase 复现（临时 worktree，全程实测）

1. `git worktree add --detach ../_m7_wt upstream/main` → `f06b40e`；`git switch -c m7-sim-upstream`。
2. 合成提交 `4e12401`（5 文件 +10/-2）：`src/extensions/index.ts` 的 `hasProExtensions(requiredIds?: readonly string[])`、`src-tauri/tauri.conf.json` CSP 末尾追加 ` https://api.github.com`、`webview_lifecycle.rs` 在 `if became_authenticated {` 块 `invalidate_sync_cookie_cache(...)` 后重复插一行、`README.md` 加一行、新增 `src/extensions/pro_new_ext.ts` —— 与文档描述逐条一致。
3. `git switch -c m7-local local-enhance && git rebase m7-sim-upstream`：

| 提交 | 结果 |
| --- | --- |
| `f8c0594`（3 个 L2 挂点） | `CONFLICT (content)`：`src-tauri/tauri.conf.json`、`src/extensions/index.ts`；`webview_lifecycle.rs` 不在该提交 |
| `8eb15c9`（#129 + CI） | 自动合并，`webview_lifecycle.rs` 无冲突：`if Self::should_clear_deferred_cookies(...) {` 内 `invalidate_sync_cookie_cache(...)` 出现 2 行（守卫 + 上游新行共存） |
| `1a86950`（VERIFICATION 补录） | 无冲突 |
| 结果 | `Successfully rebased and updated refs/heads/m7-local.` |

**冲突文件数 = 2**（`index.ts` 1 处、`tauri.conf.json` 1 处），3 个 L2 文件中 2 个冲突、`webview_lifecycle.rs` 自动合并、L0 文件零冲突 —— 与文档冲突表逐行吻合。

### 7.4 回归数字复现

| 项 | 文档声称 | 实测 | 判定 |
| --- | --- | --- | --- |
| 首次手解多留一个 `}` | tsc `TS1128` | `src/extensions/index.ts(132,1): error TS1128: Declaration or statement expected.`，`TSC_EXIT=2` | ✔ |
| 修掉后 `npx tsc --noEmit` | 0 | `TSC_EXIT=0`（worktree 用 `_winapi.CreateJunction` 把主仓 `node_modules` 挂进来） | ✔ |
| `cargo test --lib`（`CARGO_TARGET_DIR=<主仓>/src-tauri/target`） | 227 passed | `test result: ok. 227 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 4.10s` | ✔ |
| 净 diff `webview_lifecycle.rs` | 24/1 | `24 1` | ✔ |
| 净 diff `tauri.conf.json` | 1/1 | `1 1` | ✔ |
| 净 diff `index.ts` | 4/1 | `4 1` | ✔ |

净 diff 用 `git diff --numstat m7-sim-upstream`（修掉多余 `}` 后）统计，三项均 ≤ 30 行；L0 新增文件（`local/*.ts` 等）全为 `A`，无上游行改动。

### 7.5 冲突预算表述 vs `DESIGN-local-enhance.md`

| 设计条款（§2.2 / §4） | 文档表述 | 判定 |
| --- | --- | --- |
| 分级 L0/L1/L2；L0 新增文件 ≈0 冲突 | 表里 L0 文件零冲突 | ✔ |
| 活跃 L2 文件 ≤ 3 | 3 个 L2 文件（`index.ts` / `tauri.conf.json` / `webview_lifecycle.rs`），3/3 未超限 | ✔ |
| 每个 L2 diff ≤ 30 行 | 24+1 / 1+1 / 4+1，最大 25 行 | ✔ |
| 某项连续 2 次 rebase 非平凡冲突 → 降级 patch；连续 3 次 → 放弃 | 「2/3 个 L2 文件冲突，各 1 处、1–3 行判定/配置行；本次第 1 次且为合成演练，未触发降级」 | ✔ 口径一致（且把 1 行级冲突计为第 1 次属保守，不违背） |
| L1 每次同步 ≤ 2 文件单行冲突 | 本次无 L1 文件 | ✔ |

### 7.6 备注（不阻断）

1. 设计 §2.2 要求 L2 改动「必须带 `// [local]` 标记」，但 `src-tauri/tauri.conf.json` 是 JSON、无法写 `//` 注释（当前该文件 `[local]` 命中 0 处，`index.ts` / `webview_lifecycle.rs` 均有）。属既有实现与设计口径的小偏差，建议设计补一句「JSON 配置除外，改由 `VERIFICATION.md` 登记」，不影响本轮 PASS。
2. 复现环境首次 `git rebase --continue` 因未配 committer 身份失败，补 `-c user.name/-c user.email` 后正常；属本地环境因素，与文档无关。
3. 复现后已按同一套清理流程收尾：`os.rmdir` 只删 junction → `git worktree remove --force` → `git branch -D m7-sim-upstream m7-local`；主仓 `git status --short` 仅剩 ` M VERIFICATION.md`，`node_modules` 完好。

## 第 8 轮（M8 设计欠项补齐）

**结论：PASS** — 4 个文件改动全为 L0（`src/extensions/local/` + 文档），L2 仍 3/3；`npx tsc --noEmit` 退出码 0；离线断言 124/124；四条对照实验（K/L/M/N）逐一复现且与 `VERIFICATION.md` 记录一致；边界行为全部符合预期。无阻断项。

### 8.1 改动范围与分级

| 项 | 实测 |
| --- | --- |
| `git diff --name-only` | `README-local.md`、`VERIFICATION.md`、`src/extensions/local/csv.ts`、`src/extensions/local/index.ts`（4 个，与声称一致） |
| `git diff --stat` | 4 files changed, 84 insertions(+), 8 deletions(-) |
| HEAD | `26478d8`（`docs(local): VERIFICATION.md 记录 M7 上游同步演练…`） |
| L2 计数 | 本轮未触碰任何 L2 文件；既有 L2 仍为 3 个（`src/extensions/index.ts`、`src-tauri/tauri.conf.json`、`src-tauri/src/session_manager/webview_lifecycle.rs`），3/3 未超限 |
| 代码改动内容 | `csv.ts` 仅加 `FORMULA_LEAD` 正则与 `typeof value === "string"` 前置单引号；`index.ts` 仅加 `POOL_INTERVAL_OPTIONS_MIN`/`loadPoolIntervalMs`/`savePoolIntervalMs`/`poolLabel`、预览表 3 列、`local:pool-interval` 分支与命令面板一项、`poolAuto` 按钮文案动态化；无其它逻辑改动 |

### 8.2 构建与测试

| 命令 | 实测 |
| --- | --- |
| `npx tsc --noEmit` | `TSC_EXIT=0` |
| `node "E:/第二电脑/account diedao/.workbuddy/tests/local-enhance.test.mjs"` | `==== 124/124 PASS ====`，`TEST_EXIT=0` |
| 断言调用数 | 测试脚本 `check(` 出现 125 次（含函数定义 1 次）= 124 条；较 M7 的 113 条新增 11 条（预览 4 + CSV 3 + 间隔 4），与文档一致 |

### 8.3 对照实验（逐个回退 → 跑测试 → 还原）

每项前先备份源码、回退单点、跑全量断言、再从备份还原并用 `sha256sum` 核对与原工作区一致；全部还原后复跑 124/124。

| # | 回退点 | 实测 PASS 数 | 变红断言（实测原文） | 与文档 |
| --- | --- | --- | --- | --- |
| K | 删掉 `csv.ts` 中前置单引号那一行 | 122/124 | `CSV 公式注入：= + - @ 开头的字符串前置单引号`、`CSV 公式注入：含逗号的公式值加引号且保留前置单引号` | ✔ 一致 |
| L | 删掉预览表 3 个 `<th>` + 3 个 `<td>` | 120/124 | `差异预览含 时区/代理池/额度 三列`、`差异预览显示时区值 Asia/Tokyo`、`差异预览把 proxyPoolId 显示为池名 主力池`、`差异预览显示额度 42%` | ✔ 一致 |
| M | `POOL_INTERVAL_OPTIONS_MIN` 改为 `[5]` | 122/124 | `间隔切换 5 -> 15 分钟并提示`、`间隔 30 后循环回 1 分钟` | ✔ 一致 |
| N | 自动测活按钮文案写死「每 5 分钟」 | 122/124 | `间隔切换 5 -> 15 分钟并提示`、`间隔 30 后循环回 1 分钟` | ✔ 一致 |

还原后：`csv.ts` sha256 `1a1fe6c0…`、`index.ts` sha256 `09d9ce74…`，与备份逐字节一致；`git diff --stat` 恢复为 4 files / 84+ 8-；复跑 `npx tsc --noEmit` 0、`124/124 PASS`。

### 8.4 边界检查

| 检查项 | 实测 |
| --- | --- |
| `csvCell(-5)` / `csvCell(-5.5)` | 数字 `-5` / `-5.5` 不加引号（输出 `-5` / `-5.5`）；字符串 `"-2"` → `'-2`；`"\tfoo"` → `'\tfoo`；`"\rfoo"` → `"'\rfoo"`（含 `\r` 走 CSV 引号包裹且保留前置 `'`）；`true` → `true` |
| `localStorage` 在 Node 下 `undefined` | `typeof localStorage === "undefined"`，模块初始化不抛，`loadPoolIntervalMs()` 回落 5 分钟（按钮文案 `自动测活间隔：5 分钟`） |
| 存储值异常/抛错 | 存 `"15"` → 15 分钟；存 `"7"`（不在档位）→ 回落 5 分钟；`getItem/setItem` 抛异常 → 捕获后回落 5 分钟，不抛 |
| 循环逻辑 | `[1,5,15,30]`，`indexOf(5)=1` → 15 → 30 → `(3+1)%4=0` → 1 → 5，与实测 `5→15→30→1→5` 一致；若 `cur` 不在档位（`indexOf=-1`）则落到 `options[0]=1`，不会 `undefined` |
| 定时器使用间隔 | 自动测活判断第 483 行 `Date.now() - state.poolLastRunMs < state.poolIntervalMs`，用的是可配状态而非硬编码 5 分钟 |
| `poolLabel` 回落 | `snapshot.proxyPools` 缺失时 `(… ?? [])` 不抛，`proxyPoolId="ghost-pool"` 渲染为 `ghost-pool`（回落 id）；`proxyPoolId=""`/空 → `-`；命中时显示池名（`主力池`） |
| 预览表列对齐 | 实际共 **9 列**（保留 / 别名 / 邮箱 / 分组 / 时区 / 代理池 / 额度 / 创建时间 / UUID），渲染 3 行数据时 `<th>` 9 个、`<td>` 27 个（9×3），表头与单元格逐列对齐；题述「8 列」为计数口径误差，非缺陷 |
| 命令面板 | `getCommands` 新增 `{ label: "本地增强：切换自动测活间隔", tag: "池观测", action: "local:pool-interval" }`，`handleCommandAction` 有对应 `case`，返回 `true` 并 `rerender()` |

### 8.5 文档一致性

- 断言数 113→124（+11）与实测 124/124、新增 11 条断言一致 ✔
- K/L/M/N 的 PASS 数 122/124、120/124、122/124、122/124 及变红断言名与实测逐条一致 ✔
- `README-local.md` 的预览列说明、CSV 公式注入说明、间隔档位 1/5/15/30 与 `localStorage` 键 `local-enhance.poolIntervalMin` 与代码一致 ✔（README 列清单从「别名」起未列「保留」列，属既有写法延续，不阻断）
- `VERIFICATION.md` 对 F1-4 / F3-3 / CSV 注入的描述与代码实现一致；已知限制同步更新为「间隔 1/5/15/30 分钟可配，默认 5 分钟」 ✔


## 第 9 轮（M9 真实上游同步，docs-only）

**结论：PASS** — 本轮只审 `VERIFICATION.md` 新增的「## M9 真实上游同步（v0.9.16 / v0.9.17，11 个提交，0 冲突）」一节（+25 行，位于「## 已知限制 / 未覆盖」之前）。逐条跑命令核对：上游区间 11 提交 / 58 files +11903−1101、rebase 后 5 个本地提交位于 `1e1f28c` 之上且 reflog 无冲突记录、L2 numstat 24/1·1/1·4/1、净 diff 12 files +2152−3、`if became_authenticated {` 清理块上游未改、`index.ts` 上游未动、社区版判定链路与代码一致、`tsc` 0、断言 124/124、`cargo test --lib` 247 passed。无阻断项；2 条上游提交的旁白性描述与 git 事实不符（`v0.9.17` tag 实不存在、CI 提交数为 6 非 9），列为建议项 S1/S2。

### 9.1 审议范围

| 项 | 实测 |
| --- | --- |
| 仓库 / 分支 | `E:/第二电脑/account diedao/multi-agent-account-manager` / `local-enhance` |
| 本轮 delta | `git diff --stat VERIFICATION.md` → `1 file changed, 25 insertions(+)`；本轮无代码改动 |
| 基线 | `upstream/main` = `1e1f28c`，`local-enhance` 已 rebase 到其上 |
| 未审 | M1–M8（沿用第 8 轮 PASS） |

### 9.2 实际执行的命令与真实输出

| # | 命令 | 实测输出 |
| --- | --- | --- |
| 1 | `git log --oneline f06b40e..1e1f28c \| wc -l` / `head -1` | `11`；末条 `1e1f28c release: v0.9.17 支持 R2 预签名直连同步、快照 304 协商与最低版本升级提示` ✔ |
| 2 | `git diff --shortstat f06b40e..1e1f28c` | `58 files changed, 11903 insertions(+), 1101 deletions(-)` ✔ |
| 3 | `git log --oneline -7` | `332551c` / `5717be2` / `e9efb26` / `c95b381` / `4161234` 五个本地提交依次位于 `1e1f28c` 之上 ✔ |
| 4 | `git reflog -15 --date=short` | `rebase (start): checkout upstream/main` → 5 条 `rebase (pick)` → `rebase (finish): returning to refs/heads/local-enhance`，无 conflict / `rebase --continue` 记录 → 0 冲突 ✔ |
| 5 | `git diff --numstat upstream/main HEAD -- <3 个 L2 文件>` | `24 1 webview_lifecycle.rs`、`1 1 tauri.conf.json`、`4 1 index.ts` ✔ |
| 6 | `git diff --shortstat upstream/main HEAD` | `12 files changed, 2152 insertions(+), 3 deletions(-)` ✔ |
| 7 | `git diff f06b40e..1e1f28c -- src-tauri/tauri.conf.json` | 仅 2 处：`version` `"0.9.15"`→`"0.9.17"`；`bundle.targets` `["dmg","nsis"]`→`["dmg","nsis","deb","appimage"]`；CSP `connect-src` 行未出现在 diff ✔ |
| 8 | `grep -c ipinfo.io src-tauri/tauri.conf.json` | `1` ✔ |
| 9 | `git show f06b40e..1e1f28c --stat -- src/extensions/index.ts` | 空输出 ✔（上游未动） |
| 10 | `git diff --numstat f06b40e..1e1f28c -- .../webview_lifecycle.rs` | `157 14` ✔（与文中 +157/−14 一致） |
| 11 | `grep -n "should_clear_deferred_cookies\|became_authenticated && view_instance_id" .../webview_lifecycle.rs` | 守卫定义 `6023`、条件 `became_authenticated && view_instance_id > 0` 在 `6024`、调用点 `6057` ✔ |
| 12 | `git show f06b40e:...webview_lifecycle.rs` vs `git show 1e1f28c:...` 的 `if became_authenticated {` 块 | 两版逐行一致（`invalidate_windows_protocol_cookie_cache` / `invalidate_sync_cookie_cache` / `clear_deferred_windows_cookies`），上游未改该块 ✔ |
| 13 | `git diff f06b40e..1e1f28c -- .../webview_lifecycle.rs \| grep "^[+-].*fn "` | 新增 `set_desktop_resizing`、`fail_initial_proxy_load` 改动、`#[cfg(target_os = "linux")]` 分支，与文中描述一致 ✔ |
| 14 | `ls src-tauri/src/extensions_local/mod.rs` | `No such file or directory`；`build.rs:292` 以该文件存在为 `has_local_extensions` 条件 → `false` ✔ |
| 15 | `grep -n "has_local_extensions\|RAW_EDITION\|DIEHAO_EDITION\|fn current_edition" src-tauri/src/updater.rs src-tauri/build.rs` | `updater.rs:28 current_edition()`：`RAW_EDITION` 为 community/official 直接返回，否则 `cfg!(has_local_extensions) \|\| !RAW_SERVER_URL.trim().is_empty()` 才 official，否则 community；`DIEHAO_EDITION` 未设 → `RAW_EDITION=""`、`DIEHAO_SERVER_URL` 未设 → `RAW_SERVER_URL=""` → 落 `community` ✔ |
| 16 | 遥测默认与生效条件 | `storage.rs:872 telemetry_enabled: true`（默认开）；上报入口 `session_manager/mod.rs:4859` 需 `official_server_url()`（`self_hosted_sync.rs:30`，要求 `RAW_OFFICIAL_SERVER_URL` 为 http(s)）才 `flush_telemetry_once`，社区版为空 → 不上报 ✔ |
| 17 | `npx tsc --noEmit` | `TSC_EXIT=0` ✔ |
| 18 | `node "E:/第二电脑/account diedao/.workbuddy/tests/local-enhance.test.mjs"` | 末行 `==== 124/124 PASS ====` ✔ |
| 19 | `cargo test --lib --manifest-path src-tauri/Cargo.toml` | `test result: ok. 247 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 4.20s` ✔（沙箱对 `reg.exe` 的拦截仅出现在命令收尾 stderr 噪声，测试输出与退出码 0 不受影响） |
| 20 | `#[test]` / `#[tokio::test]` 计数 `f06b40e` → `1e1f28c` → `HEAD` | `228 → 248 → 249`（上游 +20 条；lib 实跑 227→247）✔ |
| 21 | `git status --short`（跑 cargo 前） | 仅 ` M VERIFICATION.md` ✔（跑 `cargo test` 后新增 197 个 `src-tauri/permissions/autogenerated/*.toml`，见 S3） |

### 9.3 逐条核对 VERIFICATION.md 的 M9 陈述

| 文中陈述 | 实测 | 判定 |
| --- | --- | --- |
| 上游 `f06b40e..1e1f28c` 共 11 个提交 | 11 | ✔ |
| 58 files changed, +11903/−1101 | 完全一致 | ✔ |
| 含 tag `v0.9.16`、`v0.9.16-community`、`v0.9.17` | 本地与 `git ls-remote --tags upstream` 均只有 `v0.9.16`、`v0.9.16-community`（同指 `8b4ee69`），**无 `v0.9.17` tag**（`git rev-parse v0.9.17` 报 unknown revision） | ✘ S1 |
| 「v0.9.16（`2b15268`）」 | `2b15268` 是 v0.9.16 功能提交，`2d9706b` 才是 `release: v0.9.16`，tag 指向 `8b4ee69` | ✘ S1（措辞） |
| 「其余 9 个为 CI 提交」 | 实测构成：`feat` 1（`2b15268`）、`release` 2（`2d9706b`/`1e1f28c`）、`fix(linux)` 2（`160f31a`/`a544bca`）、`ci` 6（`8b4ee69`/`7c05efd`/`1721d97`/`22b8536`/`5c9efc8`/`baefb00`） | ✘ S2 |
| v0.9.16 要点（`check_ip_purity`、`src/proxy_geo.ts`、`tauri.linux.conf.json` 等） | 三者均存在；`check_ip_purity` 命中 `src-tauri/src/lib.rs` 与 `accounts_proxy.rs` | ✔ |
| `src/extensions/index.ts` 上游未改 | `git show f06b40e..1e1f28c --stat --` 为空 | ✔ |
| `tauri.conf.json` 仅 version + targets，CSP 行未变、`ipinfo.io` 计数 1 | diff 仅 2 行；`grep -c` = 1 | ✔ |
| `webview_lifecycle.rs` +157/−14；`if became_authenticated {` 未动；守卫 6023、调用 6057 | 全部一致 | ✔ |
| rebase 5 提交 0 冲突 | reflog 5 条 pick、无冲突记录 | ✔ |
| `npx tsc --noEmit` → 0 | 0 | ✔ |
| 断言 124/124 | 124/124 | ✔ |
| `cargo test --lib` 247 passed、上游 +20（227→247） | 247 passed；`#[test]` 计数 +20 | ✔ |
| 净 diff 12 files +2152/−3；L2 numstat 24/1、1/1、4/1 | 完全一致 | ✔ |
| 社区版判定（无 `extensions_local/mod.rs`、`DIEHAO_EDITION` 未设、`RAW_SERVER_URL` 空 → community；遥测默认开仅 official 生效） | 与 `build.rs:292` / `updater.rs:28-40` / `self_hosted_sync.rs:30` / `storage.rs:872` 一致 | ✔ |
| 冲突预算 0/3 | reflog 无冲突 | ✔ |

**发现项（均非阻断）**：
- **S1（建议）**：文中「共 11 个提交（含 tag `v0.9.16`、`v0.9.16-community`、`v0.9.17`）」不实——上游与本地均无 `v0.9.17` tag；`v0.9.16`/`v0.9.16-community` 指向 `8b4ee69`（非 `2b15268`/`2d9706b`）。建议改为「末条 `1e1f28c`（`release: v0.9.17`），上游已打 tag `v0.9.16` / `v0.9.16-community`」。
- **S2（建议）**：文中「其余 9 个为 CI 提交」实为 6 个 `ci:` + 2 个 `fix(linux)` + 1 个 `release: v0.9.16`。不影响任何同步结论。
- **S3（环境噪声，备查）**：本轮 `cargo test` 时 `build.rs` 重写了 `src-tauri/permissions/autogenerated/*.toml`（197 个文件，`git status` 报 M），`git diff --numstat -- src-tauri/permissions/autogenerated/` 输出 0 行，属纯 CRLF 行尾噪声、无内容差异；跑测试前 `git status --short` 仅 ` M VERIFICATION.md`。

### 9.4 结论

**PASS**。M9 一节的同步验证数字与状态描述（11 提交 / 58 files +11903−1101 / 0 冲突 / 5 提交重放 / L2 numstat 24·1·1·1·4·1 / 净 diff 12 files +2152−3 / 守卫 6023 与调用点 6057 / 社区版判定 / tsc 0 / 124/124 / cargo 247 passed）逐条实测一致，无阻断项。S1、S2 为上游提交旁白性描述与 git 事实不符，建议主 agent 顺手改一句，不影响本轮 PASS。

<!-- reviewed-by: independent-subagent -->
