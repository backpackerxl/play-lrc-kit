import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createContext, Script } from 'node:vm';
import * as standard from '@play-lrc/lrc-player-element';
import * as esm from '@play-lrc/lrc-player-element/lrc-player.esm.min.js';

function checkPlayerAPI(Player) {
  const reference = standard.LrcPlayerElement;
  assert.deepEqual(Array.from(Player.observedAttributes), reference.observedAttributes);
  for (const name of Object.getOwnPropertyNames(reference.prototype)) {
    if (name.startsWith('_')) continue;
    const expected = Object.getOwnPropertyDescriptor(reference.prototype, name);
    const actual = Object.getOwnPropertyDescriptor(Player.prototype, name);
    assert.ok(actual, name);
    for (const field of ['get', 'set', 'value']) {
      assert.equal(typeof actual[field], typeof expected[field], name + '.' + field);
    }
  }
}

test('classic bundle runs twice as a plain script and registers once without any window globals', async () => {
  const registrations = new Map();
  const scope = createContext({
    HTMLElement: class {},
    customElements: {
      get: key => registrations.get(key),
      define(key, Player) {
        assert.equal(registrations.has(key), false);
        registrations.set(key, Player);
      }
    }
  });
  const before = Object.keys(scope);
  const js = await readFile(new URL('../dist/lrc-player.min.js', import.meta.url), 'utf8');
  const script = new Script(js, { filename: 'lrc-player.min.js' });
  script.runInContext(scope);
  script.runInContext(scope);
  assert.deepEqual(Object.keys(scope), before);
  assert.deepEqual([...registrations.keys()], ['lrc-player']);
  checkPlayerAPI(registrations.get('lrc-player'));
});

test('minified ESM retains named exports, element API and full demo lyric timing', async () => {
  assert.deepEqual(Object.keys(esm), Object.keys(standard));
  checkPlayerAPI(esm.LrcPlayerElement);
  const raw = await readFile(new URL('../demo/lyrics.json', import.meta.url), 'utf8');
  assert.deepEqual(esm.parseLyrics(raw), standard.parseLyrics(raw));
});
