import assert from 'node:assert/strict';
import test from 'node:test';
import { findActiveLine, parseLyrics, LrcPlayerElement } from '../src/lrc-player.js';

test('empty or invalid YRC falls back to timed LRC with matching translations', () => {
  for (const lyric of ['', '  ', 'not timed', '[123,12]', '[123,12]\n[456,10]', '[123,12](123,12,0) ']) {
    const parsed = parseLyrics({ data: {
      yrc: { lyric }, lrc: { lyric: '[00:01]fallback' },
      ytlrc: { lyric: '[00:01]wrong' }, tlyric: { lyric: '[00:01]翻译' }
    } });
    assert.equal(parsed.format, 'lrc');
    assert.equal(parsed.lines[0].text, 'fallback');
    assert.equal(parsed.translationLines[0].text, '翻译');
  }
  assert.equal(parseLyrics({ lrc: { lyric: '[00:01]plain' }, yrc: { lyric: '[123,2]word' } }, {format:'lrc'}).lines[0].text, 'plain');
});

test('positive and negative offsets preserve durations and clip at zero', () => {
  for (const ms of [100, -500]) {
    const lines = parseLyrics('[offset:' + ms + ']\n[00:01]A\n[00:03]B').lines;
    assert.equal(lines[0].duration, 2);
    assert.equal(findActiveLine(lines, 3 + ms / 1000 - .001), 0);
    assert.equal(findActiveLine(lines, 3 + ms / 1000), 1);
  }
  const line = parseLyrics('[offset:-1500]\n[1000,2500](0,1000,0)A(1000,1500,0)B').lines[0];
  assert.equal(line.duration, 2);
  assert.deepEqual(line.words.map(w => [w.start, w.duration]), [[0, .5], [.5, 1.5]]);
});

// Keep fetch and the public methods real. Replace DOM output and transport only.
function setup() {
  const requests = [], events = [], attrs = new Map();
  const player = Object.assign(new LrcPlayerElement(), {
    _loadVersion: 0, _lines: [], _activeLineIndex: -1, _audio: {currentTime: 0},
    getAttribute: name => attrs.get(name) ?? null,
    setAttribute: (name, value) => attrs.set(name, value), removeAttribute: name => attrs.delete(name),
    _translationButton: {}, _resumeFollow() {}, _renderLyrics() {}, _showEmpty() {}, _updatePlaybackState() {},
    _emit(type, detail) { events.push({ type, detail }); },
    _fetchText(url, signal) {
      return new Promise((resolve, reject) => requests.push({url, signal, resolve, reject}));
    }
  });
  return { player, requests, events };
}

test('inline lyrics supersede both queued and already in-flight URLs, including late failures', async () => {
  for (const state of ['queued', 'success', 'failure']) {
    const { player, requests, events } = setup();
    const stale = player.load({lyricsSrc:'A'});
    if (state !== 'queued') await Promise.resolve();
    const current = player.setLyrics('[00:01]B');
    assert.equal(current, player.lyricsReady);
    await current;
    if (state === 'queued') assert.equal(requests.length, 0);
    else {
      assert.equal(requests[0].signal.aborted, true);
      if (state === 'failure') requests[0].reject(new Error('late'));
      else requests[0].resolve('[00:01]A');
    }
    assert.deepEqual(await stale, []);
    assert.equal(player._lines[0].text, 'B');
    assert.equal(player.lyricsSrc, '');
    assert.deepEqual(events.map(e => e.type), ['lrc-ready']);
  }
});

test('only the latest URL wins and a track without lyrics clears the old timeline', async () => {
  const { player, requests } = setup();
  const old = player.load({lyricsSrc:'old', translationSrc:'old-zh'});
  await Promise.resolve();
  const next = player.load({lyricsSrc:'new'});
  await Promise.resolve();
  assert.deepEqual(requests.map(r => r.url), ['old','old-zh','new']);
  requests[2].resolve('[00:01]new');
  assert.equal((await next)[0].text, 'new');
  requests.slice(0, 2).forEach(r => r.resolve('[00:01]obsolete'));
  assert.deepEqual(await old, []);
  assert.equal(player._lines[0].text, 'new');
  assert.deepEqual(await player.load({src:'other.mp3'}), []);
  assert.equal(player.currentLine, null);
});

test('a broken translation cannot hide playable main lyrics', async () => {
  const { player, requests, events } = setup();
  const loaded = player.load({ lyricsSrc:'main', translationSrc:'unavailable' });
  await Promise.resolve();
  requests[1].reject(new Error('404'));
  requests[0].resolve('[00:01]ok');
  assert.equal((await loaded)[0].text, 'ok');
  assert.equal(events[0].detail.url, 'unavailable');
  assert.equal(events[1].type, 'lrc-ready');
});

test('dragging previews without seeking and commits only once', () => {
  const { player } = setup();
  player._lines = parseLyrics('[00:01]first\n[00:02]second').lines;
  player._preview = {};
  player._paintTimeline = () => {};
  const seeks = [];
  player.seek = time => { seeks.push(time); player._cancelPreview(); };
  player._previewSeek(1.05);
  player._previewSeek(2.2);
  assert.match(player._preview.textContent, /second/);
  assert.equal(seeks.length, 0);
  player._commitPreview();
  player._commitPreview();
  assert.deepEqual(seeks, [2.2]);
  player._previewSeek(1);
  player._cancelPreview();
  player._commitPreview();
  assert.equal(seeks.length, 1);
});

test('malformed translations alone report errors and preserve embedded lyrics', async () => {
  for (const body of ['{}', '{bad json', '[00:01]  ']) {
    const { player, requests, events } = setup();
    const loaded = player.load({ lyricsSrc: 'main', translationSrc: 'bad-zh' });
    await Promise.resolve();
    requests[0].resolve(JSON.stringify({ lyric: '[00:01]original', translation: '[00:01]内嵌翻译' }));
    requests[1].resolve(body);
    const lines = await loaded;
    assert.equal(lines[0].text, 'original');
    assert.equal(lines[0].translation, '内嵌翻译');
    assert.deepEqual(events.map(e => e.type), ['lrc-error', 'lrc-ready']);
    assert.equal(events[0].detail.url, 'bad-zh');
  }
  const { player } = setup();
  assert.equal((await player.setLyrics('[00:01]only', {}))[0].text, 'only');
});

test('a listener replacing bad data wins before stale lyrics can be announced', async () => {
  const { player, events } = setup();
  const emit = player._emit;
  player._emit = (type, detail) => {
    emit(type, detail);
    if (type === 'lrc-error') player.setLyrics('[00:00]new');
  };
  assert.deepEqual(await player.setLyrics('[00:00]old', '{}'), []);
  assert.equal((await player.lyricsReady)[0].text, 'new');
  assert.deepEqual(events.map(e => e.type), ['lrc-error', 'lrc-ready']);
});
