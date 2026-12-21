import assert from 'node:assert/strict';
import test from 'node:test';
import { extractPalette } from '../src/lrc-player.js';

const channels = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair, 16));
function luminance(hex) {
  const [r, g, b] = channels(hex).map(c => {
    const x = c / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}
const contrast = (light, dark) => (luminance(light) + .05) / (luminance(dark) + .05);

test('palette ignores transparent pixels and incomplete pixel data', () => {
  assert.equal(extractPalette([]), null);
  assert.equal(extractPalette([0, 0, 255, 0, 1, 2, 3]), null);
  const red = [231, 40, 10, 255];
  const cover = new Uint8ClampedArray([...red, 0, 0, 255, 0, 0, 255, 0, 120]);
  assert.deepEqual(extractPalette(cover), extractPalette(red));
});

test('a change from a warm to a cool cover affects the accent, even with neutral margins', () => {
  const frame = Array.from({length: 12}, () => [232, 232, 232, 255]).flat();
  const red = channels(extractPalette([...frame, 255, 30, 20, 255]).accent);
  const blue = channels(extractPalette([...frame, 0, 110, 255, 255]).accent);
  assert.ok(red[0] > red[1] && red[0] > red[2]);
  assert.ok(blue[2] > blue[0] && blue[2] > blue[1]);
});

test('text against the base background and transport icons against the accent meet 4.5:1', () => {
  for (const r of [0, 50, 180, 255]) {
    for (const g of [0, 50, 180, 255]) {
      for (const b of [0, 50, 180, 255]) {
        const p = extractPalette([r, g, b, 255]);
        for (const value of Object.values(p)) assert.match(value, /^#[0-9a-f]{6}$/);
        assert.ok(contrast(p.accent, p.contrast) >= 4.5);
        for (const key of ['accent', 'line', 'muted', 'text']) assert.ok(contrast(p[key], p.background) >= 4.5);
      }
    }
  }
});
