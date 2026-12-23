# 映页桌面版 · 模块约定（第一次交付）

规格见 `../docs/superpowers/specs/2026-12-21-桌面版制作与发布流程.md`。本文只定模块边界和数据格式。改接口先改本文。

## 分工

| 目录或文件 | 负责 | 说明 |
| --- | --- | --- |
| `core/model.cjs`、`core/migrate.cjs`、`core/platforms.cjs` | Claude | 数据结构、平台稿跟随规则、旧草稿迁移 |
| `renderer/`、`main/main.cjs`、`main/preload.cjs`、`main/ai.cjs` | Claude | 窗口、界面、画布出图、可选 AI |
| `core/review.cjs` | Codex | 发布前核对规则，纯函数 |
| `main/store.cjs` | Codex | 磁盘存储、素材、快照、导出落盘 |
| `tests/<模块>.test.cjs` | 各自负责 | `node:test` |

- `core/` 是纯函数 CommonJS，不碰文件、DOM 和 Electron，会被 esbuild 打进界面，也会被主进程直接 require。
- `main/store.cjs` 只用 Node 内置模块，不 require electron，便于单独测试。
- 旧目录 `../local-studio` 只读，不修改。

## 作品格式 `project.json`（schemaVersion 2）

```js
{
  schemaVersion: 2, id, name, house: '', demo: false, createdAt, updatedAt,   // 时间为 ISO 字符串；house 是「所属专题」，沿用旧字段名
  platforms: ['xhs','wx','dy','x','ig','tt'],      // 已勾选，顺序固定
  kicker: '', kickerEn: '',                         // 栏目名，中文版和英文版各一个
  sources: { zh: {title, body, tags, rev, changed:{title,body,tags}}, en: 同左 },  // changed 是各字段最后改动时的 rev
  assets: { [assetId]: {id, hash, ext, name, width, height, bytes, publicOk, legacy} },
  // publicOk: null 未确认 / true 可公开 / false 不可公开。hash 为原文件 SHA-256 十六进制，ext 为 'jpg'|'png'|'webp'
  variants: { [platform]: {
    lang: 'zh'|'en',
    text: { title:{linked, value, baseRev}, body:{...}, tags:{...}, summary? },  // linked 为真时取原稿；切换语言时 revs 记各语言的 baseRev，页面的 alt 存另一种语言的图上文字
    pagesFrom: 'xhs'|null,                          // 跟随小红书的图序和版式
    pages: [ {id, assetId, style, title, caption, note, crop:{x,y,zoom}, after} ],   // pagesFrom 为空时使用
    overrides: { [pageId]: {title?, caption?, note?, crop?, after?} },           // 跟随时的单页差异
    showBrand, passthrough                          // passthrough 为真：导入的成品，图片原样导出
  } },
  reviews: { claims: { [claimKey]: {status:'ok', note:'', at, text} } },
  records: { [platform]: [ {snapshotId, exportedAt, dir, status:'exported'|'manual', url, publishedAt, changed, remark} ] }
}
```

`core/model.cjs` 提供 `resolve(project, platform)`，返回最终成品内容，其他模块只看这个结果，不自己处理跟随关系：

```js
{ platform, lang, title, body, tags, summary, kicker, showBrand, passthrough,
  pages: [ {id, assetId, style:'cinema'|'paper'|'plain', title, caption, note, crop, after} ] }
```

各平台真正会输出的字段：小红书、抖音、TikTok 输出 title、body、tags 和图上文字；公众号输出 title、summary、body、tags、每页 note，不输出图上文字；X 输出 body、tags，不输出 title 和图上文字（默认原比例图片，`style` 忽略）；Instagram 输出 body、tags 和图上文字。`style` 为 `plain` 或 `passthrough` 为真的页面没有图上文字。

## `core/review.cjs`（Codex）

```js
extractClaims(text)            // → [{text, hits:[{word, kind:'number'|'promise'}]}]，以完整一句为单位
claimKey({platform, field, pageId, text})  // → 稳定字符串
collect(resolvedList)          // resolvedList 为多个 resolve() 结果 → Claim[]
// Claim = { id, text, hits, places:[{platform, lang, field, pageId, pageIndex, key}] }
reviewState(project, resolvedList)
// → { claims:[{...Claim, confirmed, note}], images:[{assetId, publicOk, places:[{platform,pageIndex}]}],
//     limits:[{platform, level:'error'|'warn'|'ok', code, message}],
//     privacy:[{platform, field, pageId, message}],
//     total, done, blocked:[assetId], canExport, complete }
```

