# dsh-plugin-mote

为 **DeepSeek Harness (DSH)** 打造的 [`slavingia/mote`](https://github.com/slavingia/mote) 风格插件：保留 DSH 原生工具与界面，引入 `mote` 的**上下文按需拉取**、**可控自进化**以及面向 DSH 多工具场景优化的**累计反思触发 + 搜记忆预设 + 原生可视化设置页**。

零第三方运行时依赖、零构建步骤，纯 Node.js ESM + DSH Web Client lazy-CJS，即装即用。

---

## 核心特性

1. **纯文本 + Git 的 Home 目录（默认 `~/.mote-dsh`）**
   - `SOUL.md`：用户维护的人设与语气（Agent 绝不擅自改写）。
   - `BODY.md`：Agent 维护的持久记忆，长度不限，但**只有顶部 `bodyInPrompt`（默认 4,000）字符**随会话注入 System Prompt，倒逼高频事实置顶、其余按需检索。
   - `skills/<subject>/SKILL.md`：一主题一文件夹，严禁列出 `skills/` 全目录；发现错误原地修改，超长拆子文件并从 `SKILL.md` 链接。
   - `problems/<name>.md`：未解决/卡住的任务记录，解决后移入对应 skill 并删除。
   - **安全 Git 自动提交**：每轮 `turn/end` 自动提交变更（采用 `INERT` 参数禁止恶意 git hook，强制排除 `.env`、`*.env` 与计数器文件），随时 `git log -p` / `git revert`。

2. **原生可视化插件设置页（热生效，无需重启）**
   - 自动挂载到 DeepSeek Harness 的 **设置 → Mote 记忆** 与 **插件 → `dsh-plugin-mote`** 配置页，支持浅/暗主题与中英文自动切换。
   - 顶部自带实时运行状态卡（目录、Git 状态、`BODY.md` 字符占用、Skills/Problems 数量、当前累计工具调用次数、最近提交记录，以及「刷新状态 / 归零工具计数 / 立即 Git Commit」按钮）。
   - 修改配置原子落盘到 `<dshHome>/mote.json`，保存即热生效。

3. **可自定义的搜记忆策略（`mote_recall`）**
   - **开头和压缩后搜（默认推荐）**：仅在新会话开始及检测到上下文压缩（`compaction/summary`）后触发检索并注入一次性压缩提醒，普通中间追问不重复搜。
   - **每一次都搜**：原版 `mote` 策略，每轮任务开始前均先检索。
   - **让模型自主判断（三档倾向）**：支持选择 **较少触发（low）** / **正常触发（normal）** / **较多触发（high）**。

4. **适配 DSH 多工具生态的累计反思机制（Reflection）**
   - DSH 工具调用比原版 4 工具更细碎，默认采用 **`session` 会话内跨轮累计模式**，累计工具调用达到 **`80` 次**（可自由调节）时在 `agent/turn-stopping` 通过 `agent.steer()` 热缓存反思一次并归零计数器。
   - 支持 4 种计数方式：**会话内跨轮累计（`session`）** / **跨会话全局累计持久化（`global`）** / **单轮计数原版模式（`turn`）** / **关闭（`off`）**。
   - 支持配置 **反思冷却轮数（`learnCooldownTurns`）**、**单文件行数/字符预算** 与 **自定义反思补充规则（`customLearnGuidance`）**。

5. **Session 内严格冻结 System Prompt（护住 KV Cache）**
   - 默认在单个会话内冻结 System Prompt，会话中途对 `BODY.md` / `skills/` 的修改留到下个新会话或压缩后生效，最大化 Prompt Cache 命中率（也可在设置页关闭）。

---

## 安装到 DeepSeek Harness

### 方式一：从 npm 直接安装（推荐，支持 DSH 自动检测版本更新）

```sh
# 替换 <your-profile>（如 desktop 或 web）
dsh plugin --profile <your-profile> add dsh-plugin-mote
```

> 桌面版用户注意：使用命令行 `--profile desktop` 时，请先完全退出 DeepSeek Harness Desktop（含系统托盘）再执行安装；或直接在桌面端 **设置 → 插件** 页面填入 `dsh-plugin-mote` 安装。

### 方式二：从 GitHub 安装

```sh
dsh plugin --profile <your-profile> add github:cnyac/dsh-plugin-mote
```

### 方式三：从本地目录安装

```sh
dsh plugin --profile <your-profile> add ./dsh-plugin-mote
```

验证挂载配置（不启动应用）：

```sh
dsh --profile <your-profile> --dump-config
```

卸载：

```sh
dsh plugin --profile <your-profile> remove dsh-plugin-mote
```

---

## 全部可配置项

推荐直接在 DSH 桌面端 **设置 → Mote 记忆** 中可视化修改并实时生效；也支持在 profile 的 `cordis.patch.yml` 中按 `id: dsh-mote` 配置默认值：

```yaml
- id: dsh-mote
  config:
    enabled: true
    homeDir: "~/.mote-dsh"                   # 也可用环境变量 MOTE_HOME 覆盖
    bodyInPrompt: 4000                       # BODY.md 头部常驻字符预算（200-32000）
    freezePromptPerSession: true             # 会话内冻结 Prompt 保 KV Cache
    recallPolicy: "session_and_compaction"   # session_and_compaction | always | auto
    recallAutoLevel: "normal"                # auto 模式倾向: low | normal | high
    recallLimit: 5                           # 单次 mote_recall 返回最大窗口数（1-20）
    recallWidth: 1200                        # 单窗口最大字符数（200-6000）
    learnMode: "session"                     # session | global | turn | off
    learnAfter: 80                           # 触发反思的工具调用门槛（0 = 关闭）
    learnCooldownTurns: 2                    # 两次自动反思之间最少间隔轮数
    readLinesLimit: 300                      # 反思时提示的单文件建议行数上限
    outputCap: 8000                          # 反思时提示的单次读取字符上限
    customLearnGuidance: ""                  # 可选自定义反思补充规则
    autoGit: true                            # 每轮结束自动安全 Git Commit
    promptOrder: 120                         # systemPrompt.section 排序权重
```

---

## 配套 CLI 工具

```sh
node bin/dsh-mote.mjs init            # 初始化 ~/.mote-dsh 及 Git
node bin/dsh-mote.mjs status          # 查看 BODY 预算、Skill 数、累计调用与近期提交
node bin/dsh-mote.mjs recall "关键词"  # 命令行直接测试 recall 检索
node bin/dsh-mote.mjs log 10          # 查看最近 10 次自进化提交记录
node bin/dsh-mote.mjs diff            # 查看未提交变更
```

## 运行测试

```sh
node --test test/mote-plugin.test.mjs
```
