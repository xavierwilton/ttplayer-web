# 千千静听 · 经典复刻（网页版）

> **在线试用**：[xavierwilton.github.io/ttplayer-web](https://xavierwilton.github.io/ttplayer-web/)
> —— 打开即用，不下载也能先听；音频不出本机。

一个**纯前端、零依赖、零构建**的本地音乐播放器，界面致敬千千静听经典布局。
下载后双击 `index.html` 就能用，不联网、不上传、不安装。

在 Chrome / Edge 里还可以点「选文件夹」一次性授权整个音乐目录，自动扫描其中的音频并记住这个目录——下次打开一键重建列表。

```
index.html    页面结构（图标为内联 SVG，无任何外部资源）
style.css     全部样式，纯手写 CSS，无框架
app.js        全部逻辑，原生 JavaScript（IIFE + strict mode），约 2300 行
```

## 快速开始

1. 下载仓库（或 `git clone`）
2. 双击 `index.html`
3. 把音频文件拖进窗口，或点列表上方的「+」选择文件
4. （可选，Chrome / Edge）点「选文件夹」，授权整个音乐目录

不需要 Node、不需要 npm、不需要打包、不需要本地服务器。整个播放器就是一个静态页面。

## 功能

| 功能 | 说明 |
|---|---|
| 本地播放 | mp3 / flac / wav / ogg，走浏览器原生 HTML5 `Audio` |
| 文件夹导入 | 一次授权整个目录，递归扫描 4 层子目录，自动收集音频与同名 `.lrc`；目录句柄存入 IndexedDB，下次打开自动重建列表 |
| 播放列表 | 拖入或选择文件添加，显示文件名与时长；可删除、清空、上移、下移、搜索过滤 |
| 播放控制 | 播放/暂停、上一首/下一首、可拖动进度条、时间显示、音量与静音 |
| 循环模式 | 列表循环 / 单曲循环 / 随机，三种状态循环切换 |
| LRC 歌词 | 拖入或选择 `.lrc`，按时间轴同步滚动并高亮当前行；无歌词显示「暂无歌词」 |
| 10 段均衡器 | Web Audio API 的 `BiquadFilterNode` 串联，31Hz–16kHz，±12dB；四个预设（流行/摇滚/人声/原声），可开关 |
| 频谱可视化 | `AnalyserNode` 实时频谱 |
| 持久化 | 播放列表、音量、均衡器状态存 `localStorage`；音乐目录句柄存 `IndexedDB` |
| 快捷键 | `空格` 播放/暂停，`←` / `→` 切歌 |

## 文件夹模式

点列表上方的「选文件夹」，浏览器会弹出目录选择框。选定后前端遍历该目录（含子目录，最多 4 层，单次上限 5000 个文件），收集 mp3 / flac / wav / ogg 与同名 `.lrc`，按文件名排序后填入播放列表。

目录句柄（`FileSystemDirectoryHandle`）可被结构化克隆，因此能直接存进 `IndexedDB`。下次打开页面时：

- 授权仍然有效 → 静默重新扫描，列表自动回来
- 授权已过期（浏览器重启后常见）→ 按钮变成「继续「文件夹名」」，点一下确认权限即可

这套机制只在本机运行：句柄存在本地 `IndexedDB`，音频文件从头到尾不会被读取上传，运行期不向任何第三方发起请求。

**不支持时的降级**：检测不到 `showDirectoryPicker` 的浏览器（Firefox / Safari 目前都未实现），按钮直接不显示，拖拽与「+」选择文件的老路径完全不受影响。句柄写入失败（隐私模式等）也只是下次要重新选，不影响本次播放。

## 键盘操作

| 按键 | 动作 |
|---|---|
| `空格` | 播放 / 暂停 |
| `←` 或 `↑` | 上一首 |
| `→` 或 `↓` | 下一首 |

## 技术说明

- **零依赖**：没有框架、没有 CDN、没有网络请求。图标是内联 SVG sprite，配色纯 CSS 变量。
- **音频链路**：`HTMLAudioElement` → `MediaElementAudioSourceNode` → 10 个
  `BiquadFilterNode` 串联 → `GainNode` → `AnalyserNode`（`fftSize=512`，平滑 0.82）→ 输出。
  滤波器按频率逐个建：31Hz 用 `lowshelf`，16kHz 用 `highshelf`，中间 8 段用
  `peaking`（`Q=1.1`），每段增益 ±12dB。均衡器关闭时整体旁路。
- **LRC 解析**：正则 `/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g`，支持 `[mm:ss]`
  与 `[mm:ss.xx]`，同一行可挂多个时间戳；解析后按时间升序排列，播放时二分查找当前行。
- **文件夹导入**：`showDirectoryPicker()` 返回的 `FileSystemDirectoryHandle` 可以结构化克隆，
  直接 `put` 进 `IndexedDB`，不需要任何序列化。恢复时先用 `queryPermission({mode:'read'})` 静默
  判断，只有 `granted` 才自动扫描；否则等用户点击再 `requestPermission`——规范要求权限变更必须
  由用户手势触发。遍历用 `dirHandle.values()` 异步迭代，`.` 开头的隐藏项直接跳过，单个文件读取
  失败只跳过该文件。
- **不用构建**：所有文件都是源文件，改完刷新页面即生效。

## 浏览器兼容

基础播放（Web Audio + `localStorage`）在现代浏览器都能跑（Chrome / Edge / Firefox / Safari 近三年版本）。

**文件夹模式**依赖 File System Access API，目前只有 Chromium 系实现了 `showDirectoryPicker()`。

下面是 2026 年 12 月在 **Chrome 147（Windows）** 上对三种打开方式的实测结果：

| 打开方式 | `isSecureContext` | `showDirectoryPicker` | `IndexedDB` 可打开 | OPFS（`storage.getDirectory()`） |
|---|---|---|---|---|
| `https://`（GitHub Pages） | `true` | 存在 | 可用 | 可用 |
| `http://127.0.0.1:8765` | `true` | 存在 | 可用 | 可用 |
| `file://`（双击 `index.html`） | `true` | 存在 | 可用 | **抛 `SecurityError`** |

三点容易想当然的地方，按实测更正：

- Chrome 把 `file://` 也算作安全上下文，`showDirectoryPicker` 在双击打开时同样存在，并非 HTTPS 独有。
- `file://` 与 `https://` 下不带用户手势调用它，报错字面完全一致：
  `Must be handling a user gesture to show a file picker`。这是手势问题，不是协议拒绝。
- 但 `file://` 下 OPFS 会抛 `SecurityError`，说明该协议的部分文件系统能力确实更窄。`file://` 下
  目录句柄能否跨会话恢复未逐个验证，代码对失败一律降级。

结论：想长期记住音乐目录，用 HTTPS 或 `localhost` 最稳妥。`file://` 能播也能选目录，但持久化表现
因浏览器而异。

已知限制：

- **FLAC / OGG 的解码能力取决于浏览器**，不是所有浏览器都支持全部格式。Chrome 与 Edge 支持较好，Safari 对 FLAC 支持有限。
- 页面无法在未经授权时扫描磁盘，必须由用户选择目录或文件——这是浏览器的安全模型，不是实现缺陷。
- `.lrc` 文件建议用 UTF-8 编码保存，非 UTF-8 可能显示乱码。
- 播放列表存在 `localStorage`，其中只有曲目信息，**音频文件本身不会被保存**。文件夹模式靠目录句柄
  重建列表，但浏览器重启后仍需点一次确认权限——网页不能静默恢复本地文件访问权，这是规范要求。

## 免责声明

本项目是对千千静听**界面布局与操作习惯**的独立复刻，用于学习和怀旧：

- 不含千千静听的任何原版代码、图标、皮肤或音频资源
- 全部界面元素（含图标）由 CSS 与手写 SVG 重新绘制
- 与千千静听的原开发者及商标持有者无任何关联，未获其授权或背书
- 「千千静听」名称仅用于说明致敬对象

## 许可

MIT，见 [LICENSE](LICENSE)。