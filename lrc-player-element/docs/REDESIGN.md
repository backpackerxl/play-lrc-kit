# 原工具弊端与 API 重设计说明

## 结论

原工具的能力本身有价值：支持普通 LRC、逐字 YRC、翻译、歌词滚动、定点播放和自定义进度条。主要问题不是“功能不够”，而是这些能力暴露为两个互相耦合的全局工具，使用者必须自行搭建播放器 UI 和状态同步。

新产品把高频能力收进一个原生 `<lrc-player>` 元素，以 HTML 属性处理常用配置，以方法和事件处理动态场景，以 CSS 自定义属性、Parts 和 Slots 处理样式扩展。

## 现有实现的主要弊端

### 1. 全局单例状态导致实例互相覆盖

`LrcOrLyrcKit` 和 `MusicBarControl` 的状态保存在 IIFE 顶层变量中，例如当前音频、歌词节点、动画帧、当前拖拽宽度都只有一份。第二个播放器初始化后会覆盖第一个播放器的内部引用，无法可靠支持播放列表、卡片列表或画中画等多实例场景。

修复：每个 `<lrc-player>` 都是独立类实例，状态、Shadow DOM、音频、请求控制器和动画帧互不共享。

### 2. 调用方承担了过多装配工作

原示例需要查询音频、播放按钮、进度条、音量条、歌词容器、翻译按钮、提示线等大量 DOM，再分别初始化歌词工具和两次进度条工具，还要手工监听 `play`、`pause`、`ended` 来同步图标。

修复：常用场景缩减为一次模块引入和一个标签：

```html
<script type="module" src="./lrc-player.js"></script>
<lrc-player src="./song.mp3" lyrics-src="./song.lrc"></lrc-player>
```

### 3. 两套工具存在隐式耦合

`MusicBarControl` 内部直接调用全局 `LrcOrLyrcKit` 的时间格式化、歌词缩略和跳转方法。初始化顺序、全局命名和参数结构都成为隐式前提，进度条不能作为独立组件安全复用。

修复：播放、歌词、进度和音量属于同一播放器实例；纯解析与时间函数则作为显式模块导出。

### 4. 缺少销毁 API，事件和动画难以释放

原实现向 `document`、音频元素和歌词容器注册了多个匿名监听器，没有统一的 `destroy()`，也无法用相同函数引用完整移除。重复初始化会叠加监听，页面切换后也可能留下闭包、定时器或动画。

修复：组件在连接时使用 `AbortController` 统一绑定监听，在移除时中止监听和请求、取消动画、清除定时器并暂停音频。重新插入页面时可重新绑定。

### 5. 每帧线性扫描全部歌词

原同步逻辑在 `requestAnimationFrame` 中从头遍历歌词寻找当前行，并在逐字模式下继续遍历单词。歌词越长，每帧重复工作越多。

修复：当前行使用二分查找，复杂度由 O(n) 降为 O(log n)；逐字进度只更新当前行的单词。暂停时停止动画帧。

### 6. YRC 正则限制语言并包含乱码字符

原逐字正则只覆盖部分中文、英文字母和少量标点，无法稳健处理日文、韩文、重音字符、Emoji、更多 Unicode 标点或混合空格，字符类里还出现了编码异常内容。

修复：新解析器以“下一个时间标签”为边界截取任意文本，不限定语言字符集。

### 7. `innerHTML` 处理歌词带来注入风险

分字母模式会把歌词内容拼进 `innerHTML`。如果歌词来自外部服务，恶意或异常内容可能被浏览器解释成 HTML。

修复：动态歌词、翻译、标题和艺术家一律通过 `textContent` 或 DOM 节点写入。组件模板中的静态 HTML 不包含用户数据。

### 8. 样式注入全局文档并依赖固定类名

原工具加载时直接向 `<head>` 添加 `<style>`，使用 `.progress-top`、`.slider`、`.now` 等通用类名。样式可能与业务页面冲突，组件也可能被外部 CSS 意外破坏。

