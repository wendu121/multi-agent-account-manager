# 本地增强（local-enhance）说明

自用 fork 的增强层，全部代码位于 `src/extensions/local/`（L0，新文件）。
上游核心文件只动了 3 个（L2，预算上限 3）：`src/extensions/index.ts`、`src-tauri/tauri.conf.json`、`src-tauri/src/session_manager/webview_lifecycle.rs`（仅 1 处 `// [local] fix #129` 守卫 + 1 个纯函数 + 1 个 `#[cfg(test)]` 模块）。

> 上游 `.gitignore` 忽略了 `src/extensions/local/`，本 fork 不改 `.gitignore`（省 L2 名额）：
> 该目录被 `.gitignore` 忽略，入库一律用 `git add -f src/extensions/local/<file>`（已跟踪文件的改动直接 `git add -f` 或 `git add -u src/extensions/local` 均可；`git add` 不带 `-f` 会报 ignored）。

## 功能

| Tab | 功能 | 说明 |
|---|---|---|
| 增强 | 重复账号扫描 / 合并 | 三级判据：同 UUID（强，不合并）→ 同邮箱（中）→ 同别名（弱）。**弱判据组默认不参与合并**，需逐组点「参与合并」；合并需点两次确认；合并后按最新快照重扫。差异预览列：保留 / 别名 / 邮箱 / 分组 / 时区 / 代理池 / 额度 / 创建时间 / UUID |
| 增强 | 导出 CSV 报告 | 导出重复分组清单（proxyUrl 已脱敏；`=`/`+`/`-`/`@` 开头的字符串前置单引号，防表格公式注入） |
| 增强 | 按出口 IP 补时区 | 只挑「配了代理且时区为空」的账号；点两次确认后逐个测出口 IP → 查归属地 → 写 IANA 时区。写入前复查时区仍为空，不覆盖已有值 |
| 池观测 | 代理池节点可观测 | 列出各池节点（手填 + 已启用订阅节点）、绑定账号数；「全部测活」逐池调用 `test_proxy_pool`，失效标红并显示原因；自动测活默认 5 分钟，间隔可切 1/5/15/30 分钟（存 `localStorage` 键 `local-enhance.poolIntervalMin`；仅当页面可见且停在池观测 tab 时跑）。**只读观测，不做自动换 IP** |

## 出站请求清单（本地增强引入的部分）

| 时机 | 目标 | 内容 | 说明 |
|---|---|---|---|
| 点「按出口 IP 补时区」且真正执行写入时 | `https://ipinfo.io/<出口IP>/json` | 仅出口 IP（URL 路径） | 只取 `timezone` 字段；不带任何账号标识 / Cookie / 别名。CSP `connect-src` 已加 `https://ipinfo.io` |
| 点「全部测活」/ 自动测活 | 无新增外部请求 | — | 复用官方 `test_proxy_pool` 命令，探测目标由上游决定 |

其余网络行为（账号平台登录、GitHub 更新检查等）与上游社区版一致，本扩展不新增任何遥测 / 公告 / 赞助商请求。

## 已知限制

- 池观测的结果归属三级：① 原始代理行精确等于返回的 `proxy`；② 端口范围（`host:8000-8010`）按 Rust 同规则展开后匹配；③ 按返回顺序回填（Rust 展开后返回顺序与输入一致，覆盖缺 scheme / 尾斜杠等非规范写法）。
  **手工 singbox 链接（`vless://…` 等）例外**：Rust 走订阅通道，返回的 `proxy` 是 `[PROTOCOL] node.name` 形式的 label，前端对不上 → 该节点保持「未测」，并在消息里如实报「另有 N 条结果无法对应到节点」。
- 自动测活的 5 分钟定时未做长时间实机观察。
- 去重只做「删除多余账号」，不合并 alias / groupName 字段。
