# 映页

Windows 桌面工具：贴一篇文案，做成竖版视频，或小红书、公众号、抖音、X、Instagram、TikTok 的图文。作品和图片都存在本机。

- 怎么用：[desktop/使用说明.md](desktop/使用说明.md)
- 公众号排版规则：[docs/公众号排版规则.md](docs/公众号排版规则.md)
- 流程规格：[docs/superpowers/specs/2026-12-21-桌面版制作与发布流程.md](docs/superpowers/specs/2026-12-21-桌面版制作与发布流程.md)
- 模块约定：[desktop/CONTRACT.md](desktop/CONTRACT.md)

## 在新电脑上运行

需要 Windows 和 Node.js。

```
cd desktop
npm install
npm start
```

检查用 `npm test`（单元测试）和 `npm run e2e`（真实窗口），打包用 `npm run pack`。

## 离线语音（不在仓库里）

本机配音用的 Kokoro 模型约 400MB，超过 GitHub 的单文件上限。从 [csukuangfj/kokoro-multi-lang-v1_1](https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_1) 下载全部文件，放进 `desktop/voice/`。视频测试和打包需要它；只用 MiniMax 配音时，日常运行可以不装。

MiniMax 密钥在软件的「设置」里填写，加密存在本机，不会进入仓库。