- 数字指价格、面积、距离、数量、年份、百分比等带单位或有指代的数字，中英文都要识别（㎡、平米、米、万、亿、元、分钟、ft、sq ft、m²、$、¥、%、中文数字加单位）。话题标签、`01 / 04` 这类页码、没有单位的孤立序号不算。
- 承诺类说法：全天、随时、永久、唯一、第一、最、绝对、保证、100%、顶级、稀缺、升值，英文 all day、always、guaranteed、only、best、No. 1、forever 等。避免误伤：「第一张图」「最近」「最后」「第一次」「only 作普通词」等常见情况要有测试。
- 规范化只统一全半角、空白和大小写。不能抹掉小数点、币种、单位和否定词。「甲款长 3.2 米」与「乙款长 3.2 米」必须是不同的键，「3.2 米」与「32 米」、「不能随时使用」与「能随时使用」也必须不同。
- 键关联平台、字段和页面实例。`collect` 把文字完全相同的声明合并成一条并列出全部位置，`confirmed` 要求所有位置的键都已确认，这样新增的位置会重新要求确认。
- 移动句子位置（同一字段内）不影响键。
- `limits` 规则：小红书标题 20 字、正文 1000 字、图 18 张；抖音图 35 张；X 280 计数单位（用 `twitter-text`）、图 20 张；Instagram 正文加话题 2200 字符、30 个话题、图 20 张（1 张时可发单图）；TikTok 标题 90、正文 4000（UTF-16 长度）、图 35 张。官方接口文档核实过的（X、Instagram、TikTok）为 `error`，小红书和抖音的数字未核实，只能用 `warn`。图集平台没有图片为 `error`，公众号没有标题或正文为 `error`，X 正文和图片都空为 `error`。
- `privacy` 复用 `../local-studio/content.js` 里 `warnings` 的三条规则（自行移植，不要 require）。
- `blocked` 为被引用且 `publicOk === false` 的素材。`canExport` 要求没有 `blocked` 且没有 `error`。`complete` 另要求声明和图片授权全部确认。`total`/`done` 统计声明条数、图片张数、每个平台一条限制检查。

## `main/store.cjs`（Codex）

```js
const store = createStore({ root, exportRoot, now?, id? })   // root 不存在时创建
await store.list()                       // → [{id,name,house,platforms,updatedAt,createdAt,coverAssetId,records,demo,error?}]，按更新时间倒序
await store.load(id)                     // → project
await store.save(project, {expectedUpdatedAt}?)  // 原子写入，返回带新 updatedAt 的 project
await store.trash(id); await store.listTrash(); await store.restore(id)
await store.addAsset(id, {name, bytes})  // bytes 为 Uint8Array → {hash, ext, bytes, existed}
await store.readAsset(id, hash)          // → Uint8Array，读取后校验哈希
await store.copyAssets(fromId, toId, hashes)
await store.exportOutputs(project, {outputs, review})
//   outputs:[{platform, files:[{path:'01_封面.jpg', bytes, assetHash?}], resolved}]
//   → {snapshotId, dir, exportedAt, files:[{platform,path,sha256,bytes}]}
await store.listSnapshots(id); await store.readSnapshot(id, snapshotId); await store.deleteSnapshot(id, snapshotId)
store.stripMetadata(bytes, ext)          // 去除 JPEG/PNG/WebP 的 EXIF、XMP、GPS、文字块，不重新编码像素
```

目录结构：

```text
<root>/projects/<id>/project.json
<root>/projects/<id>/project.json.bak        上一次成功保存的版本
<root>/projects/<id>/assets/<sha256>.<ext>   原文件，按内容去重，只增不改
<root>/projects/<id>/snapshots/<snapshotId>.json
<root>/trash/<id>/                            整个作品目录移入，可恢复
<exportRoot>/<作品名>_<yyyyMMdd-HHmmss>/<平台中文名>/...
```

- 保存先写临时文件并 fsync 再改名，中途断电不能留下半个 JSON。`project.json` 损坏时 `load` 自动读 `.bak` 并在返回值加 `recovered:true`（不写回磁盘），两份都坏才抛错。`list` 遇到坏作品要列出并带 `error`，不能让整个列表失败。
- `expectedUpdatedAt` 与磁盘不一致时抛出 `code:'CONFLICT'`，防止两个窗口互相覆盖。
- 同一作品的写操作串行执行。
- `id`、`hash`、`snapshotId`、`platform` 和文件路径都来自界面，必须校验，禁止路径穿越、绝对路径、Windows 保留名、备用数据流 `:`。
- `addAsset` 按文件头识别类型，只收 JPEG、PNG、WebP，上限 32 MB，不相信扩展名。
- 导出先写到同级临时目录，全部成功后改名为最终目录，再写快照。目录重名时加序号，不覆盖已有文件。失败时清理本次的临时目录。
- `exportOutputs` 自己再检查一次：引用了 `publicOk === false` 素材的平台一律拒绝，抛 `code:'NOT_PUBLIC'`，不依赖界面传来的 `review`。
- 快照内容：`{schemaVersion:2, snapshotId, projectId, createdAt, platforms, project（去掉 records 的完整副本）, outputs:[{platform, resolved, files:[{path,sha256,bytes}]}], review, dir}`。快照只读，恢复不依赖当前草稿或导出目录。
- 平台中文名：xhs 小红书、wx 公众号、dy 抖音、x X、ig Instagram、tt TikTok。

