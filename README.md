# Foxit GPT Reader | 福昕 GPT 阅读助手

在福昕高级 PDF 编辑器 Windows 版内使用独立 GPT 侧栏，引用 PDF 文本、公式截图和图表提问。
通过 OpenAI 官方 Sign in with ChatGPT 授权，使用自己的符合条件的 ChatGPT 账号与计划额度，无需 API Key。
独立个人非商业学习项目，不是福昕或 OpenAI 官方插件。

## 功能

- 原生阅读侧栏：选择 PDF 文本或粘贴截图，多处引用一起提问。
- 引用卡片支持编辑和删除，在 SDK 支持时可跳转到引用页。
- 从账户动态获取可用模型，流式回答，Markdown 和 KaTeX 公式渲染。
- 按 PDF 独立保存、恢复对话历史。
- 历史存储占用、截图数量与体积统计；按 PDF 确认清理历史截图，保留文字问答。
  统计值是序列化数据估计，不是物理磁盘占用。

## Windows 安装

已验证环境：Windows 11、福昕高级 PDF 编辑器 2026.1 x64、匹配的 JavaScript Plug-in Manager、
Node.js 24。最低 Node.js 22；其他福昕版本/架构尚未验证。

1. 安装 [Node.js 22 或更新版本](https://nodejs.org/en/download)。
2. 在 [福昕官方开发者商店](https://developers.fuxinsoft.cn/store/) 下载与编辑器版本和架构匹配的
   JavaScript Plug-in Manager（.fzip）。在福昕帮助/插件管理中安装并重启编辑器。
3. 将本项目解压到固定目录。双击 **Setup.cmd**，首次需要联网安装锁定的 npm 依赖、准备资源，
   从福昕官方 CDN 下载 SDK 1.0.4 并校验完整性。
4. 双击 **Start-Reader.cmd**。保留服务窗口，仅监听 http://127.0.0.1:17837/。
   停止服务可以按 Ctrl+C。
5. 在 JavaScript Plug-in Manager 中选择 **plugin/manifest.json** 安装/加载插件。
   点击功能区「GPT 阅读」→「GPT 阅读助手」。
6. 点击 Continue with ChatGPT / 登录，在系统浏览器完成官方授权。
   模型、额度与服务资格由 OpenAI 决定，使用自己的账号，不保证所有账号或地区均可用。

Windows ZIP 含预编译授权模块，但首次 Setup 仍需要联网；源码 ZIP 同样可运行 Setup
（额外编译 TypeScript）。不分发福昕 SDK 或插件管理器，也不包含实际账号、个人 PDF 或聊天数据。

## 使用

在 PDF 中选择文字并点击引用；公式和图片可使用系统截图，确认后 Ctrl+V 或点击粘贴截图。
支持最多 12 条引用、最多 4 张图，每张 5 MB 以内，合计约 14 MB 请求限制。
写好问题发送。打开历史存储管理，查看各 PDF 的历史与截图统计。
清理指定 PDF 的历史截图需要确认，保留文字和页码，不修改原 PDF，不会撤回已发送给模型的数据。

## 常见问题

- 侧栏空白：确认服务正在运行；检查 http://127.0.0.1:17837/ 是否可访问，
  插件管理器版本是否匹配。普通浏览器可手动粘贴，但无法读取福昕原生选区。
- 端口占用：先关闭已有阅读助手服务，不要强行结束未知进程。
- SDK 下载失败：从官方地址
  https://cdn-sdk.fuxinsoft.cn/plugin-sdk/download/2026.1.0/1.0.4/foxit.umd.min.js
  下载到 public/foxit.umd.min.js，再运行 Setup.cmd 校验。
  SHA-256: 0a8ce43e5742c02380ff78d472bb0acf31aa056f0d000994a73594e3ea138d24
- 登录失败：根据官方授权页检查账号与服务资格，不要分享凭证或绕过授权与额度限制。

## 开发和测试

Windows + Node.js 22+，在项目目录执行：

    npm ci --ignore-scripts
    npm run build
    npm run setup:sdk
    npm test
    npm start

测试使用模拟模型，不消耗实际 GPT 额度。DPAPI 和回环测试需要 Windows。
GitHub Actions 提供 Windows 构建和测试工作流。

- plugin/：福昕插件清单和图标
- public/：侧栏 UI、引用/历史逻辑
- server.mjs / dpapi.mjs：本地服务及 Windows 凭据保护
- vendor/siwc-local/：授权 DevKit 源码与许可
- scripts/：构建和 SDK 完整性校验
- tests/：应用自动测试

## 隐私和许可

只在发送提问时提交引用及必要的上下文，不上传整份 PDF；独立于既有 ChatGPT 聊天。
凭据通过 Windows DPAPI 加密，历史及截图存于本地 WebView 数据库。
详见 [SECURITY.md](SECURITY.md)。

独立应用源码采用 [非商业许可证](LICENSE)；DevKit 及本地修改采用
[OpenAI DevKit 非商业许可证](vendor/siwc-local/LICENSE)。
不是 OSI 开放源代码许可证，不授予商业使用权。
服务使用及品牌另受各自条款约束。详见 [第三方声明](THIRD_PARTY_NOTICES.md)。

## English summary

Independent noncommercial PDF study assistant with a native Foxit sidebar,
text/image citations, per-document conversation history, screenshot statistics and cleanup.
Windows; Node.js 22+ and matching Foxit JavaScript Plug-in Manager required.
Run Setup.cmd, then Start-Reader.cmd, and load plugin/manifest.json in Foxit.
Sign in with your own eligible ChatGPT account. Not an official Foxit or OpenAI product.