修复：内部结构放入 Shadow DOM，默认样式隔离；对外只开放稳定的 CSS 自定义属性、`::part()` 和 Slots。

### 9. 翻译要求时间戳完全相同

原实现用浮点时间作为 `Map` 键精确匹配翻译。主歌词 `[00:09.55]` 与翻译 `[00:09.70]` 即使只差 150ms，也不会关联。

修复：翻译按最近时间戳匹配，默认允许 500ms 漂移。

### 10. 异步加载、竞态和错误状态不完整

原公开 API 只接受调用方已经取得的歌词字符串，没有统一的加载中、失败、取消和切歌竞态处理。

修复：`lyrics-src`/`translation-src` 由组件加载；切换地址时取消旧请求，并通过版本号防止旧响应覆盖新曲目。`lrc-ready` 与 `lrc-error` 提供明确生命周期。

### 11. 可访问性和键盘操作薄弱

原进度条和播放交互主要由普通 `div`/SVG 与鼠标事件组成，缺少原生表单语义、键盘范围控制和清晰标签。

修复：控制按钮使用 `<button>`，进度与音量使用 `<input type="range">`，歌词跳转使用可聚焦按钮，所有控件提供 `aria-label`，并尊重 `prefers-reduced-motion`。

### 12. API 命名和职责不稳定

原 API 混用 `Lrc`/`Lyrc`、`hilight` 等拼写，`init()` 返回的二级对象与顶层方法职责不一致，回调还通过修改配置对象挂载运行时状态。

修复：公开命名统一为 `LrcPlayerElement`、`lyrics`、`translation`、`linechange`、`currentTime` 等 Web 平台常见表达；配置对象不再被内部写入私有字段。

## 新 API 分层

| 层级 | 使用场景 | 示例 |
| --- | --- | --- |
| HTML 属性 | 静态页面和常规配置 | `src`、`lyrics-src`、`show-translation` |
| DOM 属性/方法 | 动态切歌和业务控制 | `play()`、`seek()`、`load()`、`volume` |
| 事件 | 与应用状态联动 | `linechange`、`lrc-ready`、`lrc-error` |
| CSS API | 品牌主题和布局适配 | `--lrc-accent`、`::part(play-button)` |
| 纯函数 | 预处理、测试、非 UI 场景 | `parseLyrics()`、`formatTime()` |

## 迁移对照

原调用：

```js
const render = LrcOrLyrcKit.init({
  el: document.getElementById('lrc'),
  bindAudio: audio,
  bindPlacePlay: {
    startPlay,
    startMoveCallBack() {},
    onMoveCallBack() {},
    stopMoveCallBack() {},
    unMoveCallBack() {},
    clickCallBack() {}
  }
});

render.renderLrc({
  lyric_data: data.yrc.lyric,
  tlyric_lyric: data.ytlrc.lyric,
  func: render.doYrcLyric
});

MusicBarControl.init({
  el: audio,
  oProgress,
  oTotal,
  oNowTime,
  progressBarCallBack() {}
});
```

新调用：

```html
<lrc-player
  src="./song.mp3"
  lyrics-src="./lyrics.json"
  show-translation
  seekable-lyrics>
</lrc-player>
```

动态切歌：

```js
await player.load({
  src: next.audio,
  lyricsSrc: next.lyrics,
  title: next.title,
  artist: next.artist
});
```

原来的回调大多不再需要；确实需要业务联动时，监听标准 DOM 事件：

```js
player.addEventListener('linechange', ({ detail }) => {
  appStore.currentLyric = detail.line;
});
```

## 有意保留的边界

- 组件是单曲播放器，不内置播放列表、网络搜索、鉴权或歌词服务 SDK；这些属于上层产品职责。
- 不绕过浏览器自动播放限制。
- 不尝试修复错误歌词的语义，只做格式解析、排序、偏移和翻译容差匹配。
- `audio` 属性仍然公开，极端场景可以使用原生媒体 API，不需要为每个原生能力再包装一层。
