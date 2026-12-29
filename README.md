# AI娘网页翻译 · AiChan Web Translator

又快又准的 Chrome (MV3) 网页 AI 翻译扩展程序，支持多协议 AI API 接入、自动拉取模型列表、可视区优先并发翻译、无损双语/替换切换、划词查词卡片，以及 **8 位 AI 娘皮肤 + 极简纯净模式**（可随当前 API 自动变身）。

## 核心特性

- **多协议 AI API & 自动获取模型**
  - 内置 12 套预设：DeepSeek、SiliconFlow、OpenRouter、Groq、Gemini（OpenAI 兼容 / 原生）、Claude 原生、Ollama 本地、Qwen 通义千问、Kimi 月之暗面、Grok xAI、自定义兼容接口。
  - 支持多 Profile 快速切换（例如分别配置「快翻」和「精翻」模型），支持一键 **测试连接** 与延迟检测。
  - 填好 Base URL 与 API Key（Ollama 可留空）后 **自动拉取可用模型列表**，支持关键词筛选与手动刷新。
- **又快又准的翻译引擎**
  - 可视区优先 `IntersectionObserver` 调度 + 多段落 `<t id="N">` 结构化打包并发。
  - 缺漏段落与丢占位符单条自动重译容错；自动剥离 `<think>` 推理块。
  - 内存 LRU + IndexedDB 双层持久化缓存（命中秒出、不重复消耗 Token）。
  - 按批次智能过滤并注入 **术语表（Glossary）**；内置常见缩写 / AI 模型名 / 品牌 / 数值单位保护规则（如 `AI`、`LLM`、`API`、`Gemini Helium`、`Claude`、`DeepSeek`、`tok/s` 等）。
  - 并发池 + 并发去重 + `429/5xx` 退避重试 + 标签页级中断控制。
- **全能增强阅读体验**
  - **双语对照 / 仅译文 / 原文** 三模式零重请求无损切换；仅译文模式下自动补翻独立导航链接、按钮与指标标签（避免导航粘连）。
  - 5 种译文样式（柔和 / 竖线 / 虚线 / 模糊悬停揭晓 / 纯净）及字号比例、透明度实时调节。
  - 智能跳过 `code` / `pre` / `textarea` / `input` / `contenteditable` / `.notranslate`，支持自定义 Ignore CSS 选择器。
  - SPA 动态网页增量监听（X / Reddit / GitHub 等）。
  - 按住修饰键（默认 `Alt`）悬停单段速翻。
  - Shadow DOM 隔离的 **划词查词卡片**（音标、词性、释义、例句、复制、输入框原位替换）与 **可拖拽四态表情悬浮球**（待机 / 翻译中 / 完成 / 异常）。
  - 智能双向目标语言（默认外语 → 简体中文，中文 → 英文）；快捷键 `Alt+T` 切换双语/原文，`Alt+R` 循环模式。
  - 扩展重载后自动清理旧脚本并支持按需自动补注，避免 `Extension context invalidated` 报红。
- **9 套主题皮肤（跟随 API 自动变身）**
  - Gemini 娘（默认）、DeepSeek 娘、Claude 娘、GPT 娘、Qwen 娘、Kimi 娘、Grok 娘（暗夜主题）、Muse 娘、极简纯净模式（自适应浅/深色）。
  - 全部 48 张角色头像 / 立绘 / 四态表情 WebP 资源合计仅约 **516 KB**。
- **隐私与数据备份**
  - API Key 仅存储在本地 `chrome.storage.local`，不会上传到任何第三方。
  - 支持配置 JSON 导入导出（导出默认脱敏排除 API Key）。

## 本地构建与安装

需要 Node.js 18+（建议 Node 20/22/24）。

```bash
npm install
npm run typecheck
npm test
npm run build
```

加载到 Chrome：

1. 打开 `chrome://extensions/`
2. 开启右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**，选择构建生成的 `dist` 目录
4. 点击扩展图标右上角齿轮 → **API 接口**，填入你的 API Key（Ollama 本地模型可留空），自动获取模型并点击 **测试连接** 即可使用

> 提示：本地使用 **Ollama** 时若遇到跨域限制，请在启动前设置环境变量 `OLLAMA_ORIGINS=chrome-extension://*` 后重启 Ollama。
> Chrome 浏览器对本地加载的扩展会显示橙色「未打包的扩展程序」角标，属于正常现象，不影响任何功能。

## 目录结构

```text
src/
├── background/       # MV3 Service Worker、三协议适配器、并发队列、LRU+IDB 缓存、Prompt/Parser
├── content/          # 网页注入脚本、块提取、可视区调度、无损渲染、SPA 监听、悬浮球、划词卡
├── popup/            # 380px 扩展弹窗（状态联动、模式切换、快速换肤/接口）
├── options/          # 全功能设置页（API、皮肤与样式预览、翻译与术语表、缓存与备份）
├── components/       # 共享主题 Provider、CSS 变量映射与基础 UI 组件
└── shared/           # 类型契约、API 预设、语言检测、存储封装、9 套皮肤配置
public/
├── manifest.json     # Chrome MV3 清单
├── icons/            # 扩展图标（16 / 48 / 128 px）
└── skins/            # 8 位 AI 娘 WebP 素材（avatar / hero / idle / translating / done / error）
scripts/
└── extract_skins.py  # 从本地 ai-chan-sheets 设定板提取并压缩 WebP 皮肤与图标的脚本
```

## 版权与署名说明（非商业二创）

本项目代码按个人学习与非商业交流用途分享。`public/skins/` 中的角色形象与二创素材仅用于免费、非商业的主题皮肤展示，**不得商用**：

| 皮肤 | 原作 / 来源署名 | 说明 |
| --- | --- | --- |
| Gemini、DeepSeek、Claude、GPT、Qwen、Kimi、Grok | **ZipZipPipe（胖次狐）** | 角色原设定版权归 ZipZipPipe 所有（<https://space.bilibili.com/4168597>），非商业二次创作，不得商用 |
| Muse | **B站「识知不失智」** | 原作品页标注“欢迎二创”（来源作者栏未标注，许可记录 `unknown`），非商业二次创作，不得商用 |
| 极简纯净模式 | AiChan Web Translator | 内置配色方案，无外部角色图像资源 |

如原作者或权利人对本仓库中的任何角色素材有异议，请提 Issue，我会立即移除。
