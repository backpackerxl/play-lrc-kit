import assert from 'node:assert/strict';
import test from 'node:test';
import { LrcPlayerElement } from '../src/lrc-player.js';

// Model a 300px scrollport with 100px rows and half-height edge spacers.
function fixture() {
  const animations = [];
  const rows = Array.from({ length: 60 }, (_, index) => ({
    offsetHeight: 100,
    offsetTop: 150 + index * 100,
    get previousElementSibling() { return rows[index - 1]; },
    get nextElementSibling() { return rows[index + 1]; },
    animate(frames, options) {
      const animation = { index, frames, options, cancel() { this.cancelled = true; } };
      animations.push(animation);
      return animation;
    }
  }));
  const viewport = { clientHeight: 300, scrollTop: 150, scrollTo({ top }) { this.scrollTop = top; } };
  const player = Object.assign(new LrcPlayerElement(), {
    _audio: { currentTime: 2, playbackRate: 1 },
    _lineAnimations: new Set(), _activeLineIndex: 2, _followLyrics: true,
    _lyricsElement: viewport, _lineElements: rows,
    _lines: rows.map((_, time) => ({ time })), hasAttribute: () => false
  });
  return { player, animations, viewport };
}

test('a cue change centers its line and staggers only the rows crossing the viewport', () => {
  const { player, viewport, animations } = fixture();
  player._alignLyrics(true);
  assert.equal(viewport.scrollTop, 250);
  assert.deepEqual(animations.map(a => a.index), [0, 1, 2, 3]);
  assert.equal(animations[0].frames[0].transform, 'translateY(100px)');
  assert.equal(animations[0].options.delay, 0);
  assert.ok(animations[3].options.delay > animations[2].options.delay);
  animations.forEach(a => a.onfinish());
  assert.equal(player._lineAnimations.size, 0);
});

test('backward following reverses the order and double speed shortens the motion', () => {
  const { player, viewport, animations } = fixture();
  viewport.scrollTop = 350;
  player._audio.playbackRate = 2;
  player._alignLyrics(true);
  assert.deepEqual(animations.map(a => a.index), [4, 3, 2, 1]);
  assert.ok(animations.every(a => a.options.duration + a.options.delay < 500));
  assert.equal(animations[0].frames[0].transform, 'translateY(-100px)');
});

test('seeking cancels pending effects and large jumps skip the stagger', () => {
  const { player, viewport, animations } = fixture();
  player._alignLyrics(true);
  const count = animations.length;
  player._activeLineIndex = 3;
  player._alignLyrics();
  assert.ok(animations.every(a => a.cancelled));
  assert.equal(viewport.scrollTop, 350);
  player._activeLineIndex = 59;
  player._alignLyrics(true);
  assert.equal(viewport.scrollTop, 5950);
  assert.equal(animations.length, count);
});

test('manual browsing and disabled follow preserve position, dense cues align instantly', () => {
  const { player, animations, viewport } = fixture();
  player._followLyrics = false;
  player._alignLyrics(true);
  assert.equal(viewport.scrollTop, 150);
  player._followLyrics = true;
  player.hasAttribute = name => name === 'no-auto-scroll';
  player._alignLyrics(true);
  assert.equal(viewport.scrollTop, 150);
  player.hasAttribute = () => false;
  player._audio.currentTime = 2.96;
  player._alignLyrics(true);
  assert.equal(viewport.scrollTop, 250);
  assert.equal(animations.length, 0);
});

test('spring overshoots gently and settles on the exact new center', () => {
  const { player, animations } = fixture();
  player.getAttribute = () => 'spring';
  player._alignLyrics(true);
  assert.equal(animations.length, 4);
  for (const { frames } of animations) {
    const shifts = frames.map(f => Number(f.transform.match(/\((-?[0-9.]+)px/)[1]));
    assert.equal(shifts[0], 100);
    assert.ok(Math.min(...shifts) < 0 && Math.min(...shifts) > -5);
    assert.equal(shifts.at(-1), 0);
  }
});

test('animation off still follows and a positive lyric offset delays the cue', () => {
  const { player, animations, viewport } = fixture();
  player.getAttribute = () => 'none';
  player._lyricsOffset = 250;
  assert.equal(player._lyricTime(3.125), 2.875);
  player._alignLyrics(true);
  assert.equal(animations.length, 0);
  assert.equal(viewport.scrollTop, 250);
});

test('word lift and glow are derived from playback time and rewind resets progress', () => {
  const { player } = fixture();
  const props = new Map();
  let writes = 0;
  const token = { word: { start: 1, duration: 2 }, node: {style: {
    setProperty(key, value) { writes++; props.set(key, value); }
  }} };
  player._wordRows = {2: { cursor: 0, lastTime: -Infinity, tokens: [token] }};
  player._floatWords = true;
  player._updateWordProgress(2);
  assert.equal(props.get('--word-progress'), '50.00%');
  assert.ok(parseFloat(props.get('--lift')) < 0);
  assert.ok(parseFloat(props.get('--stretch')) > 1);
  assert.ok(parseFloat(props.get('--glow')) > 0);
  player._updateWordProgress(3);
  const before = writes;
  player._updateWordProgress(3.1);
  assert.equal(writes, before);
  player._updateWordProgress(.2);
  assert.equal(props.get('--word-progress'), '0.00%');
  assert.equal(props.get('--stretch'), '1.000');
});

test('the last three beats of an interlude fade in order and reset when seeking back', () => {
  const { player } = fixture();
  const gap = {start: 10, end: 20, dots: [{style:{}}, {style:{}}, {style:{}}]};
  player._paintGap(gap, 19.65);
  assert.ok(Number(gap.dots[0].style.opacity) > 0);
  assert.equal(Number(gap.dots[1].style.opacity), 0);
  assert.equal(Number(gap.dots[2].style.opacity), 0);
  player._paintGap(gap, 15);
  assert.ok(gap.dots.every(d => Number(d.style.opacity) > 0));
});
