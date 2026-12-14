# DSH 0.3.0-rc.2 升级跟进 —— dsh-connect-qoder

> 调研日期：2026-12-14
> 宿主：DSH Desktop **`0.3.0-rc.2`**（`@deepseek-ai/dsh` 及其 `dsh-*` 包版本一致）
> 插件：`@dmh2002/dsh-connect-qoder` **1.27.1 → 1.28.0**

## 零、结论

1.27.1 在 0.3.0-rc.2 上被宿主判定为 `incompatible-version`，直接原因是它声明的
`@deepseek-ai/dsh-*` peer 范围每一支的上界都停在 `<0.3.0-0`；运行中的 0.3.0-rc.2
落在所有分支之外。放宽范围只是第一步，跨 0.2.3 预发布线的其它变化也需要落地：

| 层 | 结论 | 改动 |
| --- | --- | --- |
| 兼容门禁 | peer 范围不含 0.3.0-rc.2 | dsh-* 统一为 `>=0.3.0-rc.2 <0.4.0-0`，并声明 `engines.dsh: ^0.3.0-rc.2` |
| 客户端运行时 | 宿主已运行 React 19 | react / react-dom / 类型声明升到 19.3 线 |
| 客户端包形态 | ui-slots 等改为动态插件包；`dsh-client-ui-settings-plugins` 已删除 | ui-slots 类型引用改 `/client`；删除已删除包的类型引用、inject 项与构建 external |
| 宿主类型 | `ResolvedPiAiProviderProfile` 新增必填 `requestImageBudgetCount` | 显式补宿主默认值 20 |
| pi-ai | 宿主提供 1.9.0（0.2.x 线为 1.3.0） | 开发依赖与 fixture 钉到 1.9.0；modern outgoing-body 用例全绿 |
| Node.js / CI | 0.3.0 要求 `^24.22.3 \|\| >=26.13.1` | `engines.node`、README 与 CI 的 `node-version` 同步到 24.22.3 |
| 失败分类器 | 夹具来自 0.2.2-rc.5 的旧签名 | 从 0.3.0-rc.2 的 app.asar 重提取 |
| 版本门禁测试 | 只断言 0.2.x 线 | 更新到 0.3.0 线并补 `engines.dsh` 断言 |

## 一、适用升级指南逐条核对

目标版本是 0.3.0-rc.2，插件上一轮显式验证的宿主是 0.2.2-rc.5，因此核对了
`v0.2.2-rc.5` 之后到 `v0.3.0-rc.2` 的指南。

| 指南 | 结论与处理 |
| --- | --- |
| `v0.2.3-alpha.2/react-19-client-runtime` | **适用**。宿主客户端从 React 18 升到 React 19；插件组件只使用 `createElement`、hooks 与 `createPortal`，类型检查按 React 19 通过，peer/dev/类型声明升到 19.3 线 |
| `v0.2.3-alpha.2/client-packages-dynamic-plugins` | **适用**。ui-slots / ui-primitives / ui-dockkit 改为 `immediately` 动态插件包；ui-slots 类型引用改 `/client`，Node 测试里把 `/client` 解析到 `src/client/index.ts` |
| `v0.2.3-alpha.2/theme-standard-prop`、`responsive-standard-props` | 不改运行时代码。插件组件由渲染器注入标准 props，不手工构造完整 `GlobalStandardProps` |
| `v0.2.3-alpha.2/general-settings-group-slots`、`slot-class-name-props`、`list-item-roots`、`factory-content-roots`、`hoc-slot-children-outlet` | 不涉及。插件使用 `settings.section` 等自己的槽，不替换内置通用设置行，也不依赖被调整的 DOM 选择器 |
| `v0.2.3-alpha.3/models-remote` | 不涉及。插件不调用 `remote.session.modelCatalog()` 或 `initializeDefaultModel()` |
| `v0.2.3-alpha.3/pi-ai-model-catalog`、`pi-ai-request-defaults`、`v0.2.3-alpha.4/pi-ai-1-9-model-catalog` | 不涉及内置目录条目。Qoder 是自定义 provider，模型列表来自自身目录；开发树与 fixture 升到 1.9.0 并复跑真实出站请求体用例 |
| `v0.2.1-alpha.3/plugin-engines-dsh` | **适用**。宿主先读 `engines.dsh`，因此新清单声明 `^0.3.0-rc.2` |
| `v0.2.1-alpha.2/plugin-install-over-installed` | 安装本地 link 副本时先移除已安装的 1.27.1，再安装 |
| `v0.2.2-rc.3/settings-section-plugins-page` | 该包在本轮升级前已被删除；这一轮把残留的类型引用、inject 项、peer/dev 声明与构建 external 一并删除 |
| 其它 session / agent / forge / cua / ptc / office / liveshare / rewind 指南 | 插件不 import 也不注册这些面，跳过 |

## 二、实测发现与改动

`ResolvedPiAiProviderProfile.requestImageBudgetCount` 是 0.3.0-rc.2 新增的必填字段。
插件的 `adapter.ts` 手工组装 profile，不走宿主的默认化逻辑，因此必须显式提供；这里
取宿主默认值 20，与 `requestImageMaxBytes` 等其它图片预算放在同一组常量里。

失败分类器在 0.3.0-rc.2 中变为 `classifyPiAiError(message, status, rawStopReason)`，
并把传输/超时措辞的识别拆到 `transportCode(message)`。`tests/fixtures/host-piai-classifier.json`
已从当前 app.asar 重新提取；插件自己的 shim 仍按 kind 返回对应的 HTTP 状态
（auth 401、限流/配额 429、非法请求 400、瞬时故障 502），测试确认文案净化与
状态码两条路径都保持原有分类结果。

ui-slots 的 `./client` 出口现在是浏览器模块加载器 bundle，Node 测试直接
`import` 会读到 `window.__ModuleLoader__` 而失败。按指南把 `SlotCore` 的测试 import
解析到包的 `src/client/index.ts`，生产构建保持 external 不变。

## 三、运行验证

- 重新调用插件列表：`@dmh2002/dsh-connect-qoder` 来源为工作区目录的 `link:`，`enabled: true`，
  不再带 `incompatible-version` 错误。
- 插件行 `include:dsh-connect-qoder` 为 `enabled: true`、`fiberPhase: active`。
- 客户端槽位实时检查：`settings.section` 中 `dsh-connect-qoder-client` 的
  `dsh-connect-qoder`（order 30）为 active；`conversation.input.model.label` 中
  `dsh-connect-qoder-client`（priority -101）为 active；`conversation.input.right`
  中 `dsh-connect-qoder-composer-credits`（order 4）为 active。
- 宿主路由 `/plugins/dsh-connect-qoder/usage?region=cn` 返回 401（宿主的登录门禁），
  不存在的同前缀路径返回 404，说明插件路由已经注册；未带宿主凭据，没有真正读取上游用量。
- 没有用真实 Qoder 账号登录并发送对话请求；出站请求体由 pi-ai 1.9.0 fixture 与现有
  适配器测试覆盖。

## 四、复核命令

在插件目录内运行：

```sh
pnpm install
pnpm run check
node scripts/extract-host-classifier.mjs --check --asar <app.asar 路径>
```

`pnpm run check` 包含两套 TypeScript 配置、vitest 与 tsdown 构建。宿主升级后，若
分类器夹具的 `--check` 失败，按脚本提示从新的 app.asar 重提取即可。
