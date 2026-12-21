import test from 'node:test';
import assert from 'node:assert/strict';

import {
  findActiveLine,
  formatTime,
  mergeTranslations,
  parseLyrics
} from '../src/lrc-player.js';

test('formatTime formats normal, long, and invalid durations', () => {
  assert.equal(formatTime(65.9), '01:05');
  assert.equal(formatTime(3661), '01:01:01');
  assert.equal(formatTime(Number.NaN), '00:00');
});

test('parseLyrics handles metadata, offsets, and repeated LRC timestamps', () => {
  const parsed = parseLyrics(`
[ar:Example Artist]
[offset:100]
[00:01.00][00:03.00]Hello
[00:05.500]World
  `);

  assert.equal(parsed.format, 'lrc');
  assert.equal(parsed.metadata.ar, 'Example Artist');
  assert.deepEqual(parsed.lines.map((line) => line.time), [1.1, 3.1, 5.6]);
  assert.deepEqual(parsed.lines.map((line) => line.text), ['Hello', 'Hello', 'World']);
});

test('parseLyrics handles YRC words without restricting language or punctuation', () => {
  const parsed = parseLyrics('[1000,2000](1000,500,0)你(1500,500,0)好 (2000,1000,0)🌍！');

  assert.equal(parsed.format, 'yrc');
  assert.equal(parsed.lines[0].text, '你好 🌍！');
  assert.deepEqual(parsed.lines[0].words, [
    { start: 1, duration: 0.5, text: '你' },
    { start: 1.5, duration: 0.5, text: '好 ' },
    { start: 2, duration: 1, text: '🌍！' }
  ]);
});

test('parseLyrics unwraps NetEase-style JSON and keeps embedded translations', () => {
  const parsed = parseLyrics({
    yrc: { lyric: '[1000,1000](1000,1000,0)Hello' },
    ytlrc: { lyric: '[00:01.20]你好' }
  });

  assert.equal(parsed.lines[0].text, 'Hello');
  assert.equal(parsed.translationLines[0].text, '你好');
});

test('mergeTranslations accepts small timestamp drift without mutating input', () => {
  const lines = parseLyrics('[00:01.00]Hello\n[00:02.00]World').lines;
  const translations = parseLyrics('[00:01.25]你好\n[00:02.20]世界').lines;
  const merged = mergeTranslations(lines, translations);

  assert.equal(merged[0].translation, '你好');
  assert.equal(merged[1].translation, '世界');
  assert.equal(lines[0].translation, undefined);
});

test('findActiveLine uses boundary-safe binary search', () => {
  const lines = parseLyrics('[00:01.00]A\n[00:02.00]B\n[00:03.00]C').lines;
  assert.equal(findActiveLine(lines, 0.5), -1);
  assert.equal(findActiveLine(lines, 1), 0);
  assert.equal(findActiveLine(lines, 2.5), 1);
  assert.equal(findActiveLine(lines, 99), 2);
});
