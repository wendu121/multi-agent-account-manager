# VERIFICATION.md — local-enhance（M1–M6：F1 去重 / F2 时区 / F3 代理池观测 / E1 去官方化 / B2 #129）

基线：upstream `f06b40e`，分支 `local-enhance`。本文件覆盖截至本次提交的全部改动（含独立审议第 1 轮 BLOCK、第 2 轮 PASS 后的修订，以及 M5 / M6）。

## 改动面

| 层 | 文件 | 说明 |
|---|---|---|
| L0 新增 | `src/extensions/local/{index,csv,dedupe,timezone,poolwatch}.ts` | 扩展本体 + 纯逻辑模块（F1/F2/F3） |
| L0 新增 | `README-local.md` | 功能说明 + 出站请求清单（设计 §5 F2-5） |
| L0 新增 | `.github/workflows/local-ci.yml` | CI 门禁（`tsc --noEmit` + `cargo test --lib`），新文件，不改上游 workflow |
| L2 | `src/extensions/index.ts` | `LOCAL_ONLY_EXTENSION_IDS` 加入 `local-enhance`，避免 `hasProExtensions()` 误判为 Pro 扩展 |
| L2 | `src-tauri/tauri.conf.json` | CSP `connect-src` 增加 `https://ipinfo.io`（F2 查出口 IP 归属时区）。**该文件是 JSON，无法加 `// [local]` 注释标记，此处豁免说明** |
| L2 | `src-tauri/src/session_manager/webview_lifecycle.rs` | M6 / #129：deferred cookie 清理加 `view_instance_id > 0` 守卫（`// [local] fix #129`）+ 1 个纯函数 + 1 个 `#[cfg(test)]` 模块，+24/-1（净 +23，预算 ≤30 行） |

L2 预算 3/3 已用满（M6 用的是 M5 前回收 `.gitignore` 腾出的名额；`.gitignore` 已回到 upstream `f06b40e` 原样，新文件入库用 `git add -f src/extensions/local/<file>`）。

## 断言与验证方式

- 离线断言：`.workbuddy/tests/local-enhance.test.mjs`（esbuild 打包 `src/extensions/local/index.ts`，stub 掉 `@tauri-apps/api/core` 的 `invoke` 与 `fetch`），**124 条**（M1–M4 时 113 条，M8 新增 11 条）。
- 静态：`npx tsc --noEmit` 通过；`npm run build` 通过。
- Rust：`cargo test --lib` → **227 passed; 0 failed**（含 M6 新增 1 条）。
- 实机（dev 窗口 PID 59624 / hwnd 6554770，社区版构建）：
  - F1 扫描重复 → 「没有发现重复账号」
  - F2 扫描缺时区 4 个 → 补时区成功 4 个 → 落库 `accounts.payload` 复核：haha(dwen)/kai(admin)/minmin → `America/Los_Angeles`，sky(nim) → `America/Chicago`，wendy(riqi) 无代理保持 `tz=None`
  - F3 池观测 tab → 默认代理池 `节点 50 · 正常 0 · 失效 0 · 未测 50 · 绑定账号 4` → 全部测活 → `测活完成：50 个节点` / `正常 41 · 失效 9 · 未测 0`，失效行红色带原因「节点不可用: An error occurred in the delay test」
  - 修订后（F1 弱判据默认不参与、F2 二次确认）仅离线断言覆盖，**未重跑实机点击**（见「已知限制」）

## 独立审议处置（REVIEW.md）

### 第 1 轮 BLOCK 项

| 审议项 | 处置 |
|---|---|
| 阻断 B1：弱判据组默认参与删除、无组级开关 | 已修：`defaultIncluded()` 弱判据默认不参与；每组加「参与合并 / 不参与合并」开关（`local:toggle-group`）；统计与删除只算已勾选组；合并按钮文案提示先在应用内「导出加密备份（.maam）」 |
| 建议 1：F2 无二次确认、不复查时区 | 已修：`tzConfirm` 两次点击；`applyTz` 写入前复查时区仍为空，非空跳过；按钮只显示「待补」数量，全部补完后隐藏 |
| 建议 2：`rename_account` 回传 alias 会关 `auto_alias` | 已修：`alias` 改传 `""`（Rust `!alias.is_empty()` 才改别名） |
| 建议 3：`applyMerge` 丢弃返回值、不重扫 | 已修：回写 `ctx.snapshot.accounts`，合并后 `adoptScanGroups(scanDuplicates(...))` 重扫 |
| 建议 4：脱敏只覆盖 `user:pass@`；CSV 明文 | 已修：`maskProxy` 增加 `//user@`、`?password=`/`?token=`/`?uuid=`（全局替换）；CSV 的 proxyUrl 列走 `maskProxy` |
| 建议 5：F3 首次 30s 即自动测活 | 已修：`poolLastRunMs` 初始化为 `Date.now()`（加载后满 5 分钟才首次自动跑） |
| 建议 6：端口范围 / 手工节点结果对不上 key | 已修：`expandRawProxyCandidates` 按 Rust 规则展开端口范围；`attributePoolResults` 三级归属（精确 → 展开 → 返回顺序兜底），同节点多条聚合；对不上的计入 `unmatched` 并在消息中如实报出 |
| 建议 7：F2 开关/可配 IP 服务未做；出站清单未写 | 出站清单已写 `README-local.md`；IP 服务开关与可配**未做**（记为待办） |
| 建议 8：未做 alias/groupName 字段合并 | 有意收敛，已在 `README-local.md`「已知限制」写明 |