## 界面桥 `window.studio`（preload，Claude）

界面不能直接访问文件系统。`contextIsolation` 开、`nodeIntegration` 关、`sandbox` 开，页面 CSP 禁止一切外部连接。联网的只有主进程里的 MiniMax 配音（独立 session 分区）和用户主动发送的 AI 写稿（`main/ai.cjs`，另一条独立分区）。

`main/ai.cjs`：服务清单在 `SERVICES`，除 Anthropic 外都走 OpenAI 兼容格式；模型名不写死，连接时读对方的 `/models`。配置在 userData 的 `ai.json`，密钥用 safeStorage 加密，不回传界面，换了地址必须重填，不跟随跳转。不发 temperature，新模型会拒绝。界面在 `renderer/service.js`。`YINGYE_AI` 只在测试目录下生效。

换电脑：视频字体随包（`renderer/fonts/`，OFL 许可）；`settings.json` 里的导出位置不可写时退回默认并给出 `exportMoved`。

## 视频

- `core/video.cjs`：文案拆分镜、断行、字幕、配音与文字对齐、时间轴。只用原文，不生成新文案。有 `video.flow` 且用 MiniMax 时整段合成（`runsOf`），停顿在本机把录音原有的安静处拉长或缩短（`timeline`）；没有 `flow` 的旧片一句一句配，发送内容和存档名不变，不会重复收费。MiniMax 的字词时间比录音早 0.2 到 0.6 秒，用实测停顿校准（`settle`）。讲述方式存在 settings 的 `styles`，读写都过 `cleanStyles`；选用时由 `styleFor` 把参数抄进作品（`pace`、`gaps`、`pitch`、`level`），改设置不影响别的作品。界面在 `renderer/tune.js`。
- `main/voice.cjs` + `voice-worker.cjs`：独立进程跑本机语音包 `voice/`。引擎读不了中文路径，所以工作目录设为语音包目录，参数只用相对路径。
- `core/output.cjs`：导出选项（settings 的 `output`，读写都过 `cleanOutput`）、文件夹和文件命名、发布文案分栏、标题字数提醒。视频版本的文件名记在历史版本的 `outputs[].files`，作品里 `video.cover {look, text, assetId}`、`video.titles {dy, xhs, sph}`、`video.tags`、`video.intro` 都是选填，没有就用片名和设置里的样子（`coverOf`、`post`），并且都进核对清单。早先的版本固定叫「视频.mp4」「封面.jpg」，两种都能读。界面在 `renderer/outset.js`。
- `main/minimax.cjs`：MiniMax 云端配音，音色 id 以 `mm:` 开头，其余 id 走本机语音。密钥用 safeStorage 加密存在 userData 的 `minimax.json`，不回传界面。配好的句子存 `voice-cache/`，最多约 1000 句，带校验值；账户自己的声音按密钥分开存。结果未知的请求（超时、连接中断）不自动重发，免得重复收费。`speakStop(job)` 只拦还没发出的句子。有逐词时间就用 `alignWords` 对齐，没有则退回 `align`。
- 错误带 `code:'VOICE_HALT'` 表示后面的句子也做不了（密钥、余额、断网），批量出片要整体停下。不自动换成本机声音。
- 环境变量 `YINGYE_MINIMAX` 只在测试目录下生效，用来换成假服务。
- `main/video-export.cjs`：写成品文件夹，先写临时目录再改名；拒绝不可公开的图片。
- `renderer/produce.js`：按传入的作品快照做一支片子，不读界面状态。单支导出和批量出片共用。
- `renderer/compose.js`：制作页的第一步，贴文案后选视频、图文或批量。`project.kind`（`'video'|'post'`）记住选了哪种，没选过时为空。
- 主导航只有制作、发布、作品库；批量出片从制作页进入，出片期间左下角显示剩几支。
- 视频导出也写快照（`platforms:['video']`）和 `project.records.video[0]`，比图文记录多 `length` 和 `posts:[{site,url,publishedAt,changed,remark}]`。记录一律走 `state.js` 的 `record(id, change)`，它和打开作品排队，避免互相覆盖。
- `reviewVideo(project)` 返回和 `reviewState` 相同格式的结果，发布页共用界面。
- `renderer/queue.js`：批量出片。逐支串行；核对时冻结作品内容；清单存在数据目录的 `queue.json`，不含冻结内容，所以重开后要重新核对。
- `exportVideo(作品 id, 文件, 用到的照片 id, 实际制作的作品内容, 核对结果)`：主进程按照片 id 检查是否可公开。
- `renderer/scenes.js` 画面，`mp4.js` 混音与编码，`video.js` 界面。
- 作品里存 `project.video = { text, title, voice, speed, music, platform, shots: [{ id, scene, text, words, assetId?, stop? }] }`，`platform` 是取稿的平台，`stop` 表示段落结束要断开朗读。
- 改 `core/` 或 `renderer/` 后要 `npm run bundle`，否则窗口里仍是旧代码。
