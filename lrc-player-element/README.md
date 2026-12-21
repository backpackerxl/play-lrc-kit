# LRC Player Element · 2.3.1

原生 `<lrc-player>` 组件。引入一个脚本，传入音频和歌词地址，即可使用播放控制、双语歌词、逐字高亮和歌词跳转。没有第三方运行时依赖。源码和演示独立维护，构建时同步输出到仓库根目录的 `dist/`。

[版本记录](./docs/CHANGELOG.md) · [原工具问题及迁移](./docs/REDESIGN.md) · [TypeScript 声明](./dist/lrc-player.d.ts)

## 运行演示

使用 Node.js 18 或更高版本。在仓库根目录执行以下命令。Windows PowerShell 可使用 `npm.cmd` 代替 `npm`。

```bash
cd lrc-player-element
npm start
```

打开 <http://127.0.0.1:4173/>。演示资源全部在 `demo/`，启动前无需安装依赖。用 Ctrl+C 停止服务。若端口已占用，可以在 PowerShell 中先执行 `$env:PORT = '4174'`。

- 首屏暂停在 00:26.52 的主歌，点击播放即可看逐字高亮，点「开头」回到 00:00。普通组件默认从零开始。
- 点「长音」查看逐字浮起，点「间奏」查看三点提示。五个定位按钮使用示例曲目的时间点，换歌时由调用方提供相应位置。
- 拖动进度条可预览时间和歌词，松手才跳转。点「歌词校准」旁的减号或加号可提前或推迟 100 毫秒，点数值归零。
- 试试切换封面、翻译、布局、歌词动效和背景。下方「接入示例」会生成对应的 HTML，复制后按需替换文件路径。

## 打包路径

交付包已包含构建产物。首次从源码构建时，在 `lrc-player-element/` 下执行 `npm ci` 安装开发依赖，之后执行 `npm run build`。也可以在仓库根目录执行 `npm --prefix ./lrc-player-element run build`。esbuild 只在构建时使用。

`lrc-player-element/package.json` 的 `config.outDir` 设为 `../dist`，路径相对于组件目录解析。构建生成下表中的四个文件，保留已有的 `music-kit.min.js` 及其他文件。演示页和 npm 包使用 `lrc-player-element/dist/` 中内容一致的副本。单独使用组件工程时，可将 `outDir` 改为 `./dist`，只在工程内部输出。

## 选择引入方式

| 产物 | 适用场景 |
| --- | --- |
| [lrc-player.min.js](./dist/lrc-player.min.js) | 普通脚本（IIFE）。可直接使用 `<script src>`，自动注册 `<lrc-player>` |
| [lrc-player.esm.min.js](./dist/lrc-player.esm.min.js) | 压缩 ES 模块，支持 `import` 和命名导出 |
| [lrc-player.js](./dist/lrc-player.js) | 可读 ES 模块，保留原有 npm 默认入口 |
| [lrc-player.d.ts](./dist/lrc-player.d.ts) | TypeScript 类型声明 |

**从 2.3.0 升级**时，若原来用 `import { parseLyrics } from './dist/lrc-player.min.js'`，请把文件名改成 `lrc-player.esm.min.js`。只使用播放器标签时用普通脚本即可。每个页面选一个入口加载。所有格式都自动注册组件，并保留同一套元素方法与事件。

### 普通 HTML

把下面的代码放入页面。脚本放在标签之后也能初始化已有的元素，普通版无需 `type="module"`，也不会向 `window` 添加全局变量。

```html
<lrc-player src="./song.mp3" lyrics-src="./song.lrc"></lrc-player>
<script src="./dist/lrc-player.min.js"></script>
```

### ES 模块

```html
<lrc-player src="./song.mp3" lyrics-src="./song.lrc"></lrc-player>
<script type="module">
  import { parseLyrics } from './dist/lrc-player.esm.min.js';
  console.log(parseLyrics('[00:01.00]Hello').lines);
</script>
```