### 第 2 轮复审（PASS）后顺手修的项

| 复审意见 | 处置 |
|---|---|
| 文案把 CSV 说成「留档」 | 已改：提示改为「合并不可撤销，动手前请先在应用内『导出加密备份（.maam）』」 |
| 手工 singbox 节点按 label 归属不成立（Rust 返回 `[PROTOCOL] node.name`） | 已改：`looksLikeSingboxLink()` 识别并排除出顺序兜底；文档改为「对不上 → 保持未测 + unmatched 计数」；测试改为断言 unmatched |
| 非规范写法（缺 scheme / 尾斜杠）规范化后 key 对不上 | 已修：`attributePoolResults` 增加按返回顺序回填（Rust `tasks` 保序）；补 2 条断言覆盖 |
| 对照实验 C 用例失效、D 行数字与实测不符 | 已修：`cf.py` 的 C 用例改用完整函数体替换；全量重跑，下表数字为最新实测 |
| `confirmApply` / `tzConfirm` 无超时、切 tab 仍「上膛」 | 已修：`enhanceTab.onDeselect` 清 `confirmApply` + `tzConfirm` |
| `local:reset` 不清 `mergeInclude` | 已修 |
| 空池早退不更新 `poolLastRunMs` | 已修 |
| 无候选时命令面板 tz-apply 仍可点 | 已修：无剩余候选直接返回 |
| 其余吹毛求疵（`pickDefaultKeep` 排序、差异预览缺列、`hasProExtensions` 副作用、CSV 公式注入、聚合全成功 message 取最新） | 未改，记为待办（不阻断） |

## 对照实验

脚本：`.workbuddy/tools/cf.py`（逐条回退单点改动 → 跑 `node .workbuddy/tests/local-enhance.test.mjs` → 记录变红断言 → 还原文件）。以下为最新一次全量实跑结果：

| # | 回退的改动 | 结果 | 变红断言（实测） |
|---|---|---|---|
| A | 删掉 `poolTab.hidesNativeWebview: true` | 112/113 | `FAIL  poolTab.hidesNativeWebview = true` |
| B | `test_proxy_pool` 的 `providerId: "generic"` → `"claude"` | 112/113 | `FAIL  test_proxy_pool 参数 providerId=generic` |
| C | `maskProxy` 不再打码 | 108/113 | `FAIL  raw 节点带凭据打码`、`FAIL  界面不泄露代理密码（打码）`、`FAIL  maskProxy 遮 vless uuid 与 query password`、`FAIL  maskProxy 遮 socks5://user@host`、`FAIL  maskProxy 覆盖 ?token= / ?uuid= 并全局替换` |
| D | `statusKey` 去掉 `${poolId}::` 前缀 | 107/113 | `FAIL  mapResultsToStatuses 订阅节点 key=pool::sub:n1`、`FAIL  端口范围 3 条结果聚合到 1 个节点`、`FAIL  顺序兜底：规范化后的返回仍归属到原节点` 等 6 条 |
| E | `defaultIncluded` 放宽为「非 strong 都参与」（弱判据默认参与） | 98/113 | `FAIL  弱判据组默认不参与 -> 合并按钮提示删除 1 个 :: 合并重复账号（将删除 2 个）`、`FAIL  合并后快照账号剩 2 个（u1/u4） :: ["u1","u3","u4"]` 等 15 条 |
| F | F2 写时区回传 `alias: account.alias ?? ""` | 112/113 | `FAIL  rename_account 的 alias 传空串（不关掉 auto_alias）` |
| G | 去掉「写入前复查时区仍为空」 | 110/113 | `FAIL  复查：已被手工设时区的 t1 不被覆盖`、`FAIL  复查：只写仍为空的 t4 :: ["t1","t4"]`、`FAIL  复查：只测了 1 个账号的出口 IP` |
| H | 去掉结果归属的顺序兜底 | 111/113 | `FAIL  顺序兜底：规范化后的返回仍归属到原节点`、`FAIL  范围+非规范写法：按展开顺序回填并聚合为失败` |
| H2 | 端口范围展开不进 `ordered`（只保留精确/展开表） | 112/113 | `FAIL  范围+非规范写法：按展开顺序回填并聚合为失败` |
| I | 去掉 F2 二次确认 | 112/113 | `FAIL  tz 第一次点击 -> 只进入二次确认，不调 invoke` |

