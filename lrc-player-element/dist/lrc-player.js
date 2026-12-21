/**
 * @play-lrc/lrc-player-element v2.3.0
 * Dependency-free synchronized lyrics player
 * License: Apache-2.0
 */
const TAG_NAME = 'lrc-player';
const BaseHTMLElement = globalThis.HTMLElement ?? class {};
const TIME_TAG_PATTERN = /\[(?:(\d{1,2}):)?(\d{1,3}):(\d{2}(?:[.:]\d{1,3})?)\]/g;
const YRC_LINE_PATTERN = /^\[(\d+),(\d+)(?:,-?\d+)?\](.*)$/;
const YRC_WORD_PATTERN = /\((\d+),(\d+)(?:,-?\d+)?\)([\s\S]*?)(?=\(\d+,\d+(?:,-?\d+)?\)|$)/g;
const MEDIA_ATTRIBUTES = new Set([
  'autoplay',
  'crossorigin',
  'loop',
  'muted',
  'playback-rate',
  'preload',
  'src',
  'volume'
]);
const LYRIC_ATTRIBUTES = new Set(['lyrics-src', 'translation-src']);
const REDUCED_MOTION = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function numberOr(value, fallback) {
  if (value == null || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function timestampToSeconds(match) {
  const hours = numberOr(match[1], 0);
  const minutes = numberOr(match[2], 0);
  const seconds = numberOr(String(match[3]).replace(':', '.'), 0);
  return hours * 3600 + minutes * 60 + seconds;
}

function unwrapLyricsSource(source, format) {
  let value = source;
  if (typeof value === 'string' && value.trimStart().startsWith('{')) {
    try {
      value = JSON.parse(value);
    } catch { /* YRC may start with one JSON credit per line. */ }
  }
  if (!value || typeof value !== 'object') return { primary: String(value ?? '') };
  if (Array.isArray(value.c) && value.t != null) return { primary: JSON.stringify(value) };

  const root = value.data && typeof value.data === 'object' ? value.data : value;
  const firstText = (...values) => values.find(item => typeof item === 'string' && item.trim());
  const yrc = root.yrc?.lyric;
  const lrc = root.lrc?.lyric;
  const generic = firstText(root.lyrics, root.lyric);
  const hasYrc = format !== 'lrc' && firstText(yrc) && yrc.split(/\r\n?|\n/).some(line =>
    parseYrcLine(line.trim())?.text.trim());
  const primary = hasYrc ? yrc : firstText(format === 'yrc' ? yrc : lrc, generic);
  if (!primary && ![yrc, lrc, root.lyrics, root.lyric].some(item => typeof item === 'string')) {
    throw new TypeError('Expected yrc.lyric, lrc.lyric, lyrics, or lyric in the lyrics JSON.');
  }
  const translation = firstText(hasYrc && root.ytlrc?.lyric, root.tlyric?.lyric,
    root.translation?.lyric, root.translation, root.ytlrc?.lyric);
  return { primary: primary ?? '', translation };
}

function parseSpecialJsonLine(line) {
  if (!line.startsWith('{') || !line.endsWith('}')) return null;

  try {
    const value = JSON.parse(line);
    if (!Number.isFinite(Number(value.t)) || !Array.isArray(value.c)) return null;
    return {
      duration: 0,
      text: value.c.map((item) => item?.tx ?? '').join(''),
      time: Number(value.t) / 1000,
      words: []
    };
  } catch {
    return null;
  }
}

function parseYrcLine(line) {
  const lineMatch = line.match(YRC_LINE_PATTERN);
  if (!lineMatch) return null;

  const lineStart = Number(lineMatch[1]) / 1000;
  const lineDuration = Number(lineMatch[2]) / 1000;
  const wordSource = lineMatch[3];
  const tags = [...wordSource.matchAll(YRC_WORD_PATTERN)];
  // Some providers use offsets relative to the line. Decide once for the whole row.
  const origin = tags.length && Number(tags[0][1]) < Number(lineMatch[1]) ? lineStart : 0;
  const words = tags.map(match => ({
    start: Math.round(origin * 1000 + Number(match[1])) / 1000,
    duration: Number(match[2]) / 1000,
    text: match[3]
  }));

  return {
    duration: lineDuration,
    text: words.length > 0 ? words.map((word) => word.text).join('') : wordSource.replace(YRC_WORD_PATTERN, ''),
    time: lineStart,
    words
  };
}

function parseLrcLine(line) {
  TIME_TAG_PATTERN.lastIndex = 0;
  const matches = [...line.matchAll(TIME_TAG_PATTERN)];
  if (matches.length === 0 || matches[0].index !== 0) return [];

  const text = line.replace(TIME_TAG_PATTERN, '').trim();
  return matches.map((match) => ({
    duration: 0,
    text,
    time: timestampToSeconds(match),
    words: []
  }));
}

function parseRawLyrics(source, requestedFormat = 'auto') {
  const normalized = String(source ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const sourceLines = normalized.split('\n');
  const metadata = {};
  const lines = [];
  let offset = 0;
  let detectedFormat = requestedFormat === 'auto' ? 'lrc' : requestedFormat;

  for (const rawLine of sourceLines) {
    const line = rawLine.trim();
    if (!line) continue;

    const metadataMatch = line.match(/^\[([a-z][\w-]*):([^\]]*)\]$/i);
    if (metadataMatch && !/^\d+$/.test(metadataMatch[1])) {
      const key = metadataMatch[1].toLowerCase();
      const value = metadataMatch[2].trim();
      metadata[key] = value;
      if (key === 'offset') offset = numberOr(value, 0) / 1000;
      continue;
    }

    const specialLine = parseSpecialJsonLine(line);
    if (specialLine) {
      lines.push(specialLine);
      continue;
    }

    if (requestedFormat !== 'lrc') {
      const yrcLine = parseYrcLine(line);
      if (yrcLine) {
        detectedFormat = 'yrc';
        lines.push(yrcLine);
        continue;
      }
    }

    if (requestedFormat !== 'yrc') lines.push(...parseLrcLine(line));
  }

  lines.sort((left, right) => left.time - right.time);

  // Apply every timestamp first. Mixing shifted starts with raw ends changes durations.
  const shift = time => Math.max(0, Math.round((time + offset) * 1000) / 1000);
  for (const line of lines) {
    const end = shift(line.time + line.duration);
    line.time = shift(line.time);
    if (line.duration > 0) line.duration = Math.round((end - line.time) * 1000) / 1000;
    for (const word of line.words) {
      const wordEnd = shift(word.start + word.duration);
      word.start = shift(word.start);
      word.duration = Math.round((wordEnd - word.start) * 1000) / 1000;
    }
  }
  lines.forEach((line, index) => {
    if (line.duration > 0 || line.words.length) return;
    const next = lines[index + 1];
    line.duration = next ? Math.round((next.time - line.time) * 1000) / 1000 : 4;
  });

  return { format: detectedFormat, lines, metadata };
}

/**
 * Parse standard LRC, NetEase YRC, or a NetEase-style JSON response.
 */
export function parseLyrics(source, options = {}) {
  const format = options.format ?? 'auto';
  if (!['auto', 'lrc', 'yrc'].includes(format)) {
    throw new TypeError(`Unsupported lyrics format: ${format}`);
  }

  const unwrapped = unwrapLyricsSource(source, format);
  const parsed = parseRawLyrics(unwrapped.primary, format);
  const translationLines = unwrapped.translation
    ? parseRawLyrics(unwrapped.translation, 'auto').lines
    : [];

  return { ...parsed, translationLines };
}

/**
 * Match translations by nearest timestamp instead of requiring exact equality.
 */
export function mergeTranslations(lines, translations, tolerance = 0.5) {
  if (!Array.isArray(lines) || !Array.isArray(translations) || translations.length === 0) {
    return Array.isArray(lines) ? lines.map((line) => ({ ...line })) : [];
  }

  let translationIndex = 0;
  return lines.map((line) => {
    while (
      translationIndex + 1 < translations.length
      && Math.abs(translations[translationIndex + 1].time - line.time)
        <= Math.abs(translations[translationIndex].time - line.time)
    ) {
      translationIndex += 1;
    }

    const candidate = translations[translationIndex];
    const translation = candidate && Math.abs(candidate.time - line.time) <= tolerance
      ? candidate.text
      : undefined;
    return { ...line, translation };
  });
}

/** Find the last line whose timestamp is not greater than currentTime. */
export function findActiveLine(lines, currentTime) {
  if (!Array.isArray(lines) || lines.length === 0 || !Number.isFinite(currentTime)) return -1;
  let low = 0;
  let high = lines.length - 1;
  let result = -1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (lines[middle].time <= currentTime + 1e-7) {
      result = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return result;
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const wholeSeconds = Math.floor(seconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const remainingSeconds = wholeSeconds % 60;
  const body = `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${body}` : body;
}

// Empty LRC cues explicitly end a phrase. A long plain LRC line alone is not evidence of silence.
function collectGaps(lines) {
  const gaps = new Map();
  const add = (after, start, end) => {
    if (end - start >= 5 - 1e-7) gaps.set(after, { after, start, end });
  };
  if (lines.length) add(-1, 0, lines[0].time);
  for (let i = 0; i + 1 < lines.length; i++) {
    const line = lines[i];
    const end = line.text.trim() ? line.time + line.duration : line.time;
    const sungUntil = line.words.reduce((last, w) => Math.max(last, w.start + w.duration), end);
    add(i, Math.round(sungUntil * 1000) / 1000, lines[i + 1].time);
  }
  return gaps;
}

// A lightly underdamped spring, sampled once and played by the compositor.
function springFrames(distance) {
  const damping = .76;
  const frequency = 10.5;
  const damped = Math.sqrt(1 - damping ** 2);
  return Array.from({ length: 31 }, (_, i) => {
    const t = frequency * i / 30;
    const displacement = Math.exp(-damping * t) * (Math.cos(damped * t)
      + damping / damped * Math.sin(damped * t));
    const offset = i === 30 ? 0 : Math.round(distance * displacement * 1000) / 1000;
    return { transform: 'translateY(' + offset + 'px)' };
  });
}

// Sample a small, quantized image. Ignore transparent padding and favor saturated swatches.
export function extractPalette(pixels) {
  const buckets = new Map();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    if (!buckets.has(key)) buckets.set(key, { sum: [0, 0, 0], count: 0 });
    const bucket = buckets.get(key);
    bucket.count++;
    bucket.sum[0] += r;
    bucket.sum[1] += g;
    bucket.sum[2] += b;
  }
  if (!buckets.size) return null;

  const mix = (a, b, weight) => a.map((v, i) => Math.round(v + (b[i] - v) * weight));
  const hex = rgb => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('');
  const swatches = Array.from(buckets.values(), ({ sum, count }) => {
    const rgb = sum.map(c => Math.round(c / count));
    const chroma = Math.max(...rgb) - Math.min(...rgb);
    const score = Math.sqrt(count) * (chroma + 12) * (.25 + Math.max(...rgb) / 255);
    return { rgb, score, count };
  });
  const dominant = swatches.reduce((a, b) => a.count >= b.count ? a : b).rgb;
  const primary = swatches.reduce((a, b) => a.score >= b.score ? a : b).rgb;
  const distanceScore = s => s.score * Math.hypot(...s.rgb.map((v, i) => v - primary[i]));
  const secondary = swatches.reduce((a, b) => distanceScore(a) >= distanceScore(b) ? a : b).rgb;
  const base = mix([11, 13, 22], dominant, .13);
  const luminance = rgb => rgb.reduce((sum, c, i) => {
    const x = c / 255;
    const linear = x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
    return sum + linear * [.2126, .7152, .0722][i];
  }, 0);
  const lighten = (rgb, minimum) => {
    let color = rgb;
    while (luminance(color) < minimum) color = mix(color, [255, 255, 255], .1);
    return color;
  };
  // Leave headroom for the translucent background layers and for dark transport icons.
  const accent = lighten(primary, .57);
  return {
    accent: hex(accent), secondary: hex(lighten(secondary, .24)), background: hex(base),
    text: hex(mix(accent, [255, 255, 255], .92)), muted: hex(lighten(mix(secondary, accent, .35), .57)),
    line: hex(lighten(mix(secondary, [235, 239, 252], .5), .51)), contrast: '#10121c'
  };
}

const template = `
  <style>
    :host {
      --lrc-accent: #9edbff;
      --lrc-accent-contrast: #0b1b30;
      --lrc-background: #141c2b;
      --lrc-surface: #ffffff0d;
      --lrc-text: #f5f8ff;
      --lrc-muted: #a7b5cb;
      --lrc-line: #95a4ba;
      --lrc-radius: 26px;
      --lrc-font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      display: block;
      min-width: 0;
      container-type: inline-size;
      color: var(--lrc-text);
      color-scheme: dark;
      font: 16px/1.45 var(--lrc-font-family);
    }

    *, *::before, *::after { box-sizing: border-box; }
    [hidden], audio { display: none !important; }
    button, input { font: inherit; color: inherit; cursor: pointer; margin: 0; }
    button { border: 0; background: transparent; padding: 0; }
    :focus-visible { outline: 2px solid var(--lrc-accent); outline-offset: 2px; }
    svg { width: 22px; height: 22px; fill: currentColor; flex: none; }

    .player {
      --panel-height: 300px;
      background: radial-gradient(ellipse at left top, #799ad51c, transparent 68%), var(--lrc-background);
      border: 1px solid #ffffff17;
      border-radius: var(--lrc-radius);
      box-shadow: 0 20px 55px #05081840;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 18px;
      padding: clamp(16px, 5cqi, 28px);
    }

    .metadata, .lyrics-panel > header, .transport, .timeline, .volume, .icon-button, .text-button {
      display: flex;
      align-items: center;
    }
    .metadata { gap: 16px; min-width: 0; }
    .cover {
      flex: none;
      display: grid;
      place-items: center;
      background: var(--lrc-surface);
      border-radius: 14px;
      overflow: hidden;
      width: 68px;
      aspect-ratio: 1;
      box-shadow: 0 8px 20px #030b1a38;
    }
    .cover img, ::slotted([slot="cover"]) { width: 100%; height: 100%; object-fit: cover; }
    .cover-fallback { font-size: 32px; color: var(--lrc-accent); }
    .copy { min-width: 0; }
    .title, .artist { margin: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
    .title { font-size: 22px; font-weight: 700; letter-spacing: -.025em; }
    .artist { font-size: 14px; color: var(--lrc-muted); margin-top: 2px; }

    .lyrics-panel { min-width: 0; }
    .lyrics-panel > header {
      justify-content: space-between;
      height: 36px;
      margin-bottom: 10px;
    }
    .caption { display: flex; align-items: center; gap: 9px; font-size: 14px; font-weight: 600; }
    .caption svg { color: var(--lrc-accent); width: 19px; }
    .text-button {
      font-size: 13px;
      font-weight: 600;
      gap: 6px;
      height: 32px;
      min-width: 48px;
      justify-content: center;
      padding: 0 11px;
      border-radius: 9px;
      background: var(--lrc-surface);
      color: var(--lrc-muted);
    }
    .text-button svg { width: 16px; }
    .text-button:hover, .text-button[aria-pressed="true"] {
      color: var(--lrc-accent);
      background: color-mix(in srgb, var(--lrc-accent) 12%, transparent);
    }
    .lyrics {
      position: relative;
      height: var(--lrc-lyrics-height, var(--panel-height));
      overflow: hidden auto;
      overflow-anchor: none;
      overscroll-behavior-y: contain;
      scrollbar-width: none;
      mask-image: linear-gradient(transparent, black 10%, black 87%, transparent);
    }
    .lyrics::-webkit-scrollbar { display: none; }
    .lyrics:focus-visible, .lyric-line:focus-visible { outline-offset: -2px; border-radius: 8px; }
    /* Spacers are relative to the scrollport height, independent of line wrapping. */
    .lyrics:has(.lyric-line)::before, .lyrics:has(.lyric-line)::after {
      content: "";
      display: block;
      height: 50%;
    }
    :host([no-auto-scroll]) .lyrics:has(.lyric-line)::before,
    :host([no-auto-scroll]) .lyrics:has(.lyric-line)::after { height: 8%; }
    .empty { height: 100%; display: grid; place-items: center; text-align: center; color: var(--lrc-muted); }
    .lyric-line {
      background: transparent;
      display: block;
      width: 100%;
      color: var(--lrc-line);
      padding: 12px 5px;
      text-align: center;
      overflow-wrap: anywhere;
      transition: color 320ms ease, opacity 360ms ease, filter 360ms ease;
    }
    button.lyric-line:not(.active):hover { color: var(--lrc-text); }
    .primary {
      display: block;
      font-size: clamp(19px, 3cqi, 24px);
      letter-spacing: -.02em;
      font-weight: 700;
      line-height: 1.32;
      white-space: pre-wrap;
      text-wrap: balance;
      transform-origin: center;
      transform: scale(.93);
      transition: transform 480ms cubic-bezier(.22, 1, .36, 1);
    }
    .active .primary, .lyric-line:focus-visible .primary { transform: none; }
    @media (prefers-reduced-motion: no-preference) {
      :host([playing]:not([no-auto-scroll], [lyrics-animation="none"])) .lyrics:not(.browsing)
        .lyric-line:not(.active, :hover, :focus-visible) {
        filter: blur(calc(var(--lrc-blur, 1.4px) * var(--depth, 0)));
        opacity: calc(1 - var(--depth, 0) * .32);
      }
      :host([word-animation="float"]) .active .word {
        transform: translateY(var(--lift, 0)) scale(var(--stretch, 1));
        text-shadow: 0 0 var(--glow, 0px) color-mix(in srgb, var(--lrc-accent) var(--shine, 0%), transparent);
      }
    }
    :host([lyrics-animation="none"]) :is(.lyric-line, .primary) { transition: none; }
    :host([lyrics-animation="none"]) .primary { transform: none; }
    :host([word-animation="float"]) .word { display: inline-block; max-width: 100%; }
    .interlude {
      height: 50px; display: flex; align-items: center; justify-content: center; gap: 7px;
      color: var(--lrc-muted); opacity: .46;
    }
    .interlude.active { color: var(--lrc-accent); opacity: 1; }
    .interlude i { display: block; width: 9px; height: 9px; border-radius: 50%; background: currentColor; }
    @container (min-width: 740px) {
      .interlude { justify-content: flex-start; padding-left: 6px; }
    }
    .translation { display: block; font-size: 14px; line-height: 1.6; margin-top: 4px; opacity: .85; }
    .lyric-line.active { color: var(--lrc-accent); }
    .active .translation { color: var(--lrc-text); opacity: 1; }
    :host(:not([show-translation])) .translation { display: none; }
    .word { --word-progress: 0%; }
    .active .word {
      background: linear-gradient(90deg, var(--lrc-accent) var(--word-progress), var(--lrc-text) var(--word-progress));
      background-clip: text;
      -webkit-background-clip: text;
      color: transparent;
    }

    .controls { display: grid; gap: 12px; min-width: 0; }
    .timeline { gap: 12px; }
    .time { color: var(--lrc-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    .range-wrap { flex: 1; min-width: 0; display: flex; position: relative; }
    .preview {
      position: absolute;
      bottom: 100%; left: 50%; transform: translateX(-50%); z-index: 3;
      width: max-content; max-width: min(390px, 85cqi); pointer-events: none;
      padding: 8px 13px; border-radius: 12px; text-align: center;
      overflow-wrap: anywhere; font-size: 13px; font-weight: 600;
      color: var(--lrc-text); background: var(--lrc-background);
      box-shadow: 0 6px 25px #0005; border: 1px solid #ffffff24;
    }
    input[type="range"] {
      min-width: 0;
      width: 100%;
      height: 24px;
      appearance: none;
      background: transparent;
      --track: linear-gradient(to right, var(--lrc-accent) var(--fill, 0%), #ffffff45 0 var(--buffered, 0%), #ffffff21 0);
    }
    input::-webkit-slider-runnable-track { height: 4px; background: var(--track); border-radius: 4px; }
    input::-moz-range-track { height: 4px; background: var(--track); border-radius: 4px; }
    input::-webkit-slider-thumb {
      appearance: none; height: 12px; width: 12px; margin-top: -4px;
      background: var(--lrc-text); border-radius: 50%;
    }
    input::-moz-range-thumb { height: 12px; width: 12px; background: var(--lrc-text); border-radius: 50%; border: none; }
    .transport { justify-content: space-between; gap: 6px; }
    .transport-side { flex: 1; min-width: 0; }
    .volume { margin-left: auto; gap: 5px; width: min(100%, 86px); }
    .volume svg { width: 19px; }
    .icon-button { justify-content: center; width: 38px; height: 42px; border-radius: 50%; }
    .skip svg { width: 24px; height: 24px; }
    .skip.forward svg { transform: scaleX(-1); }
    .icon-button:hover { color: var(--lrc-accent); }
    .play-button, .play-button:hover {
      background: var(--lrc-accent);
      color: var(--lrc-accent-contrast);
      height: 54px;
      width: 54px;
      transition: transform 150ms ease;
    }
    .play-button:hover { transform: scale(1.05); }
    .play-button svg { height: 28px; width: 28px; }
    .pause-icon, :host([playing]) .play-icon { display: none; }
    :host([playing]) .pause-icon { display: block; }

    @container (min-width: 740px) {
      :host(:not([compact])) .player {
        --panel-height: 420px;
        grid-template-columns: minmax(260px, 34%) minmax(0, 1fr);
        padding: clamp(28px, 4cqi, 42px);
        gap: 16px clamp(24px, 4cqi, 56px);
        grid-template-rows: 1fr auto;
      }
      .metadata { flex-direction: column; align-items: flex-start; justify-content: center; }
      .copy { width: 100%; }
      .title { font-size: 26px; }
      .cover { width: min(100%, 300px); border-radius: 18px; align-self: center; }
      .lyrics-panel {
        grid-area: 1 / 2 / 3 / 3;
        align-self: center;
        border-left: 1px solid #ffffff14;
        padding-left: clamp(24px, 4cqi, 56px);
      }
      .lyric-line { text-align: left; padding: 13px 4px; }
      .primary { transform-origin: left center; }
    }
    :host([compact]) .player { --panel-height: 200px; padding: 16px; gap: 10px; }
    :host([compact]) .metadata { flex-direction: row; align-items: center; justify-content: flex-start; }
    :host([compact]) .cover { width: 48px; border-radius: 10px; }
    :host([compact]) .lyrics-panel { grid-area: auto; padding: 0; border: none; }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition: none !important; }
      .primary { transform: none; }
    }
    .player {
      isolation: isolate;
      overflow: clip;
      position: relative;
      color: var(--lrc-text);
      background-color: var(--lrc-background);
      transition: background-color 750ms ease, color 500ms ease;
    }
    .backdrop {
      position: absolute;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      overflow: hidden;
      border-radius: inherit;
    }
    .wash {
      position: absolute;
      inset: -35%;
      background: radial-gradient(ellipse closest-side, currentColor, transparent);
      opacity: 0;
      transition: color 900ms ease, opacity 700ms ease;
    }
    .warm { color: var(--lrc-accent); transform: translate(-29%, -23%); }
    .cool { color: var(--lrc-secondary, #8972cc); transform: translate(22%, 18%); }
    :host([background="fluid"]) .warm { opacity: .14; animation: drift 17s ease-in-out infinite alternate; }
    :host([background="fluid"]) .cool { opacity: .19; animation: tide 21s ease-in-out infinite alternate; }
    :host([background="fluid"]:not([playing])) .wash { animation-play-state: paused; }
    @keyframes drift {
      0% { transform: translate(-29%, -23%) scale(.98); }
      53% { transform: translate(6%, -19%) scale(1.12); }
      100% { transform: translate(26%, 17%) scale(.9); }
    }
    @keyframes tide {
      0% { transform: translate(22%, 18%); }
      48% { transform: translate(-15%, 21%) scale(.84); }
      100% { transform: translate(-19%, -21%) scale(1.12); }
    }
    .fullscreen-button { width: 34px; height: 34px; flex: none; }
    .fullscreen-button svg { width: 18px; }
    .fullscreen-button[aria-pressed="true"] .enter, .fullscreen-button[aria-pressed="false"] .exit { display: none; }
    .lyrics-panel > header { gap: 7px; justify-content: flex-start; }
    .caption { margin-right: auto; }
    .caption, .text-button { white-space: nowrap; }
    @container (max-width: 355px) {
      .lyrics-panel > header { gap: 4px; }
      .text-button { min-width: 37px; padding: 0 7px; font-size: 12px; }
      .caption { gap: 5px; font-size: 13px; }
      .translation-button svg, .caption svg, .volume svg { display: none; }
      .transport { gap: 3px; }
      .skip { width: 34px; }
    }
    :host([layout="immersive"]:not([compact])) .player {
      --panel-height: clamp(210px, 42svh, 380px);
      background-image: linear-gradient(125deg, #ffffff06, #00000014);
      border-color: #ffffff20;
    }
    :host([layout="immersive"]:not([compact])) .cover { border-radius: 16%; }
    :host([layout="immersive"]:not([compact])) .primary {
      font-size: clamp(21px, 2.85cqi, 35px);
      font-weight: 720;
      letter-spacing: -.032em;
    }
    :host([layout="immersive"]:not([compact])) .translation { font-size: clamp(14px, 1.6cqi, 18px); }
    :host([layout="immersive"]:not([compact])) .lyric-line { padding-block: 16px; }
    :host([layout="immersive"]:not([compact])) .lyrics { mask-image: linear-gradient(transparent, black 16%, black 84%, transparent); }
    @container (min-width: 740px) {
      :host([layout="immersive"]:not([compact])) .player {
        --panel-height: clamp(396px, 58svh, 590px);
        gap: 12px clamp(36px, 6cqi, 92px);
        grid-template-columns: minmax(270px, 36%) minmax(0, 1fr);
        padding: clamp(32px, 5cqi, 68px);
      }
      :host([layout="immersive"]:not([compact])) .lyrics-panel { border: 0; padding: 0; }
      :host([layout="immersive"]:not([compact])) .cover {
        width: min(100%, max(245px, 39svh)); border-radius: 6%;
        box-shadow: 0 20px 46px #0709144d, 0 0 0 1px #ffffff18;
      }
      :host([layout="immersive"]:not([compact])) .metadata { gap: 22px; justify-content: flex-end; }
      :host([layout="immersive"]:not([compact])) .title { font-size: clamp(24px, 2.7cqi, 36px); }
      :host([layout="immersive"]:not([compact])) .artist { font-size: 16px; }
    }
    :host(:fullscreen) { width: 100%; height: 100%; overflow: auto; background-color: var(--lrc-background); }
    :host(:fullscreen) .player { min-height: 100svh; border: 0; border-radius: 0; align-content: center; }
    :host(:fullscreen) .lyrics { height: max(160px, 100svh - 350px); }
    @container (min-width: 740px) {
      :host(:fullscreen:not([compact])) .player { grid-template-rows: auto auto; }
      :host(:fullscreen:not([compact])) .lyrics { height: max(240px, 100svh - 204px); }
    }
    @media (prefers-reduced-motion: reduce) {
      :host([background="fluid"]) .wash { animation: none; }
      .play-button:hover { transform: none; }
    }
  </style>
  <article class="player" part="player">
    <div class="backdrop" aria-hidden="true">
      <div class="wash warm"></div>
      <div class="wash cool"></div>
    </div>
    <header class="metadata" part="metadata">
      <div class="cover" part="cover">
        <slot name="cover">
          <img alt="" hidden part="poster">
          <span class="cover-fallback" aria-hidden="true">♪</span>
        </slot>
      </div>
      <div class="copy">
        <p class="title" part="title"><slot name="title">Untitled track</slot></p>
        <p class="artist" part="artist"><slot name="artist">Unknown artist</slot></p>
      </div>
    </header>

    <section class="lyrics-panel" part="lyrics-panel">
      <header>
        <span class="caption">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 8v4m4-8v12m4-14v16m4-12v8m4-6v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          同步歌词
        </span>
        <button class="text-button follow-button" type="button" part="follow-button" hidden>回到当前</button>
        <button class="text-button translation-button" type="button" aria-label="显示翻译" aria-pressed="false" hidden part="translation-button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h13M8 3v3M5 9c1 3 4 6 7 7M12 6c-1 5-5 10-10 12M12 21l5-12 5 12m-8-4h6" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none"/></svg>
          翻译
        </button>
        <button type="button" class="icon-button fullscreen-button" hidden aria-label="进入全屏" part="fullscreen-button">
          <svg viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-width="2" aria-hidden="true">
            <path fill="none" class="enter" d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>
            <path fill="none" class="exit" d="M4 10h6V4m4 0v6h6m0 4h-6v6m-4 0v-6H4"/>
          </svg>
        </button>
      </header>
      <div class="lyrics" aria-label="同步歌词" part="lyrics" tabindex="0">
        <div class="empty">请设置 lyrics-src 或调用 setLyrics()</div>
      </div>
    </section>

    <footer class="controls" part="controls">
      <div class="timeline">
        <span class="time current-time">00:00</span>
        <div class="range-wrap">
          <output class="preview" part="preview" hidden></output>
          <input class="progress" type="range" disabled min="0" max="0" step="0.01" value="0" aria-label="播放进度" part="progress">
        </div>
        <span class="time duration">00:00</span>
      </div>
      <div class="transport">
        <div class="transport-side">
          <button class="text-button rate-button" type="button" aria-label="切换播放速度" part="rate-button">1×</button>
        </div>
        <button type="button" class="icon-button skip back" aria-label="后退 10 秒">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 10a8.5 8.5 0 1 1 .3 6M4 5v5h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            <text x="12" y="16" font-size="9" text-anchor="middle" font-weight="700">10</text>
          </svg>
        </button>
        <button class="icon-button play-button" type="button" aria-label="播放" part="play-button">
          <svg class="play-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.4v13.2a1 1 0 0 0 1.55.83l9.3-6.6a1 1 0 0 0 0-1.66l-9.3-6.6A1 1 0 0 0 8 5.4Z"/></svg>
          <svg class="pause-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5A1.5 1.5 0 0 1 8.5 4h1A1.5 1.5 0 0 1 11 5.5v13A1.5 1.5 0 0 1 9.5 20h-1A1.5 1.5 0 0 1 7 18.5v-13Zm6 0A1.5 1.5 0 0 1 14.5 4h1A1.5 1.5 0 0 1 17 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5v-13Z"/></svg>
        </button>
        <button type="button" class="icon-button skip forward" aria-label="前进 10 秒">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 10a8.5 8.5 0 1 1 .3 6M4 5v5h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            <text x="12" y="16" font-size="9" text-anchor="middle" font-weight="700" transform="translate(24) scale(-1 1)">10</text>
          </svg>
        </button>
        <div class="transport-side">
          <label class="volume">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm11.5.15v5.7a4 4 0 0 0 0-5.7Zm0-4.15v2.05a6 6 0 0 1 0 9.9V19a8 8 0 0 0 0-14Z"/></svg>
            <span class="sr-only" hidden>音量</span>
            <input class="volume-range" type="range" min="0" max="1" step="0.01" value="0.8" aria-label="音量" part="volume">
          </label>
        </div>
      </div>
    </footer>
    <audio></audio>
  </article>
`;

export class LrcPlayerElement extends BaseHTMLElement {
  static get observedAttributes() {
    return [
      ...MEDIA_ATTRIBUTES,
      ...LYRIC_ATTRIBUTES,
      'artist',
      'theme',
      'fullscreen',
      'layout',
      'compact',
      'interlude',
      'lyrics-animation',
      'word-animation',
      'lyrics-offset',
      'no-auto-scroll',
      'poster',
      'seekable-lyrics',
      'show-translation',
      'title'
    ];
  }

  constructor() {
    super();
    if (!this.attachShadow) return;

    this.attachShadow({ mode: 'open' }).innerHTML = template;
    this._audio = this.shadowRoot.querySelector('audio');
    this._panel = this.shadowRoot.querySelector('.player');
    this._coverSlot = this.shadowRoot.querySelector('slot[name="cover"]');
    this._fullscreenButton = this.shadowRoot.querySelector('.fullscreen-button');
    this._palette = null;
    this._paletteVersion = 0;
    this._lyricsElement = this.shadowRoot.querySelector('.lyrics');
    this._followButton = this.shadowRoot.querySelector('.follow-button');
    this._preview = this.shadowRoot.querySelector('.preview');
    this._playButton = this.shadowRoot.querySelector('.play-button');
    this._translationButton = this.shadowRoot.querySelector('.translation-button');
    this._progress = this.shadowRoot.querySelector('.progress');
    this._volumeRange = this.shadowRoot.querySelector('.volume-range');
    this._rateButton = this.shadowRoot.querySelector('.rate-button');
    this._currentTimeElement = this.shadowRoot.querySelector('.current-time');
    this._durationElement = this.shadowRoot.querySelector('.duration');
    this._posterElement = this.shadowRoot.querySelector('.cover img');
    this._coverFallback = this.shadowRoot.querySelector('.cover-fallback');
    this._lines = [];
    this._lineElements = [];
    this._wordRows = [];
    this._gaps = new Map();
    this._activeGap = null;
    this._depthRows = new Set();
    this._activeLineIndex = -1;
    this._lineAnimations = new Set();
    this._animationFrame = 0;
    this._resumeFollowTimer = 0;
    this._followLyrics = true;
    this._loadVersion = 0;
    this._lyricsReady = Promise.resolve([]);
  }

  connectedCallback() {
    if (!this._audio || this._connectionController) return;
    this._connectionController = new AbortController();
    this._bindEvents(this._connectionController.signal);
    this._resizeObserver = new ResizeObserver(() => this._alignLyrics());
    this._resizeObserver.observe(this._lyricsElement);
    this._syncAllAttributes();
    if (!this._inlineLyrics) this._queueLyricsLoad();
    this._updatePlaybackState(this.currentTime, true);
  }

  disconnectedCallback() {
    this._connectionController?.abort();
    this._connectionController = null;
    this._resizeObserver?.disconnect();
    this._paletteVersion++;
    this._cancelLineAnimations();
    this._resumeFollow();
    this._invalidateLyrics();
    this._cancelPreview();
    this._setPlaying(false);
    this._audio?.pause();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (!this._audio || oldValue === newValue) return;
    if (MEDIA_ATTRIBUTES.has(name)) this._syncMediaAttribute(name);
    if (LYRIC_ATTRIBUTES.has(name) && !this._settingUrls) {
      this._inlineLyrics = false;
      if (this.isConnected) this._queueLyricsLoad();
      else this._invalidateLyrics();
    }
    if (['artist', 'title'].includes(name)) this._renderMetadata();
    if (name === 'poster' && this.isConnected) this._syncPoster();
    if (name === 'theme') this._refreshPalette();
    if (name === 'fullscreen') this._syncFullscreen();
    if (name === 'layout' || name === 'compact') this._alignLyrics();
    if (name === 'show-translation') this._syncTranslationState();
    if (name === 'lyrics-offset') {
      this._lyricsOffset = numberOr(newValue, 0);
      if (this.hasAttribute('seekable-lyrics')) {
        this._lineElements.forEach((element, index) => {
          if (element) this._setSeekLabel(element, this._lines[index]);
        });
      }
      this._updatePlaybackState(this.currentTime, true);
    }
    if (name === 'no-auto-scroll') {
      this._resumeFollow();
      this._alignLyrics();
    }
    if (name === 'lyrics-animation') this._alignLyrics();
    if (['interlude', 'seekable-lyrics', 'word-animation'].includes(name) && this._lines.length) {
      this._renderLyrics();
      this._updatePlaybackState(this.currentTime, true);
    }
  }

  get audio() { return this._audio; }
  get lyricsReady() { return this._lyricsReady; }
  get duration() { return Number.isFinite(this._audio?.duration) ? this._audio.duration : 0; }
  get paused() { return this._audio?.paused ?? true; }
  get currentLine() { return this._lines[this._activeLineIndex] ?? null; }

  get src() { return this.getAttribute('src') ?? ''; }
  set src(value) { this._setStringAttribute('src', value); }
  get lyricsSrc() { return this.getAttribute('lyrics-src') ?? ''; }
  set lyricsSrc(value) { this._setStringAttribute('lyrics-src', value); }
  get translationSrc() { return this.getAttribute('translation-src') ?? ''; }
  set translationSrc(value) { this._setStringAttribute('translation-src', value); }
  get poster() { return this.getAttribute('poster') ?? ''; }
  set poster(value) { this._setStringAttribute('poster', value); }

  get artist() { return this.getAttribute('artist') ?? ''; }
  set artist(value) { this._setStringAttribute('artist', value); }
  get compact() { return this.hasAttribute('compact'); }
  set compact(value) { this.toggleAttribute('compact', Boolean(value)); }
  get seekableLyrics() { return this.hasAttribute('seekable-lyrics'); }
  set seekableLyrics(value) { this.toggleAttribute('seekable-lyrics', Boolean(value)); }
  get noAutoScroll() { return this.hasAttribute('no-auto-scroll'); }
  set noAutoScroll(value) { this.toggleAttribute('no-auto-scroll', Boolean(value)); }
  get layout() { return this.getAttribute('layout') === 'immersive' ? 'immersive' : 'classic'; }
  set layout(value) { this._setStringAttribute('layout', value); }
  get theme() { return this.getAttribute('theme') === 'auto' ? 'auto' : 'default'; }
  set theme(value) { this._setStringAttribute('theme', value); }
  get background() { return this.getAttribute('background') === 'fluid' ? 'fluid' : 'static'; }
  set background(value) { this._setStringAttribute('background', value); }
  get palette() { return this._palette; }
  get fullscreen() { return this.hasAttribute('fullscreen'); }
  set fullscreen(value) { this.toggleAttribute('fullscreen', Boolean(value)); }
  get fullscreenActive() { return this.getRootNode().fullscreenElement === this; }

  async toggleFullscreen() {
    if (this.fullscreenActive) await this.ownerDocument.exitFullscreen();
    else if (this.requestFullscreen) await this.requestFullscreen();
    else throw new Error('浏览器不支持全屏播放');
  }

  _syncFullscreen() {
    const active = this.fullscreenActive;
    this._fullscreenButton.hidden = !active && !(this.fullscreen && this.ownerDocument.fullscreenEnabled && this.requestFullscreen);
    this._fullscreenButton.setAttribute('aria-label', active ? '退出全屏' : '进入全屏');
    this._fullscreenButton.setAttribute('aria-pressed', String(active));
  }

  get interlude() { return this.hasAttribute('interlude'); }
  set interlude(value) { this.toggleAttribute('interlude', Boolean(value)); }
  get lyricsAnimation() {
    const mode = this.getAttribute?.('lyrics-animation');
    return mode === 'spring' || mode === 'none' ? mode : 'smooth';
  }
  set lyricsAnimation(value) { this._setStringAttribute('lyrics-animation', value); }
  get wordAnimation() { return this.getAttribute('word-animation') === 'float' ? 'float' : 'highlight'; }
  set wordAnimation(value) { this._setStringAttribute('word-animation', value); }
  get inInterlude() { return Boolean(this._activeGap); }
  get lyricsOffset() { return this._lyricsOffset ?? 0; }
  set lyricsOffset(value) { this.setAttribute('lyrics-offset', String(numberOr(value, 0))); }
  setLyricsOffset(ms) { this.lyricsOffset = ms; }
  _lyricTime(seconds) { return seconds - this.lyricsOffset / 1000; }
  get currentTime() { return this._audio?.currentTime ?? 0; }
  set currentTime(value) { this.seek(value); }
  get volume() { return this._audio?.volume ?? 1; }
  set volume(value) { this.setAttribute('volume', String(clamp(numberOr(value, 1), 0, 1))); }
  get playbackRate() { return this._audio?.playbackRate ?? 1; }
  set playbackRate(value) { this.setAttribute('playback-rate', String(clamp(numberOr(value, 1), 0.25, 4))); }

  get muted() { return this.hasAttribute('muted'); }
  set muted(value) { this.toggleAttribute('muted', Boolean(value)); }
  get loop() { return this.hasAttribute('loop'); }
  set loop(value) { this.toggleAttribute('loop', Boolean(value)); }
  get autoplay() { return this.hasAttribute('autoplay'); }
  set autoplay(value) { this.toggleAttribute('autoplay', Boolean(value)); }
  get showTranslation() { return this.hasAttribute('show-translation'); }
  set showTranslation(value) { this.toggleAttribute('show-translation', Boolean(value)); }

  async play() {
    if (!this._audio) return;
    try {
      await this._audio.play();
    } catch (error) {
      this._emit('lrc-error', { error, phase: 'playback' });
      throw error;
    }
  }

  pause() {
    this._audio?.pause();
  }

  async toggle() {
    if (this.paused) await this.play();
    else this.pause();
  }

  seek(seconds) {
    if (!this._audio) return;
    const maximum = Number.isFinite(this._audio.duration) ? this._audio.duration : Number.MAX_SAFE_INTEGER;
    const nextTime = clamp(numberOr(seconds, 0), 0, maximum);
    this._cancelPreview();
    this._audio.currentTime = nextTime;
    this._resumeFollow();
    this._updatePlaybackState(nextTime, true);
    this._emit('lrc-seek', { currentTime: nextTime });
  }

  setLyrics(source, translation = '') {
    this._setLyricUrls('', '');
    const version = this._invalidateLyrics();
    this._inlineLyrics = true;
    this._lyricsReady = Promise.resolve().then(() => {
      if (version !== this._loadVersion) return [];
      try {
        return this._commitLyrics(source, translation);
      } catch (error) {
        this._clearLyrics('歌词解析失败');
        this._emit('lrc-error', { error, phase: 'lyrics' });
        throw error;
      }
    });
    return this._lyricsReady;
  }

  _commitLyrics(source, translation) {
    const version = this._loadVersion;
    const parsed = parseLyrics(source);
    let translations = parsed.translationLines;
    if (translation) {
      try {
        const external = parseLyrics(translation).lines;
        if (!external.some(line => line.text.trim())) throw new TypeError('翻译中没有可用的时间标签和文本');
        translations = external;
      } catch (error) {
        this._emit('lrc-error', { error, phase: 'lyrics', url: this.translationSrc || undefined });
        if (version !== this._loadVersion) return [];
      }
    }
    const lines = mergeTranslations(parsed.lines, translations);
    this._lines = lines;
    this._activeGap = null;
    this._resumeFollow();
    this._activeLineIndex = -1;
    this._renderLyrics();
    this._updatePlaybackState(this.currentTime, true);
    if (version !== this._loadVersion) return [];
    this._emit('lrc-ready', { format: parsed.format, lines, metadata: parsed.metadata });
    return lines;
  }

  async load(options = {}) {
    const changingTrack = 'src' in options && options.src !== this.src;
    // Resetting the audio clock must not emit the first line of the previous track.
    if (changingTrack && this._lines.length) this._clearLyrics('暂无歌词');
    if ('src' in options) this.src = options.src;
    if ('title' in options) this._setStringAttribute('title', options.title);
    if ('artist' in options) this._setStringAttribute('artist', options.artist);
    if ('poster' in options) this.poster = options.poster;
    if ('lyricsOffset' in options) this.lyricsOffset = options.lyricsOffset;
    if ('lyrics' in options) return this.setLyrics(options.lyrics, options.translation);
    if (changingTrack || 'lyricsSrc' in options || 'translationSrc' in options) {
      const url = 'lyricsSrc' in options ? options.lyricsSrc : changingTrack ? '' : this.lyricsSrc;
      this._setLyricUrls(url, options.translationSrc);
      this._queueLyricsLoad();
    }
    return this.lyricsReady;
  }

  _setLyricUrls(lyrics, translation) {
    this._settingUrls = true;
    try {
      this.lyricsSrc = lyrics;
      this.translationSrc = translation;
    } finally {
      this._settingUrls = false;
    }
  }

  _setStringAttribute(name, value) {
    if (value === undefined || value === null || value === '') this.removeAttribute(name);
    else this.setAttribute(name, String(value));
  }

  _bindEvents(signal) {
    const listen = (target, name, listener, options = {}) => {
      target.addEventListener(name, listener, { ...options, signal });
    };

    listen(this._playButton, 'click', () => this.toggle().catch(() => {})); // play() emits lrc-error.
    listen(this.shadowRoot.querySelector('.back'), 'click', () => this.seek(this.currentTime - 10));
    listen(this.shadowRoot.querySelector('.forward'), 'click', () => this.seek(this.currentTime + 10));
    listen(this._coverSlot, 'slotchange', () => this._refreshPalette());
    listen(this._posterElement, 'error', () => {
      this._posterElement.hidden = true;
      this._coverFallback.hidden = false;
    });
    listen(this.ownerDocument, 'fullscreenchange', () => this._syncFullscreen());
    listen(this._fullscreenButton, 'click', () => {
      this.toggleFullscreen().catch(error => this._emit('lrc-error', { phase: 'fullscreen', error }));
    });
    listen(this._translationButton, 'click', () => { this.showTranslation = !this.showTranslation; });
    listen(this._rateButton, 'click', () => {
      const rates = [0.75, 1, 1.25, 1.5, 2];
      const currentIndex = rates.indexOf(this.playbackRate);
      this.playbackRate = rates[(currentIndex + 1) % rates.length];
    });
    listen(this._progress, 'input', () => this._previewSeek(Number(this._progress.value)));
    listen(this._progress, 'change', () => this._commitPreview());
    listen(this._progress, 'blur', () => this._commitPreview());
    listen(this._progress, 'pointercancel', () => this._cancelPreview());
    listen(this._progress, 'keydown', event => {
      if (event.key === 'Escape') this._cancelPreview();
    });
    listen(this._followButton, 'click', () => this.follow());
    listen(this._volumeRange, 'input', () => { this.volume = Number(this._volumeRange.value); });
    listen(this._lyricsElement, 'click', (event) => {
      const target = event.target.closest('button[data-line-index]');
      if (!target) return;
      const line = this._lines[Number(target.dataset.lineIndex)];
      if (line) this.seek(line.time + this.lyricsOffset / 1000);
    });

    const suspendFollow = () => {
      if (this.hasAttribute('no-auto-scroll')) return;
      this._cancelLineAnimations();
      this._followLyrics = false;
      this._followButton.hidden = false;
      this._lyricsElement.classList.add('browsing');
      clearTimeout(this._resumeFollowTimer);
      this._resumeFollowTimer = setTimeout(() => {
        this._resumeFollow();
        this._alignLyrics(true);
      }, 4000);
    };
    listen(this._lyricsElement, 'wheel', suspendFollow, { passive: true });
    listen(this._lyricsElement, 'touchmove', suspendFollow, { passive: true });
    listen(this._lyricsElement, 'keydown', (event) => {
      if (['Tab', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) suspendFollow();
    });
    if (REDUCED_MOTION) listen(REDUCED_MOTION, 'change', () => {
      this._cancelLineAnimations();
      this._updatePlaybackState(this.currentTime, true);
    });

    listen(this._audio, 'play', () => {
      this._setPlaying(true);
      this.dispatchEvent(new Event('play'));
    });
    listen(this._audio, 'pause', () => {
      this._setPlaying(false);
      this._updatePlaybackState(this.currentTime);
      this.dispatchEvent(new Event('pause'));
    });
    listen(this._audio, 'ended', () => {
      this._setPlaying(false);
      this.dispatchEvent(new Event('ended'));
    });
    listen(this._audio, 'loadedmetadata', () => {
      this._updateDuration();
      this.dispatchEvent(new Event('loadedmetadata'));
    });
    listen(this._audio, 'durationchange', () => this._updateDuration());
    listen(this._audio, 'timeupdate', () => {
      if (this.paused) this._updatePlaybackState(this.currentTime);
      this.dispatchEvent(new Event('timeupdate'));
    });
    listen(this._audio, 'progress', () => this._updateBuffered());
    listen(this._audio, 'volumechange', () => {
      this._syncVolume();
      this.dispatchEvent(new Event('volumechange'));
    });
    listen(this._audio, 'ratechange', () => {
      this._rateButton.textContent = `${this._audio.playbackRate}×`;
      this.dispatchEvent(new Event('ratechange'));
    });
    listen(this._audio, 'error', () => {
      this._setPlaying(false);
      const error = this._audio.error ?? new Error('Unknown media error');
      this._emit('lrc-error', { error, phase: 'media', url: this.src });
    });
  }

  _syncAllAttributes() {
    for (const name of MEDIA_ATTRIBUTES) this._syncMediaAttribute(name);
    this._renderMetadata();
    this._syncPoster();
    this._syncFullscreen();
    this._syncTranslationState();
  }

  _syncMediaAttribute(name) {
    if (!this._audio) return;

    switch (name) {
      case 'src': {
        const source = this.getAttribute('src');
        if (this._audio.getAttribute('src') === (source || null)) break;
        this._cancelPreview();
        this._progress.parentElement.style.removeProperty('--buffered');
        if (source) {
          this._audio.setAttribute('src', source);
        } else {
          this._audio.removeAttribute('src');
        }
        this._audio.load();
        // A media reload can reset paused without dispatching a pause event.
        this._setPlaying(false);
        this._updateDuration();
        this._updatePlaybackState(0, true);
        break;
      }
      case 'preload':
        this._audio.preload = this.getAttribute('preload') ?? 'metadata';
        break;
      case 'crossorigin':
        this._audio.crossOrigin = this.getAttribute('crossorigin');
        break;
      case 'volume':
        this._audio.volume = clamp(numberOr(this.getAttribute('volume'), 0.8), 0, 1);
        this._syncVolume();
        break;
      case 'playback-rate':
        this._audio.defaultPlaybackRate = clamp(numberOr(this.getAttribute('playback-rate'), 1), 0.25, 4);
        this._audio.playbackRate = this._audio.defaultPlaybackRate;
        this._rateButton.textContent = this.playbackRate + '×';
        break;
      case 'autoplay':
      case 'loop':
      case 'muted':
        this._audio[name] = this.hasAttribute(name);
        break;
      default:
        break;
    }
  }

  _syncVolume() {
    this._volumeRange.value = String(this.volume);
    this._volumeRange.style.setProperty('--fill', this.volume * 100 + '%');
  }

  _renderMetadata() {
    if (!this.shadowRoot) return;
    const titleSlot = this.shadowRoot.querySelector('slot[name="title"]');
    const artistSlot = this.shadowRoot.querySelector('slot[name="artist"]');
    titleSlot.textContent = this.getAttribute('title') || 'Untitled track';
    artistSlot.textContent = this.getAttribute('artist') || 'Unknown artist';

    this.setAttribute('aria-label', `${titleSlot.textContent} - ${artistSlot.textContent}`);
  }

  _syncPoster() {
    const poster = this.poster;
    if (poster && this._posterElement.getAttribute('src') !== poster) {
      this._posterElement.hidden = false;
      this._coverFallback.hidden = true;
      this._posterElement.src = poster;
    } else if (!poster) {
      this._posterElement.removeAttribute('src');
      this._posterElement.hidden = true;
      this._coverFallback.hidden = false;
    }
    this._refreshPalette();
  }

  _applyPalette(palette) {
    if (!palette && !this._palette) return;
    this._palette = palette && Object.freeze(palette);
    for (const name of ['background', 'accent', 'secondary', 'text', 'muted', 'line', 'contrast']) {
      const key = name === 'contrast' ? '--lrc-accent-contrast' : '--lrc-' + name;
      if (palette) this._panel.style.setProperty(key, palette[name]);
      else this._panel.style.removeProperty(key);
    }
    this._emit('themechange', { palette: this._palette });
  }

  async _refreshPalette() {
    const version = ++this._paletteVersion;
    if (!this.isConnected) return;
    const cover = this._coverSlot.assignedElements()[0] ?? this._posterElement;
    const src = cover.getAttribute('src');
    if (this.theme !== 'auto' || cover.localName !== 'img' || !src) {
      this._applyPalette(null);
      return;
    }
    try {
      let image = cover;
      const url = new URL(src, this.baseURI);
      if (url.origin !== this.ownerDocument.location.origin && /^https?:$/.test(url.protocol)) {
        // Sample a CORS-enabled copy so a denied canvas read never hides the poster.
        image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = url.href;
      }
      await image.decode();
      if (version !== this._paletteVersion) return;
      const canvas = this.ownerDocument.createElement('canvas');
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, 32, 32);
      this._applyPalette(extractPalette(ctx.getImageData(0, 0, 32, 32).data));
    } catch {
      if (version === this._paletteVersion) this._applyPalette(null);
    }
  }

  _invalidateLyrics() {
    this._fetchController?.abort();
    this._fetchController = null;
    return ++this._loadVersion;
  }

  _queueLyricsLoad() {
    this._inlineLyrics = false;
    const version = this._invalidateLyrics();
    // Coalesce attribute writes, but invalidate older requests synchronously.
    this._lyricsReady = Promise.resolve().then(() => {
      if (version !== this._loadVersion) return [];
      return this._loadLyricsFromSources(version);
    });
  }

  async _loadLyricsFromSources(version) {
    const lyricsUrl = this.lyricsSrc;
    const translationUrl = this.translationSrc;
    this._clearLyrics(lyricsUrl ? '歌词加载中…' : '暂无歌词');
    if (!lyricsUrl) return [];
    const controller = new AbortController();
    this._fetchController = controller;
    try {
      const [source, translation] = await Promise.all([
        this._fetchText(lyricsUrl, controller.signal),
        translationUrl ? this._fetchText(translationUrl, controller.signal).catch(error => {
          if (version === this._loadVersion) this._emit('lrc-error', { error, phase: 'lyrics', url: translationUrl });
          return '';
        }) : ''
      ]);
      if (version !== this._loadVersion) return [];
      return this._commitLyrics(source, translation);
    } catch (error) {
      if (version !== this._loadVersion) return [];
      this._clearLyrics('歌词加载失败');
      this._emit('lrc-error', { error, phase: 'lyrics', url: lyricsUrl });
      return [];
    } finally {
      if (this._fetchController === controller) this._fetchController = null;
    }
  }

  _clearLyrics(message) {
    this._activeGap = null;
    this._gaps = new Map();
    this._depthRows = new Set();
    this._lines = [];
    this._wordRows = [];
    this._activeLineIndex = -1;
    this._resumeFollow();
    this._translationButton.hidden = true;
    this._showEmpty(message);
  }

  async _fetchText(url, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`Unable to load ${url}: HTTP ${response.status}`);
    return response.text();
  }

  _showEmpty(message) {
    this._cancelLineAnimations();
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = message;
    this._lyricsElement.replaceChildren(empty);
    this._lineElements = [];
  }

  _setSeekLabel(element, line) {
    const time = formatTime(Math.max(0, line.time + this.lyricsOffset / 1000));
    element.setAttribute('aria-label', '跳转到 ' + time + '，' + (line.text || '间奏'));
  }

  _renderLyrics() {
    this._cancelLineAnimations();
    this._activeGap = null;
    this._gaps = this.interlude ? collectGaps(this._lines) : new Map();
    this._depthRows.clear();
    this._floatWords = this.wordAnimation === 'float';
    this._wordRows = [];
    if (this._lines.length === 0) {
      this._showEmpty('没有可显示的歌词');
      this._translationButton.hidden = true;
      return;
    }

    const seekable = this.hasAttribute('seekable-lyrics');
    const fragment = document.createDocumentFragment();
    this._lineElements = [];

    const insertGap = gap => {
      if (!gap) return;
      const marker = document.createElement('div');
      marker.className = 'interlude';
      marker.setAttribute('part', 'interlude');
      marker.setAttribute('role', 'img');
      marker.setAttribute('aria-label', gap.after < 0 ? '前奏' : '间奏');
      gap.node = marker;
      gap.dots = Array.from({length: 3}, () => document.createElement('i'));
      marker.append(...gap.dots);
      fragment.append(marker);
    };
    insertGap(this._gaps.get(-1));
    this._lines.forEach((line, index) => {
      const gap = this._gaps.get(index);
      if (gap && !line.text.trim()) {
        this._lineElements.push(null);
        insertGap(gap);
        return;
      }
      const lineElement = document.createElement(seekable ? 'button' : 'div');
      lineElement.className = 'lyric-line';
      lineElement.dataset.lineIndex = String(index);
      lineElement.setAttribute('part', 'lyric-line');
      if (seekable) {
        lineElement.type = 'button';
        this._setSeekLabel(lineElement, line);
      }

      const primary = document.createElement('span');
      primary.className = 'primary';
      if (line.words.length > 0) {
        const row = { tokens: [], cursor: 0, lastTime: -Infinity };
        this._wordRows[index] = row;
        for (const word of line.words) {
          const wordElement = document.createElement('span');
          wordElement.className = 'word';
          wordElement.textContent = word.text;
          primary.append(wordElement);
          row.tokens.push({ word, node: wordElement, progress: -1 });
        }
        row.tokens.sort((a, b) => a.word.start - b.word.start);
      } else {
        primary.textContent = line.text || '♪';
      }
      lineElement.append(primary);

      if (line.translation) {
        const translation = document.createElement('span');
        translation.className = 'translation';
        translation.textContent = line.translation;
        lineElement.append(translation);
      }

      fragment.append(lineElement);
      this._lineElements.push(lineElement);
      insertGap(gap);
    });

    this._lyricsElement.replaceChildren(fragment);
    this._lyricsElement.scrollTop = 0;
    const current = this._lineElements[this._activeLineIndex];
    if (current) {
      current.classList.add('active');
      current.setAttribute('aria-current', 'true');
      current.setAttribute('part', 'lyric-line active-lyric-line');
      this._updateWordProgress(this._lyricTime(this.currentTime));
    }
    this._translationButton.hidden = !this._lines.some((line) => line.translation);
    this._syncTranslationState();
  }

  _syncTranslationState() {
    if (!this._translationButton) return;
    const visible = this.hasAttribute('show-translation');
    this._translationButton.setAttribute('aria-pressed', String(visible));
    this._translationButton.setAttribute('aria-label', visible ? '隐藏翻译' : '显示翻译');
    this._alignLyrics();
  }

  _setPlaying(playing) {
    this.toggleAttribute('playing', playing);
    this._playButton.setAttribute('aria-label', playing ? '暂停' : '播放');
    if (playing) this._startAnimation();
    else this._stopAnimation();
  }

  _startAnimation() {
    if (this._animationFrame) return;
    const tick = () => {
      this._updatePlaybackState(this.currentTime);
      if (!this.paused) this._animationFrame = requestAnimationFrame(tick);
      else this._animationFrame = 0;
    };
    this._animationFrame = requestAnimationFrame(tick);
  }

  _stopAnimation() {
    if (this._animationFrame) cancelAnimationFrame(this._animationFrame);
    this._animationFrame = 0;
  }

  _previewSeek(seconds) {
    this._previewTime = seconds;
    this._paintTimeline(seconds);
    const time = this._lyricTime(seconds);
    const index = findActiveLine(this._lines, time);
    const gap = this._gaps?.get(index);
    const label = index < 0 ? '前奏' : gap && time >= gap.start ? '间奏' : this._lines[index]?.text || '间奏';
    this._preview.textContent = formatTime(seconds) + (this._lines.length ? '  ·  ' + label : '');
    this._preview.hidden = false;
  }

  _cancelPreview() {
    if (this._previewTime == null) return;
    this._previewTime = null;
    this._preview.hidden = true;
    this._paintTimeline(this.currentTime);
  }

  _commitPreview() {
    if (this._previewTime != null) this.seek(this._previewTime);
  }

  _paintTimeline(time) {
    const whole = Math.floor(time);
    if (whole !== this._displaySecond) {
      this._displaySecond = whole;
      this._currentTimeElement.textContent = formatTime(whole);
      this._progress.setAttribute('aria-valuetext', formatTime(whole));
    }
    if (this._previewTime == null) this._progress.value = String(time);
    const fill = this.duration ? clamp(time / this.duration, 0, 1) : 0;
    this._progress.style.setProperty('--fill', (fill * 100).toFixed(2) + '%');
  }

  _updatePlaybackState(currentTime, forceScroll = false) {
    if (this._previewTime == null && (forceScroll || Math.abs(currentTime - (this._lastPaint ?? -1)) >= .04 || this.paused)) {
      this._paintTimeline(currentTime);
      this._lastPaint = currentTime;
    }
    const time = this._lyricTime(currentTime);
    const index = findActiveLine(this._lines, time);
    const gap = this._gaps.get(index);
    const nextGap = gap && time >= gap.start && time < gap.end ? gap : null;
    const nextIndex = nextGap ? -1 : index;
    const changed = nextIndex !== this._activeLineIndex || nextGap !== this._activeGap;
    if (changed) {
      const previous = this._lineElements[this._activeLineIndex];
      previous?.classList.remove('active');
      previous?.removeAttribute('aria-current');
      previous?.setAttribute('part', 'lyric-line');
      if (this._activeGap) {
        this._activeGap.node.classList.remove('active');
        this._activeGap.dots.forEach(dot => dot.removeAttribute('style'));
      }
      this._activeGap = nextGap;
      this._activeLineIndex = nextIndex;
      const active = this._lineElements[nextIndex];
      active?.classList.add('active');
      active?.setAttribute('aria-current', 'true');
      active?.setAttribute('part', 'lyric-line active-lyric-line');
      nextGap?.node.classList.add('active');
      this._emit('linechange', { currentTime, index: nextIndex, line: this.currentLine, interlude: this.inInterlude });
    }
    if (changed || forceScroll) this._alignLyrics(!forceScroll);
    if (nextGap) this._paintGap(nextGap, time);
    else this._updateWordProgress(time);
  }

  _paintGap(gap, time) {
    const remaining = gap.end - time;
    const still = REDUCED_MOTION?.matches || this.lyricsAnimation === 'none';
    gap.dots.forEach((dot, i) => {
      const wave = still ? 1 : .5 + .5 * Math.sin((time - gap.start) * 4.6 - i * .85);
      const fade = clamp((remaining - i * .48) / .42, 0, 1);
      dot.style.opacity = ((.42 + wave * .58) * fade).toFixed(2);
      dot.style.transform = still ? 'none' : 'scale(' + (.72 + wave * .38).toFixed(2) + ')';
    });
  }

  _updateWordProgress(time) {
    const row = this._wordRows[this._activeLineIndex];
    if (!row) return;
    const backwards = time < row.lastTime;
    if (backwards) row.cursor = 0;
    row.lastTime = time;
    // Skip completed tokens on normal playback. Repaint on a backwards seek.
    for (let i = row.cursor; i < row.tokens.length; i++) {
      const token = row.tokens[i];
      const { start, duration } = token.word;
      if (!backwards && time < start) break;
      const progress = time < start ? 0 : duration <= 0 ? 1 : clamp((time - start) / duration, 0, 1);
      if (progress === 1 && i === row.cursor) row.cursor++;
      if (token.progress === progress) continue;
      token.progress = progress;
      const style = token.node.style;
      style.setProperty('--word-progress', (progress * 100).toFixed(2) + '%');
      if (this._floatWords && duration >= .12) {
        const strength = Math.sin(progress * Math.PI);
        const sustain = clamp((duration - .7) / 1.1, 0, 1) * strength;
        style.setProperty('--lift', (-strength * .12).toFixed(3) + 'em');
        if (duration > .7) {
          style.setProperty('--stretch', (1 + sustain * .045).toFixed(3));
          style.setProperty('--glow', (sustain * .64).toFixed(2) + 'em');
          style.setProperty('--shine', (sustain * 62).toFixed(1) + '%');
        }
      }
    }
  }

  follow() {
    this._resumeFollow();
    this._alignLyrics(true);
  }

  _resumeFollow() {
    clearTimeout(this._resumeFollowTimer);
    this._followLyrics = true;
    this._followButton.hidden = true;
    this._lyricsElement.classList.remove('browsing');
  }

  _cancelLineAnimations() {
    for (const animation of this._lineAnimations) animation.cancel();
    this._lineAnimations.clear();
  }

  _updateDepth(viewport, line) {
    if (!this._depthRows) return;
    for (const row of this._depthRows) row.style.removeProperty('--depth');
    this._depthRows.clear();
    if (!line || REDUCED_MOTION?.matches || this.lyricsAnimation === 'none') return;
    const center = line.offsetTop + line.offsetHeight / 2;
    const radius = Math.max(1, viewport.clientHeight * .65);
    // Measure visible neighbours before writing styles to avoid repeated layout.
    const neighbours = [];
    for (const direction of ['previousElementSibling', 'nextElementSibling']) {
      let row = line[direction];
      while (row) {
        const distance = Math.abs(row.offsetTop + row.offsetHeight / 2 - center);
        if (distance > radius + row.offsetHeight) break;
        neighbours.push([row, clamp((distance / radius - .27) * 1.65, 0, 1)]);
        row = row[direction];
      }
    }
    for (const [row, depth] of neighbours) {
      row.style.setProperty('--depth', depth.toFixed(2));
      this._depthRows.add(row);
    }
  }

  _alignLyrics(animate = false) {
    this._cancelLineAnimations();
    if (!this._followLyrics || this.hasAttribute('no-auto-scroll')) return;
    const viewport = this._lyricsElement;
    const line = this._activeGap?.node ?? this._lineElements[this._activeLineIndex];
    const height = viewport.clientHeight;
    const top = line ? line.offsetTop - Math.max(0, (height - line.offsetHeight) / 2) : 0;
    const previous = viewport.scrollTop;
    viewport.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    const delta = viewport.scrollTop - previous;
    this._updateDepth(viewport, line);
    if (!animate || this.lyricsAnimation === 'none' || !line?.animate || REDUCED_MOTION?.matches || Math.abs(delta) < 1 || Math.abs(delta) > height) return;

    // The scrollport is already at its destination. Animate only lines crossing it.
    const start = Math.min(previous, viewport.scrollTop);
    const end = Math.max(previous, viewport.scrollTop) + height;
    const visible = [];
    let first = line;
    while (first.previousElementSibling && first.offsetTop > start) first = first.previousElementSibling;
    for (let node = first; node && node.offsetTop < end; node = node.nextElementSibling) visible.push(node);
    if (delta < 0) visible.reverse();

    // Finish before the next cue, including at higher playback rates.
    const nextTime = this._activeGap?.end ?? this._gaps?.get(this._activeLineIndex)?.start
      ?? this._lines[this._activeLineIndex + 1]?.time ?? Infinity;
    const remaining = (nextTime - this._lyricTime(this.currentTime)) * 1000 / this.playbackRate;
    const spring = this.lyricsAnimation === 'spring';
    const natural = spring ? clamp(480 + Math.abs(delta) * 1.15, 520, 760) : 570;
    const duration = Math.min(natural, remaining * .82);
    if (duration < 120) return;
    const stagger = Math.min(36, duration * .26 / Math.max(1, visible.length - 1));
    const frames = spring ? springFrames(delta) : [
      { transform: 'translateY(' + delta + 'px)' },
      { transform: 'translateY(0)' }
    ];
    visible.forEach((node, i) => {
      const animation = node.animate(frames, {
        duration: duration - stagger * (visible.length - 1), delay: i * stagger,
        easing: spring ? 'linear' : 'cubic-bezier(.22, .76, .25, 1)', fill: 'backwards'
      });
      this._lineAnimations.add(animation);
      animation.onfinish = () => this._lineAnimations.delete(animation);
    });
  }

  _updateDuration() {
    const duration = this.duration;
    this._durationElement.textContent = formatTime(duration);
    this._progress.max = String(duration);
    this._progress.disabled = !duration;
    if (this._previewTime == null) this._paintTimeline(this.currentTime);
  }

  _updateBuffered() {
    if (!this._audio.buffered.length || !this.duration) return;
    const end = this._audio.buffered.end(this._audio.buffered.length - 1);
    this.shadowRoot.querySelector('.range-wrap').style.setProperty('--buffered', `${clamp(end / this.duration * 100, 0, 100)}%`);
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
  }
}

if (globalThis.customElements && !globalThis.customElements.get(TAG_NAME)) {
  globalThis.customElements.define(TAG_NAME, LrcPlayerElement);
}