使用打包工具时，也可以从 `@play-lrc/lrc-player-element` 或 `@play-lrc/lrc-player-element/lrc-player.esm.min.js` 导入。

### CodePen 和 Netlify

演示页的「在 CodePen 打开」会按当前设置生成一份 Pen，脚本、音频、歌词和封面都用完整的 HTTPS 地址。只有点击按钮时才会把示例发送到 CodePen 预填编辑器，保存由使用者决定。

当前示例使用 `https://backpackerxl.netlify.app`。部署 2.3.1 时，请把仓库根目录的 `_headers` 一并放入 Netlify 发布根目录，保留 `/dist/` 里的播放器脚本和 `/lrc-player-element/demo/` 下的示例资源。这个配置只为三份播放器脚本和公开演示资源设置 `Access-Control-Allow-Origin: *`，方便跨站获取歌词、读取封面像素和导入 ES 模块。自托管时请在 `index.html` 更新 `site` 和相应的响应头规则。

若控制台仍然提示 `Unexpected token 'export'`，请确认网络面板中的 `lrc-player.min.js` 文件首行标记为 `iife`。若仍是 2.3.0，先确认部署完成，再刷新缓存。CodePen 中的 `./song.mp3` 会指向预览页所在站点，测试外部文件请写完整地址。

### 本地完整示例

下面的完整示例使用本项目的资源，放在独立产品目录下的 HTML 页面即可运行。

```html
<script src="./dist/lrc-player.min.js"></script>
<lrc-player
  id="player"
  src="./demo/go-beyond.mp3"
  lyrics-src="./demo/lyrics.json"
  title="Go Beyond" artist="Andy Love"
  poster="./demo/cover.svg"
  layout="immersive" theme="auto" background="fluid"
  lyrics-animation="spring" word-animation="float"
  show-translation seekable-lyrics interlude fullscreen>
</lrc-player>
```

## 属性与默认值

布尔属性出现即为真。关闭翻译时，请移除 `show-translation` 或设置 `player.showTranslation = false`。写成 `show-translation="false"` 仍会开启翻译。

| HTML 属性 | 默认值 | 用途 |
| --- | --- | --- |
| `src` | 空 | 浏览器支持的音频 URL |
| `lyrics-src` | 空 | LRC、YRC 文本或网易云风格 JSON 的 URL |
| `translation-src` | 空 | 独立的带时间翻译文件，优先使用有效的外部翻译 |
| `title` / `artist` / `poster` | 空 | 曲名、艺术家、封面 URL |
| `preload` / `crossorigin` | `metadata` / 未设置 | 原生音频预加载策略及跨域模式 |
| `volume` / `playback-rate` | `0.8` / `1` | 音量 0～1，速度 0.25～4 倍 |
| `autoplay` / `muted` / `loop` | 关闭 | 自动播放、静音、循环播放 |
| `show-translation` | 关闭 | 显示翻译，有译文时可用内置按钮切换 |
| `seekable-lyrics` | 关闭 | 允许鼠标、触摸或键盘激活歌词行来定位播放 |
| `no-auto-scroll` | 关闭 | 禁用自动居中，保留歌词高亮 |
| `lyrics-offset` | `0` | 运行时校准，单位毫秒。正值推迟，负值提前 |
| `lyrics-animation` | `smooth` | 平滑换行，也可用 `spring` 弹簧换行、`none` 直接定位 |
| `word-animation` | `highlight` | YRC 逐字填色，选 `float` 叠加浮起和长音微光 |
| `interlude` | 关闭 | 有明确时间依据的前奏和间奏显示三点提示 |
| `layout` | `classic` | 经典布局，`immersive` 使用更大的封面、歌词和行距 |
| `compact` | 关闭 | 优先使用紧凑单栏，可与主题、动效组合 |
| `theme` | `default` | 默认使用 CSS 变量，`auto` 从封面生成配色 |
| `background` | `static` | `fluid` 打开随播放状态缓慢移动的渐变背景 |
| `fullscreen` | 关闭 | 在浏览器支持且允许全屏时显示切换按钮 |