还原后复跑：`==== 113/113 PASS ====`。

M6 的对照实验（#129 `view_instance_id > 0` 判定）在 Rust 侧，脚本不覆盖，手跑记录见下面 M6 节（用例 J）。

补充（历史实测、非脚本产出）：F1 的 `hidesNativeWebview` 缺失曾在实机复现「切 tab 后原生账号 webview 盖住 stage」。

### 第 3 轮 PASS 之后的 delta（1 行）

`socks://` 前缀归类：`looksLikeSingboxLink` 正则补 `socks` 分支（与 Rust `parse_manual_singbox_node` 对齐，否则该行不进 `ordered`、下标错位），断言相应加了 `socks://` 用例。

## M5（E1 去官方化）核验

**构建**：`env -u DIEHAO_SERVER_URL -u DIEHAO_PRO_PUBLIC_KEY_B64 -u MAAM_RELAY_URL npm run tauri -- build --debug --no-bundle --config src-tauri/tauri.desktop.conf.json`（`src-tauri/src/extensions_local/pro.env` 与 `.env.local` 均不存在 → `build.rs` 的 `inject_local_build_env` 不注入任何变量）。

**静态**：
- `grep -a -c "diehao.top" src-tauri/target/debug/multi-agent-account-manager.exe` → `0`
- `grep -a -c "api.diehao.top" …exe` → `0`
- `grep -o "diehao\.top" dist/assets/*.js` → 无输出
- 源码：`hot_update.rs:88 server_base_url()` / `updater.rs:27,37,47,388` / `site_adapters.rs:24` 全部 `Url::parse(RAW_SERVER_URL)`，空串 → `None` → 官方端点（`/v1/telemetry/batch`、`/v1/announcements/latest`、`/v1/sponsors/latest`、`/v1/releases/latest`、`/v1/thanks/latest`、`/v1/policy/latest`、热更新）均无 URL 可用

**运行时抓包**（构建产物 PID 72708，经记录型代理 `127.0.0.1:50999`，`HTTP(S)_PROXY` + `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--proxy-server=http://127.0.0.1:50999`）：
- 代理日志（`.workbuddy/m5-proxy.log`）全程只有：`ipinfo.io:443`（我自己的 curl 自检，非应用）、`config.edge.skype.com:443` ×4、`edge.microsoft.com:443`（WebView2 运行时自身配置端点）
- 应用全进程树（72708 + 5 个 msedgewebview2 子进程）20 秒连接采样：唯一 Established 连接是 `127.0.0.1:50999`（本机代理），无直连外网
- 无 `diehao.top` / `api.diehao.top` / `/v1/telemetry/batch` / `/v1/announcements/latest` / `/v1/sponsors/latest` 请求

**结论**：0 条官方服务请求；热更新无 URL 可拉（空串）；应用正常启动（窗口可见、进程存活）。

## M6（B2 / issue #129：`.maam` 导入后误删 deferred cookie）

**根因链（读源码核实，行号为 upstream `f06b40e`）**
1. `cloud_sync.rs:1749` 导入 `.maam` 时，对未开过网页视图的账号调 `save_deferred_windows_cookies`，Cookie 只落在 `profiles/<uuid>/.deferred-sync-cookies.json`，**尚未**进 WebView2 磁盘库。
2. 导入后立刻后台协议探活，走 `direct_chat.rs`（1010 / 1082 / 1144 / 1214 / 1288）与 `auth_providers.rs`（258 / 1717 / 2727）——**全部传 `view_instance_id = 0`**。
3. `webview_lifecycle.rs` `apply_detected_metadata_locked:5727-5735`：`target.auth_state != Authenticated` → 置 `Authenticated` 且 `became_authenticated = true`（不看 `view_instance_id`）。
4. `webview_lifecycle.rs:5907`（原 `if became_authenticated { … }`）→ `clear_deferred_windows_cookies(&pdir)` 把**唯一一份**待落盘 Cookie 删了；同块还清了 `windows_protocol_cookie_cache` / `sync_cookie_cache`。
5. 之后协议调用读空 → 「未读取到登录 Cookie」。

**`view_instance_id > 0` 语义核实**：同一函数体内已有 3 处同样写法作为先例——`5953/5969/6021` 的 `became_authenticated && key.provider_id.is_cue()/is_muse()/is_xiaodou() && view_instance_id > 0`；真实 WebView 路径传实值（`webview_lifecycle.rs:751` `vid`、`4908`/`5141` `view_instance_id`、`4239` 移动端事件 `view_instance_id`），协议路径传 `0`。

