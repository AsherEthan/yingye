# 映页

Windows 桌面工具：贴一篇文案，做成竖版视频，或小红书、公众号、抖音、X、Instagram、TikTok 的图文。作品和图片都存在自己的电脑上。

## 下载

到 [Releases](https://github.com/AsherEthan/yingye/releases/latest) 下载 `yingye-windows-x64.zip`，全部解压后双击「映页.exe」，不用安装。

- 需要 64 位的 Windows 10 或 11。
- 软件没有代码签名，第一次打开时 Windows 可能提示「未知发布者」，点「更多信息」→「仍要运行」。
- 软件不登录任何平台账号，也不会自动发布，成品导出后由你自己上传。

## 能做什么

- **视频**：文案自动拆成分镜，配上旁白、字幕和垫乐，导出 1080 × 1920 的 MP4，附封面、字幕文件和发布文案。可以一次做多篇。
- **图文**：一份原稿做出六个平台的版本，各平台可以单独改。
- **配音**：自带离线语音，不收费。也可以填自己的 MiniMax 密钥。
- **AI 写稿（可选）**：在「设置 → AI 服务」里选 DeepSeek、Kimi、通义千问、智谱、豆包、OpenAI、Claude、Gemini 等，填自己的密钥，或用本机的 Ollama。
- **发布前核对**：标出数字、绝对化说法和还没确认能否公开的图片。

不填任何密钥就能做图文和视频。密钥加密存在本机，只发给你选的那家服务。

详细用法见[使用说明](desktop/使用说明.md)。

## 从源码运行

需要 Windows 和 Node.js。

```
cd desktop
npm install
npm start
```

检查用 `npm test`（单元测试）和 `npm run e2e`（真实窗口），打包用 `npm run pack`。模块约定见 [CONTRACT.md](desktop/CONTRACT.md)，公众号排版规则见 [docs/公众号排版规则.md](docs/公众号排版规则.md)。

离线语音模型约 400MB，不在仓库里。从 [csukuangfj/kokoro-multi-lang-v1_1](https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_1) 下载全部文件，放进 `desktop/voice/`。视频测试和打包需要它。

## 第三方组件

见[第三方许可](desktop/第三方许可.md)。

## 许可证

映页按 [GPL-3.0](LICENSE) 发布：可以自由使用、修改和分发，分发修改过的版本时要同样公开源码。