## JavaScript 控制

脚本放在 `<script type="module">` 内。播放和全屏建议从用户的点击事件中直接调用。组件已自带这两个按钮。

```js
await customElements.whenDefined('lrc-player');
const player = document.querySelector('#player');
await player.lyricsReady;
player.seek(26.52);                 // 秒
player.setLyricsOffset(150);        // 推迟 150 毫秒，等价于 player.lyricsOffset = 150
player.showTranslation = true;
player.lyricsAnimation = 'spring';
player.wordAnimation = 'float';
player.interlude = true;
player.volume = 0.6;
player.playbackRate = 1.25;
player.follow();                    // 恢复跟随
```

| 接口 | 说明 |
| --- | --- |
| `play()` / `pause()` / `toggle()` | 播放、暂停或切换。播放和切换返回 Promise |
| `seek(seconds)` / `currentTime` | 按秒定位，可直接给 `currentTime` 赋值 |
| `setLyrics(source, translation?)` | 直接传歌词文本或 JSON 对象，清除歌词 URL 并中止之前的请求 |
| `load(options)` | 批量替换歌曲、元数据和歌词。返回本次歌词加载的 Promise |
| `setLyricsOffset(ms)` | 同步更新当前行、逐字、预览与歌词点击位置，音频继续播放 |
| `follow()` | 结束手动浏览。`no-auto-scroll` 存在时仍保留用户的滚动位置 |
| `toggleFullscreen()` | 请求进入或退出原生全屏。失败时 Promise 拒绝 |
| `audio` / `duration` / `paused` | 只读。内部音频元素、总秒数和暂停状态 |
| `lyricsReady` / `currentLine` / `inInterlude` | 最近一次歌词任务、当前行或 `null`、是否处于前奏或间奏提示中 |
| `palette` / `fullscreenActive` | 当前只读配色或 `null`、当前是否已全屏 |

常用配置的 JS 名称使用驼峰写法，如 `lyricsSrc`、`translationSrc`、`seekableLyrics`、`noAutoScroll`、`showTranslation`。其余声明详见 [类型文件](./dist/lrc-player.d.ts)。

### 动态切歌与竞态处理

```js
const lines = await player.load({
  src: './next.mp3',
  lyricsSrc: './next.lrc',
  translationSrc: './next.zh.lrc',
  title: '下一首',
  artist: '演唱者',
  poster: './next.webp',
  lyricsOffset: 0
});

// 已有接口返回的歌词内容时，可省去文件请求。
await player.setLyrics(
  '[00:01.00]Hello\n[00:03.00]World',
  '[00:01.15]你好\n[00:03.10]世界'
);
```

- `load()` 可用 `lyrics` 和 `translation` 传内联数据。内联主歌词优先。通过 `load()` 换到新的音频 URL 且未提供歌词时，会清空上一首的歌词。单独设置 `player.src` 只切音频。
- `lyricsReady`、`setLyrics()` 和 `load()` 成功时返回歌词数组。被更新请求取代的任务返回 `[]`，旧响应和旧错误不会覆盖新歌。歌词就绪与音频就绪相互独立，音频时长请读取 `duration` 或监听 `loadedmetadata`。
- 主歌词 URL 加载或解析失败时触发 `lrc-error` 并返回 `[]`。直接调用 `setLyrics()` 且主歌词解析抛错时，Promise 也会拒绝。外部翻译请求失败或格式损坏时保留主歌词，优先使用已有内嵌翻译。
- 移除元素会暂停音频并清理监听器、请求和动画。重新挂载后，内联歌词仍然可用，URL 歌词会重新加载。

## 事件

```js
player.addEventListener('lrc-ready', ({ detail }) => {
  console.log(detail.format, detail.lines, detail.metadata);
});
player.addEventListener('linechange', ({ detail }) => {
  const { currentTime, index, line, interlude } = detail;
  console.log(currentTime, index, interlude ? '器乐段' : line?.text);
});
player.addEventListener('lrc-seek', ({ detail }) => console.log(detail.currentTime));
player.addEventListener('themechange', ({ detail }) => console.log(detail.palette?.accent));
player.addEventListener('lrc-error', ({ detail }) => {
  console.error(detail.phase, detail.url, detail.error);
});
```