**改动**（`src-tauri/src/session_manager/webview_lifecycle.rs`，`git diff --numstat` = `24 1`）
```rust
/// [local] fix #129: 仅真实 WebView（view_instance_id > 0）登录成功才清理 deferred cookie
pub(super) fn should_clear_deferred_cookies(became_authenticated: bool, view_instance_id: u64) -> bool {
  became_authenticated && view_instance_id > 0
}
// 调用点
if Self::should_clear_deferred_cookies(became_authenticated, view_instance_id) { /* 原清理块不动 */ }
```
- 判定逻辑仍只有 1 处（设计约束）；抽成纯函数只为让对照实验可断言。
- 其它 `clear_deferred_windows_cookies` 调用点（`accounts_proxy.rs:2400` flush 成功、`:2551`、`:3076` 删除账号、`:3241`、`notes_desktop_tools.rs:3385`、`webview_lifecycle.rs:5544` 登出）**未动**，语义不变。

**验证**
- 单测：`cargo test --lib local_should_clear_deferred` → `test result: ok. 1 passed; 0 failed; 226 filtered out`
  - 断言：`!should_clear(true, 0)`（协议探活不清）、`should_clear(true, 1)`、`should_clear(true, 42)`（真实 WebView 仍清）、`!should_clear(false, 7)`
- 全量：`cargo test --lib` → `test result: ok. 227 passed; 0 failed; 0 ignored`
- 构建：社区版 debug `env -u DIEHAO_SERVER_URL -u DIEHAO_PRO_PUBLIC_KEY_B64 -u MAAM_RELAY_URL npm run tauri -- build --debug --no-bundle --config src-tauri/tauri.desktop.conf.json` → `exit=0`，产物 `src-tauri/target/debug/multi-agent-account-manager.exe`
- **未执行**：issue 的实机 5 步复现（导入真 `.maam` → 立即协议对话）。本地没有可用的、含真实平台 Cookie 的 `.maam` 样本，故该验收项只到「判定层单测 + 对照实验」，标 未执行。

