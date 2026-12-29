# dsh-plugin-mote

为 **DeepSeek Harness (DSH)** 打造的纯正 [`slavingia/mote`](https://github.com/slavingia/mote) 风格插件：保留 DSH 原生工具与界面，引入 `mote` 的**上下文按需拉取**与**可控自进化**机制。

零第三方运行时依赖，纯 Node.js ESM，即装即用。

## 核心特性（100% 忠实于 mote 原生做法）

1. **纯文本 + Git 的 Home 目录（默认 `~/.mote-dsh`）**
   - `SOUL.md`：用户维护的人设与语气（Agent 绝不擅自改写）。
   - `BODY.md`：Agent 维护的持久记忆，长度不限，但**只有顶部 4,000 字符**随每次新会话注入 System Prompt，倒逼高频事实放顶部、其余按需检索。
   - `skills/<subject>/SKILL.md`：一主题一文件夹；严禁列出整个 `skills/` 目录；发现错误原地修改、超过单次读取上限自动拆子文件并从 `SKILL.md` 链接。
   - `problems/<name>.md`：未解决/卡住的任务记录，解决后移入对应 skill 并删除，不污染记忆。
   - **安全 Git 自动提交**：每轮 `turn/end` 自动将变更提交到本地 Git（使用 `INERT` 参数禁止恶意 git hook，并强制排除 `.env` / `*.env` 密钥文件），随时可 `git log -p` / `git revert`。

2. **Session 内严格冻结 System Prompt（护住 Prompt Cache）**
   - 通过 `ctx.systemPrompt.section()` 在每个会话首次组装时生成并冻结快照。
   - 会话期间修改 `BODY.md` / `skills/` 不会中途刷新当前会话的 Prompt，直到下一个新会话生效，确保整场对话持续命中 KV Prompt Cache。

3. **极简工具面：仅新增 1 个 `mote_recall` 工具**
   - 读写/编辑直接复用 DSH 原生文件工具，不增加多余 CRUD 工具。
   - `mote_recall` 完整移植自 `mote/recall.py`（纯 Node 跨平台实现，支持 Windows + 中英文检索）：
     - 自动排除 `SOUL.md`、`calendar/`、`sessions/`、`.git/`；
     - 按命中词数与密度排序，仅返回匹配行窗口（前 2 后 6 行），附带文件头与所属 `SKILL.md` 入口头部摘要。

4. **热缓存 `learn_after` 自我反思**
   - 监听 `tools/result` 统计本轮工具调用次数；
   - 当本轮完成且工具调用次数 `>= learnAfter`（默认 `8`）时，在 `agent/turn-stopping` 通过 `agent.steer()` 触发一次热缓存反思，让 Agent 自行决定把高价值经验/纠错原地写入 `skills/` 或 `BODY.md`，绝大多数日常对话直接 `nothing to keep`。

## 安装到 DeepSeek Harness

### 方式一：从 GitHub 直接安装

```sh
# 替换 <your-profile>（如 desktop 或 web）
dsh plugin --profile <your-profile> add github:cnyac/dsh-plugin-mote
```

> 桌面版用户注意：使用 `--profile desktop` 时，请先完全退出 DeepSeek Harness Desktop（含系统托盘）再执行安装命令，安装完成后重新启动应用即可生效。

### 方式二：从本地目录安装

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

## 自定义配置

在对应 profile 的 `cordis.patch.yml` 中按 `id: dsh-mote` 覆盖任意配置项：

```yaml
- id: dsh-mote
  config:
    enabled: true
    homeDir: "~/.mote-dsh"   # 也可用环境变量 MOTE_HOME 覆盖
    bodyInPrompt: 4000       # BODY.md 进入 System Prompt 的头部字符上限
    learnAfter: 8            # 单轮工具调用达到几次后触发反思（0 = 关闭）
    readLinesLimit: 300      # 反思时提示的单文件建议行数上限
    outputCap: 8000          # 反思时提示的单次读取字符上限
    autoGit: true            # 自动 git init 并在每轮结束时自动 commit
    promptOrder: 120         # systemPrompt.section 排序值
    recallLimit: 5           # mote_recall 默认返回窗口数
    recallWidth: 1200        # 每个窗口最大字符数
```

## 配套 CLI 工具

```powershell
node bin/dsh-mote.mjs init            # 初始化 ~/.mote-dsh 及 Git
node bin/dsh-mote.mjs status          # 查看 BODY 预算、Skill 数与近期提交
node bin/dsh-mote.mjs recall "关键词"  # 命令行直接测试 recall 检索
node bin/dsh-mote.mjs log 10          # 查看最近 10 次自进化提交记录
node bin/dsh-mote.mjs diff            # 查看未提交变更
```

## 运行测试

```powershell
node --test test/mote-plugin.test.mjs
```