- `linechange` 的 `currentTime` 是实际音频时间。没有活动歌词时 `index` 为 -1、`line` 为 `null`，可通过 `interlude` 区分三点提示。监听切换时请允许空值。
- `lrc-seek` 在 `seek()`、点击歌词或确认进度条拖动时触发。拖动预览期间不触发。
- `themechange` 在新的配色生效或原有自动配色被清除时触发。配色字段为 `accent`、`secondary`、`background`、`text`、`line`、`muted`、`contrast`，值为十六进制颜色。
- `lrc-error` 的 `phase` 可为 `lyrics`、`media`、`playback`、`fullscreen`。直接调用 `toggleFullscreen()` 时请在调用处捕获错误，内置按钮会将错误转发给事件。
- 组件还会在自身上转发 `play`、`pause`、`ended`、`timeupdate`、`loadedmetadata`、`volumechange` 和 `ratechange`。

## 歌词、逐字和间奏

标准 LRC 支持元数据、一个文本对应多个时间戳、小时字段和文件偏移。下面的空时间标签明确表示从 00:11 到 00:18 是间奏。文件偏移会在解析时计入时间戳，运行时 `lyrics-offset` 在此基础上叠加，二者的正值均推迟歌词。

```text
[ar:Artist]
[ti:Song]
[offset:100]
[00:02.00][00:06.00]First line
[00:11.00]
[00:18.00]Next line
```

YRC 的行时间、词时间与时长单位均为毫秒。支持使用绝对词时间，以及首词时间小于所在行开始时间的相对写法。

```text
[1000,2000](1000,500,0)你(1500,500,0)好 (2000,1000,0)世界
```

JSON 可直接提供歌词字段，也可包在 `data` 内。默认优先选择有有效文本的 `yrc.lyric`，回退到 `lrc.lyric`、`lyrics` 或 `lyric`。对应翻译可放在 `ytlrc.lyric` 或 `tlyric.lyric`。翻译按最近时间戳匹配，默认容差 500 毫秒。歌词通过 `textContent` 显示。

打开 `interlude` 后，首行前或两句间至少有 5 秒明确空档时出现三点提示。YRC 采用行结束和末词结束中较晚的时间，LRC 可通过空时间标签标记停唱。普通 LRC 两行之间时间较长时会保留原句，避免将长音误判成间奏。提示按播放时间变化，跳转和倍速播放会同步更新。

需要单独处理歌词或封面时，可直接导入纯函数。

```js
import { parseLyrics, mergeTranslations, findActiveLine, formatTime, extractPalette }
  from './dist/lrc-player.esm.min.js';

const data = parseLyrics('[00:01.00]Hello');
const lines = mergeTranslations(data.lines, data.translationLines, 0.5);
const index = findActiveLine(lines, 1.5);
console.log(formatTime(lines[index].time), lines[index].text);
const palette = extractPalette(new Uint8ClampedArray([40, 100, 220, 255])); // RGBA
```

## 跟随、动效及样式

滚轮、触摸滑动和键盘浏览会暂时中断跟随。点「回到当前」可立即恢复，也可以等待约 4 秒。拖动进度条显示预览，松手提交一次，Esc 取消。切换翻译时歌词区域保持固定高度。

- `smooth` 和 `spring` 只对可见范围附近的歌词错开播放动画。组件会按下一句剩余时间和倍速缩短换行过程。直接跳转、密集换行和远距离滚动会直接对齐。
- `lyrics-animation="none"` 关闭换行位移、缩放和远处模糊。逐字效果由 `word-animation` 单独控制。使用 `--lrc-blur: 0px` 可单独关闭模糊。开启系统的“减少动态效果”后，歌词直接定位，停用逐字浮起和背景移动，保留逐字填色。
- `theme="auto"` 取样封面并在内部面板上设置颜色。要手动指定主题颜色，可保留默认主题。背景移动仅在设置 `background="fluid"` 并播放时启用。