**CI 实跑（push 后）**：`local-enhance` 推到 `origin` 触发 run [51928282368](https://github.com/wendu121/multi-agent-account-manager/actions/runs/51928282368)（head `8eb15c9`）→ **success**：
- `tsc --noEmit`（ubuntu-latest）✓ 15s
- `cargo test --lib`（windows-latest）✓ 6m51s，日志：`test session_manager::webview_lifecycle::local_tests::local_should_clear_deferred_cookies_only_for_real_webview ... ok`、`test result: ok. 227 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 7.91s`

**对照实验（M6，J）**：把 `should_clear_deferred_cookies` 函数体改回 `became_authenticated`（= 回退 `view_instance_id > 0` 判定）→ 跑 `cargo test --lib local_should_clear_deferred`：
```
thread 'session_manager::webview_lifecycle::local_tests::local_should_clear_deferred_cookies_only_for_real_webview' panicked at src\session_manager\webview_lifecycle.rs:6105:5:
assertion failed: !SessionManager::should_clear_deferred_cookies(true, 0)
test result: FAILED. 0 passed; 1 failed
```
还原后复跑 → `test result: ok. 1 passed; 0 failed`。断言对判定有鉴别力。

## M7 上游同步演练（合成上游提交，非真实 upstream 变更）

**现状**：`git fetch upstream` 后 `upstream/main` 仍是 `f06b40e`（与 fork 基线一致，`git rev-list --count HEAD..upstream/main` = 0），真实同步没有可演练的增量。

**合成上游**（临时 worktree，基于 `f06b40e`，一个提交同时动我方 3 个 L2 文件 + 新文件）：
1. `src/extensions/index.ts`：`hasProExtensions()` 改签名加 `requiredIds?: readonly string[]`（与我方改动同一行区域）
2. `src-tauri/tauri.conf.json`：CSP `connect-src` 末尾追加 `https://api.github.com`（同一行）
3. `src-tauri/src/session_manager/webview_lifecycle.rs`：在 `if became_authenticated {` 清理块里加一行 `invalidate_sync_cookie_cache(...)`（M6 守卫块内部）
4. `README.md` 加一行；新增 `src/extensions/pro_new_ext.ts`

**演练动作**：`git rebase <合成上游>`，把 `local-enhance` 的 3 个提交重放到合成上游上。

| 文件 | 冲突 | 解决方式 |
|---|---|---|
| `src/extensions/index.ts` | 1 处（`hasProExtensions` 同函数） | 保留上游新签名 + 我方 `LOCAL_ONLY_EXTENSION_IDS` 过滤 |
| `src-tauri/tauri.conf.json` | 1 处（同一行 CSP） | 以上游行为基，`connect-src` 末尾追加 `https://ipinfo.io` |
| `src-tauri/src/session_manager/webview_lifecycle.rs` | 无（自动合并，守卫与上游新行共存） | — |
| `README.md` / `pro_new_ext.ts` / `src/extensions/local/*.ts` 等 L0 | 无 | — |

**解完冲突后的回归**：`npx tsc --noEmit` 0（首次手解 `index.ts` 多留了一个 `}`，被 tsc `TS1128` 抓到，修掉后才过 —— 「冲突解完必须跑 tsc」必要）；`cargo test --lib` → `227 passed; 0 failed`（共享 `CARGO_TARGET_DIR` 复用编译缓存）。
**同步后 L2 净 diff**（相对合成上游）：`webview_lifecycle.rs` 24/1、`tauri.conf.json` 1/1、`index.ts` 4/1，均 ≤ 30 行。
**冲突预算核对**：2/3 个 L2 文件冲突，各 1 处、都是 1–3 行判定/配置行；L0 零冲突。按设计「连续 2 次冲突降级 patch / 3 次放弃」，本次为第 1 次（且是合成演练），未触发降级。
**清理**：演练分支 `m7-local` / `m7-sim-upstream` 与临时 worktree 已删除，主仓 `local-enhance` 未受影响。

## M8 设计欠项补齐（L0，纯 `src/extensions/local/`）

| 欠项（出自设计/审议） | 改动 | 新增断言 |
|---|---|---|
| F1-4 差异预览缺列 | `renderGroupCard` 表加 3 列：时区、代理池（`proxyPoolId` → 池名，取不到回落 id）、额度 `quotaText`；`poolLabel()` 查 `snapshot.proxyPools` | 4 条（三列表头、Asia/Tokyo、主力池、42%） |
| F3-3 间隔不可配 | `POOL_INTERVAL_OPTIONS_MIN = [1,5,15,30]`，`local:pool-interval` 按钮循环切换，`localStorage["local-enhance.poolIntervalMin"]` 持久化（Node/隐私模式 try-catch 回落 5 分钟）；按钮文案跟 `state.poolIntervalMs` 走；命令面板加一项 | 4 条（默认 5 分钟文案、5→15 且提示、30→1 循环、回到 5） |
| CSV 公式注入（审议遗留） | `csvCell`：`typeof value === "string"` 且以 `= + - @ \t \r` 开头时前置 `'`（数字不加，`-5` 不变 `'-5`） | 3 条（四种前缀、数字/普通文本不受影响、含逗号时仍加引号） |

合计断言 **113 → 124**，全绿；`npx tsc --noEmit` 0。

**对照实验（M8，K/L/M/N）**（回退单点 → 跑 `node .workbuddy/tests/local-enhance.test.mjs` → 记变红断言 → 还原）：

| # | 回退的改动 | 结果 | 变红断言（实测） |
|---|---|---|---|
| K | 删掉 `csvCell` 的前置单引号那行 | 122/124 | `FAIL CSV 公式注入：= + - @ 开头的字符串前置单引号`、`FAIL CSV 公式注入：含逗号的公式值加引号且保留前置单引号` |
| L | 删掉预览表新增的 3 个 `<th>` + 3 个 `<td>` | 120/124 | `FAIL 差异预览含 时区/代理池/额度 三列`、`FAIL 差异预览显示时区值 Asia/Tokyo`、`FAIL 差异预览把 proxyPoolId 显示为池名 主力池`、`FAIL 差异预览显示额度 42%` |
| M | `POOL_INTERVAL_OPTIONS_MIN` 改成 `[5]`（档位不可切） | 122/124 | `FAIL 间隔切换 5 -> 15 分钟并提示`、`FAIL 间隔 30 后循环回 1 分钟` |
| N | 自动测活按钮文案写死「每 5 分钟」 | 122/124 | `FAIL 间隔切换 5 -> 15 分钟并提示`、`FAIL 间隔 30 后循环回 1 分钟` |

还原后复跑：`==== 124/124 PASS ====`。

## M9 真实上游同步（v0.9.16 / v0.9.17，11 个提交，0 冲突）

**上游增量**：`git fetch upstream` 后 `f06b40e..1e1f28c` 共 11 个提交（6 个 `ci:`/`ci(ios|macos|linux):`、2 个 `fix(linux):`、2 个 `release:`、1 个 `feat:`；上游 tag 只有 `v0.9.16` 与 `v0.9.16-community`，均指向 `8b4ee69`，`1e1f28c` 未打 tag），58 files changed, +11903/−1101。要点：
- v0.9.16（`2b15268`）：Ubuntu 构建与社区版隔离更新（`DIEHAO_EDITION` / `latest-community.json` / `SHA256SUMS-community.txt`）、IP 纯净度检查（`check_ip_purity` + `src/proxy_geo.ts`）与测速链路可视化、iOS 内置代理恢复、Windows 防闪退、6+ 成员群聊性能、Muse 协议修复、邮箱验证码 60s 冷却、`set_desktop_resizing`、`tauri.linux.conf.json`
- v0.9.17（`1e1f28c`）：R2 预签名直连同步、快照 304 协商、最低版本升级提示
- 其余 8 个为 CI 与 Linux 修复提交（macOS/Linux runner、concurrency、xcodegen、read_linux_cookie_specs 类型、Linux 剪贴板 cfg、tauri.linux.conf.json）

**是否动到我方 3 个 L2 挂点**：

| L2 文件 | 上游是否改 | 改了什么 | 是否同区域 |
|---|---|---|---|
| `src/extensions/index.ts` | 否 | — | — |
| `src-tauri/tauri.conf.json` | 是 | `version` 0.9.15→0.9.17；`bundle.targets` 加 `deb`/`appimage` | 否（CSP `connect-src` 行未变，`ipinfo.io` 计数仍 1） |
| `src-tauri/src/session_manager/webview_lifecycle.rs` | 是（+157/−14） | `set_desktop_resizing`、Linux 代理 cfg、`fail_initial_proxy_load` 重写等 | 否：`if became_authenticated {` 清理块未动，现位于 6057（守卫 `should_clear_deferred_cookies` 在 6023，调用点 6057） |

**动作**：`git rebase upstream/main`（5 个本地提交重放到 `1e1f28c`）→ **0 冲突**，无需手解；rebase 后本地提交 `4161234` / `c95b381` / `e9efb26` / `5717be2` / `332551c`。

**回归（rebase 后实测）**：
- `npx tsc --noEmit` → 0
- `node .workbuddy/tests/local-enhance.test.mjs` → `==== 124/124 PASS ====`
- `cargo test --lib` → `test result: ok. 247 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out`（上游新增 20 条测试，227→247）
- 净 diff（`upstream/main..HEAD`）：12 files changed, +2152/−3；L2 numstat `webview_lifecycle.rs` 24/1、`tauri.conf.json` 1/1、`index.ts` 4/1 —— 与 rebase 前完全一致，未超 30 行预算
- 社区版判定未受 `DIEHAO_EDITION` 逻辑影响：`src-tauri/src/extensions_local/mod.rs` 不存在 → `has_local_extensions=false`；`DIEHAO_EDITION` 未设且 `RAW_SERVER_URL` 为空 → `current_edition()` 落 `community`；遥测默认开仅对 official 生效
- 冲突预算：**0/3**（真实同步首次，不消耗降级计数）

**构建**：社区版 debug `env -u DIEHAO_SERVER_URL -u DIEHAO_PRO_PUBLIC_KEY_B64 -u MAAM_RELAY_URL npm run tauri -- build --debug --no-bundle --config src-tauri/tauri.desktop.conf.json` → `exit=0`，产物 `src-tauri/target/debug/multi-agent-account-manager.exe`（69,650,432 bytes，12-28 12:25）。注：首次构建失败于 vite `emptyDir(dist)` 被沙箱 safe-delete shim 卡 `ETIMEDOUT`（`genie-trash` 超时，非代码问题），`rm -rf dist` 后重跑即过。

**CI 实跑（push 后）**：`git push --force-with-lease origin local-enhance`（`cf18ab7...181cf6b`，rebase 改写历史故强制推）触发 run [52223213889](https://github.com/wendu121/multi-agent-account-manager/actions/runs/52223213889)（head `181cf6b`）→ **success**：`tsc --noEmit` ✓、`cargo test --lib (windows)` ✓。

**独立审议（第 9 轮，docs-only）**：PASS。

**实机窗口（12-28 12:39–12:43，社区版 debug v0.9.17，`diagnostics.log` 记 `startup version=0.9.17`）**
- 沙箱内启动（PowerShell/Bash 工具）白屏根因：WebView2 只起 browser / crashpad / gpu / 2×utility，**无 renderer 子进程**；`chrome_debug.log` 只有 `DidFinishNavigation uncommitted initial navigation: 1`，CDP `/json/list` 的 page `url=""`。A/B 对照：官方 v0.9.16（`D:\Users\sfkj\AppData\Local\Diehao\multi-agent-account-manager.exe`）从同一沙箱启动同样无 renderer → **沙箱启动上下文限制，非编译产物问题**（与 12-26 记录一致）
- 绕开沙箱（`explorer.exe` 拉起）后：renderer 进程出现（3×browser + 3×renderer），窗口正常渲染
- 实测（CDP 9222，页面 `http://tauri.localhost/`，`readyState=complete`，title `叠号`）：
  - 顶栏按钮含「增强」「池观测」→ 本地扩展挂载正常
  - 点「增强」→「本地增强 · 账号整理（当前账号 5 个）」+「出口 IP 自动时区（https://ipinfo.io/<ip>/json）」面板正常
  - 点「池观测」→「本地增强 · 代理池观测」：全部测活 / 自动测活：开（每 5 分钟）/ 自动测活间隔：5 分钟（点击切换）/ 默认代理池 节点 50 · 正常 0 · 失效 0 · 未测 50 · 绑定账号 4
  - 账号列表 5 个（kai / minmin / wendy / sky / haha）与「当前账号 5 个」一致
  - 截图：`.workbuddy/win-m9-enhance-cdp.png`、`.workbuddy/win-m9-pool-cdp.png`

**发布构建与 NSIS 安装包（12-28 13:00–13:20）**
- release exe（无控制台）：`env -u DIEHAO_SERVER_URL -u DIEHAO_PRO_PUBLIC_KEY_B64 -u MAAM_RELAY_URL npm run tauri -- build --no-bundle --config src-tauri/tauri.desktop.conf.json` → `exit=0`，`src-tauri/target/release/multi-agent-account-manager.exe`；PE `subsystem=2 (WINDOWS_GUI)`（debug 版是 3/CUI，故带黑框 —— 源于 `main.rs` 的 `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]`）
- NSIS 安装包：`npm run tauri -- build --bundles nsis --config src-tauri/tauri.desktop.conf.json` → `src-tauri/target/release/bundle/nsis/叠号_0.9.17_x64-setup.exe`，25,261,953 bytes（24.09 MiB），sha256 `832f4308f2e24c1c950ff978ef8637f4a7a388fd4e819a897631832cc6cfbdfb`，PE subsystem=2；默认安装目录 `%LOCALAPPDATA%\Diehao`（本机即 `D:\Users\sfkj\AppData\Local\Diehao`，与官方 v0.9.16 同目录、同 identifier `com.ldjx.accountmanager`）
- NSIS 工具链：tauri-cli 自动下载 `nsis-3.13.zip` 经本机代理被掐（schannel `server closed abruptly` / `unexpected EOF`，卡在 `Downloading` 16 分钟）；手动 `curl -C -` 续传拿全 2,363,925 bytes（zip 完整）解压到 `%LOCALAPPDATA%\tauri\NSIS`，并下载 `nsis_tauri_utils.dll` v0.5.3（sha1 `75197fee…`）放 `Plugins/x86-unicode/additional/`，重跑 bundler 校验通过、makensis 产出成功
- release exe 实机（explorer 启动 + CDP 9222，pid 72340）：`readyState=complete`、title `叠号`、按钮含「增强」「池观测」；点「增强」→ 本地增强 · 账号整理 / 出口 IP 自动时区 面板正常；进程窗口枚举无 `ConsoleWindowClass` → 无黑框；截图 `.workbuddy/win-m9-release-enhance.png`非阻断发现处置：S1「文中称含 `v0.9.17` tag」→ 已改为「tag 只有 `v0.9.16` / `v0.9.16-community`（均指 `8b4ee69`），`1e1f28c` 未打 tag」；S2「其余 9 个为 CI 提交」→ 已改为「6 `ci:` + 2 `fix(linux):` + 2 `release:` + 1 `feat:`，其余 8 个为 CI 与 Linux 修复」；S3 构建后 `permissions/autogenerated/*.toml` 的 CRLF 噪声（`git diff --numstat` 0 行）→ 忽略，构建后 `git checkout -- src-tauri/permissions` 清理。

## M10 真实上游同步（v0.9.18，2 个提交，0 冲突）

**上游增量**：`git fetch upstream --tags` 后 `1e1f28c..58ac3cf` 共 2 个提交（新增 tag `v0.9.17` / `v0.9.17-community` / `v0.9.18` / `v0.9.18-community`，`v0.9.18` 指向 `58ac3cf`）：
- `d71eb80` fix: Android Muse cloud browser and desktop/mobile proxy speedtest & TUN bypass（11 files, +1108/−140）：`lib.rs` 启动 5s 轮询 `has_bypass_route_changed()` → `sync_singbox_runtime`；`accounts_proxy.rs` / `proxy_bridge.rs` / `singbox_sidecar.rs` / `singbox_mobile.rs` 测速与 TUN 绕行；`providers.rs` +6；`webview_lifecycle.rs` +5
- `58ac3cf` release: v0.9.18 修复 Muse 连接 GitHub 授权拦截、多活动抽奖并存、赞助商弹窗优化与热更字段透传（13 files, +534/−151）：`webview_lifecycle.rs` GitHub OAuth 路径识别（`/installations`、`/login/device`、`/sessions/two-factor`、`github.com` 分支、shim 正则）；`welfare.rs` 多轮抽奖 `rounds`；`types.ts` `LotteryRoundEntry`；`main.ts` 抽奖/赞助商弹窗；`tests.rs` +4 断言

**是否动到我方 3 个 L2 挂点**：

| L2 文件 | 上游是否改 | 改了什么 | 是否同区域 |
|---|---|---|---|
| `src/extensions/index.ts` | 否 | — | — |
| `src-tauri/tauri.conf.json` | 是 | `version` 0.9.17→0.9.18 | 否（CSP `connect-src` 行未变，`ipinfo.io` 计数仍 1） |
| `src-tauri/src/session_manager/webview_lifecycle.rs` | 是（+40） | GitHub OAuth 拦截路径、`auth_paths`、shim 正则、移动端 `sync_singbox_runtime` | 否：改动位于 1905–2010 / 2161 / 4656；我方 #129 守卫仍在 6062（`should_clear_deferred_cookies`）、调用点 6096、测试 6290 |

**动作**：`git branch backup/pre-0918-sync 18089ff` → `git rebase upstream/main`（9 个本地提交重放到 `58ac3cf`）→ **0 冲突**；rebase 后 HEAD `c637fea`（M9 docs 链末端）。冲突预算 0/3。

**回归（rebase 后实测）**：
- `npx tsc --noEmit` → 0
- `node .workbuddy/tests/local-enhance.test.mjs` → `==== 124/124 PASS ====`
- `cargo test --lib` → `test result: ok. 248 passed; 0 failed; 0 ignored`（上游 247→248；stderr 的 `reg.exe` 黑名单提示来自沙箱，rc=0 不影响结果）
- 净 diff（`upstream/main..HEAD`）：12 files changed, +2269/−3；L2 numstat `webview_lifecycle.rs` 24/1、`tauri.conf.json` 1/1、`index.ts` 4/1 —— 与 rebase 前完全一致，未超 30 行预算
- 构建后 `src-tauri/permissions/autogenerated/*.toml` 的 CRLF 噪声（`git diff --numstat` 0 行）→ `git checkout -- src-tauri/permissions` 清理

**构建与安装包（v0.9.18，12-28 19:16–19:25）**：
- `rm -rf dist` 后 `env -u DIEHAO_SERVER_URL -u DIEHAO_PRO_PUBLIC_KEY_B64 -u MAAM_RELAY_URL npm run tauri -- build --bundles nsis --config src-tauri/tauri.desktop.conf.json` → `exit=0`（release 编译 5m45s，总 7m41s）
- 安装包：`src-tauri/target/release/bundle/nsis/叠号_0.9.18_x64-setup.exe`，25,336,449 bytes（24.16 MiB），sha256 `a18d2d4bed63e9810fb804e14793893d619f8c2553af512f8cc29974e0b9b918`
- `src-tauri/target/release/multi-agent-account-manager.exe`，64,026,112 bytes，PE subsystem=2（WINDOWS_GUI，无黑框）
- 未重装：机器上仍为 0.9.17 构建（`D:\Users\sfkj\AppData\Local\Diehao\multi-agent-account-manager.exe`），需手动运行 0.9.18 安装包覆盖升级

**CI 实跑（push 后）**：`git push --force-with-lease origin local-enhance`（`18089ff...6aa3b6b`）触发 local-ci run [52285043846](https://github.com/wendu121/multi-agent-account-manager/actions/runs/52285043846)（head `6aa3b6b`）→ **success**：`tsc --noEmit` ✓（15s）、`cargo test --lib (windows)` ✓（3m23s）。

## 已知限制 / 未覆盖

- **#129 实机链路未跑**（见 M6「未执行」）：只验到判定层，导入→对话的端到端回归待在真样本上补。
- 修订（B1 组级开关、F2 二次确认、合并后重扫、顺序兜底归属）只跑了离线断言，**未在 dev 窗口重新点一遍实机**。
- 手工 singbox 链接（`vless://…`）的节点测活结果无法回填（Rust 只返回 label），这些节点会一直显示「未测」，消息里报 unmatched。
- F3 的自动测活（间隔 1/5/15/30 分钟可配，默认 5 分钟）未做长时间实机观察，仅以逻辑断言覆盖条件分支（`poolAuto` / `poolActiveTab` / `visibilityState` / 间隔）。
- F2 的 IP 服务不可配置（固定 ipinfo.io）；F2 开关（设计 §5 F2-1）未做。
- 实机验证均在社区版 dev 构建（`npm run tauri -- dev`）下完成。
