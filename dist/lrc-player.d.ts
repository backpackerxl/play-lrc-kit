export interface LyricWord {
  start: number;
  duration: number;
  text: string;
}

export interface LyricLine {
  time: number;
  duration: number;
  text: string;
  translation?: string;
  words: LyricWord[];
}

export interface ParsedLyrics {
  format: 'lrc' | 'yrc';
  lines: LyricLine[];
  metadata: Record<string, string>;
  translationLines: LyricLine[];
}

export interface PlayerLoadOptions {
  src?: string;
  lyrics?: string | object;
  lyricsSrc?: string;
  translation?: string | object;
  translationSrc?: string;
  title?: string;
  artist?: string;
  poster?: string;
  lyricsOffset?: number;
}

export interface LineChangeDetail {
  interlude: boolean;
  index: number;
  line: LyricLine | null;
  currentTime: number;
}

export interface PlayerErrorDetail {
  phase: 'lyrics' | 'media' | 'playback' | 'fullscreen';
  error: unknown;
  url?: string;
}

export interface PlayerPalette {
  readonly accent: string;
  readonly secondary: string;
  readonly background: string;
  readonly text: string;
  readonly line: string;
  readonly muted: string;
  readonly contrast: string;
}

export interface LrcPlayerEventMap extends HTMLElementEventMap {
  'lrc-ready': CustomEvent<Pick<ParsedLyrics, 'format' | 'lines' | 'metadata'>>;
  'linechange': CustomEvent<LineChangeDetail>;
  'lrc-seek': CustomEvent<{ currentTime: number }>;
  'lrc-error': CustomEvent<PlayerErrorDetail>;
  'themechange': CustomEvent<{ palette: PlayerPalette | null }>;
}

export function extractPalette(pixels: ArrayLike<number>): PlayerPalette | null;
export function parseLyrics(source: string | object, options?: { format?: 'auto' | 'lrc' | 'yrc' }): ParsedLyrics;
export function mergeTranslations(lines: LyricLine[], translations: LyricLine[], tolerance?: number): LyricLine[];
export function findActiveLine(lines: LyricLine[], currentTime: number): number;
export function formatTime(seconds: number): string;

export class LrcPlayerElement extends HTMLElement {
  src: string;
  lyricsSrc: string;
  translationSrc: string;
  poster: string;
  artist: string;
  compact: boolean;
  seekableLyrics: boolean;
  noAutoScroll: boolean;
  layout: 'classic' | 'immersive';
  theme: 'default' | 'auto';
  background: 'static' | 'fluid';
  readonly palette: PlayerPalette | null;
  fullscreen: boolean;
  readonly fullscreenActive: boolean;
  toggleFullscreen(): Promise<void>;
  volume: number;
  playbackRate: number;
  lyricsAnimation: 'smooth' | 'spring' | 'none';
  wordAnimation: 'highlight' | 'float';
  interlude: boolean;
  readonly inInterlude: boolean;
  lyricsOffset: number;
  setLyricsOffset(ms: number): void;
  follow(): void;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly currentLine: LyricLine | null;
  readonly audio: HTMLAudioElement;
  readonly lyricsReady: Promise<LyricLine[]>;
  muted: boolean;
  loop: boolean;
  autoplay: boolean;
  showTranslation: boolean;
  addEventListener<K extends keyof LrcPlayerEventMap>(type: K, listener: (this: LrcPlayerElement, event: LrcPlayerEventMap[K]) => void, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void;
  removeEventListener<K extends keyof LrcPlayerEventMap>(type: K, listener: (this: LrcPlayerElement, event: LrcPlayerEventMap[K]) => void, options?: boolean | EventListenerOptions): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions): void;
  play(): Promise<void>;
  pause(): void;
  toggle(): Promise<void>;
  seek(seconds: number): void;
  setLyrics(source: string | object, translation?: string | object): Promise<LyricLine[]>;
  load(options?: PlayerLoadOptions): Promise<LyricLine[]>;
}

declare global {
  interface HTMLElementTagNameMap {
    'lrc-player': LrcPlayerElement;
  }
}