歌词区独立滚动，宽窄布局依据组件自身的宽度切换。默认高度如下，使用 `--lrc-lyrics-height` 可覆盖非全屏高度。演示页在小屏幕上也使用这个变量为播放按钮留出空间。

| 布局 | 宽度小于 740px | 宽度至少 740px |
| --- | --- | --- |
| 经典 | 300px | 420px，双栏 |
| 沉浸 | `clamp(210px, 42svh, 380px)` | `clamp(396px, 58svh, 590px)`，双栏 |
| 紧凑 | 200px | 200px，单栏 |

```css
lrc-player {
  --lrc-lyrics-height: 320px;
  --lrc-accent: #9edbff;
  --lrc-accent-contrast: #0b1b30;
  --lrc-background: #141c2b;
  --lrc-secondary: #8972cc;
  --lrc-surface: #ffffff0d;
  --lrc-text: #f5f8ff;
  --lrc-muted: #a7b5cb;
  --lrc-line: #95a4ba;
  --lrc-radius: 26px;
  --lrc-font-family: system-ui, sans-serif;
}
lrc-player::part(play-button) { border-radius: 16px; }
lrc-player::part(active-lyric-line) { font-weight: 700; }
```

通过 `::part()` 可定制以下部分。

| 区域 | 可用名称 |
| --- | --- |
| 容器与曲目信息 | `player`、`metadata`、`cover`、`poster`、`title`、`artist` |
| 歌词与提示 | `lyrics-panel`、`lyrics`、`lyric-line`、`active-lyric-line`、`interlude`、`preview` |
| 播放控制 | `controls`、`progress`、`volume`、`play-button`、`rate-button`、`translation-button`、`follow-button`、`fullscreen-button` |

也可以通过具名插槽替换封面、标题和艺术家。

```html
<lrc-player src="./song.mp3" lyrics-src="./song.lrc">
  <img slot="cover" src="./custom-cover.webp" alt="自定义封面">
  <span slot="title">自定义曲名</span>
  <span slot="artist">自定义艺术家</span>
</lrc-player>
```

## 部署和验证

- 使用 HTTP(S) 提供模块、歌词与音频。浏览器常会阻止 `file://` 加载本地资源。跨域歌词和翻译需要服务端允许 CORS。
- 封面自动取色使用 32 × 32 的 Canvas 取样。跨域封面需允许匿名 CORS 读取像素。取色失败或图片完全透明时回到默认配色。图片仍可展示时保留封面，加载失败时显示音符占位。
- 目标环境为支持 Web Components、Shadow DOM、容器查询和 Web Animations 的现代浏览器。自动播放和原生全屏由浏览器决定。嵌入 iframe 时，宿主页需要允许全屏。全屏不可用时隐藏入口。
- 运行时只需 `dist/lrc-player.min.js`，类型声明为 `dist/lrc-player.d.ts`。源码在 `src/`，修改后请重新构建。示例音频、歌词和图片仅用于本项目演示，打包组件时不包含这些资源。

```bash
npm run check
npm run test:browser
```

`check` 会构建并运行 Node.js 测试。`test:browser` 同时覆盖普通脚本和模块。仓库中存在 Netlify 的 `_headers` 时，测试还会用两个本地端口模拟 CodePen 跨站加载，不访问真实 CodePen。测试使用本机 Chrome、Edge 或 Chromium 和独立临时配置，启动临时本地端口，分别验证默认及减少动效两种设置。若浏览器安装在自定义路径，请将 `CHROME_BIN` 设为该可执行文件的完整路径。浏览器测试在隔离进程中允许自动播放并静音，不更改用户配置。手动检查全屏体验的步骤见[版本记录](./docs/CHANGELOG.md)。

源码工程中可用 `npm run test:browser -- --preview 390 844` 生成 `docs/preview-390.png`。参数依次为 CSS 像素宽度和高度。
