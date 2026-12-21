import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { serveDemoFile } from './serve.mjs';

// Run the project's test document in an isolated headless profile. No remote debugging port.
const chromium = [process.env.CHROME_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser'
].find(file => file && existsSync(file));
if (!chromium) throw new Error('Set CHROME_BIN to a Chromium-based browser executable.');

// Serve the CodePen assets on a separate local origin. Apply only the public
// CORS rules in the repository's Netlify file, never disable browser security.
const headers = new URL('../../_headers', import.meta.url);
const paths = existsSync(headers)
  ? [...(await readFile(headers, 'utf8')).matchAll(/^(\/\S+)\r?\n[ \t]+Access-Control-Allow-Origin: \*\s*$/gm)].map(m => m[1])
  : [];
const assets = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (!paths.some(rule => rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule)) {
    response.writeHead(404).end();
    return;
  }
  response.setHeader('Access-Control-Allow-Origin', '*');
  request.url = path.replace(/^\/lrc-player-element\/demo\//, '/demo/');
  return serveDemoFile(request, response);
});

// --dump-dom waits for document load. Hold one nonblocking resource until the
// test finishes so real media decoding and seeks can use wall time.
let complete, done;
const server = createServer(async (request, response) => {
  if (request.url === '/test/wait.js') {
    await done;
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end('');
  } else if (request.url === '/test/done' && request.method === 'POST') {
    complete?.();
    response.writeHead(204).end();
  } else {
    await serveDemoFile(request, response);
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'lrc-player-check-'));

async function run(args) {
  const child = spawn(chromium, [
    '--headless=new', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-sync', '--mute-audio', '--force-device-scale-factor=1', ...args
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 35000 });
  let output = '', errors = '';
  child.stdout.setEncoding('utf8').on('data', data => { output += data; });
  child.stderr.setEncoding('utf8').on('data', data => { errors += data; });
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error('Chromium exited with ' + code + ' ' + errors.slice(-800));
  return output;
}

try {
  if (process.argv[2] === '--preview') {
    const width = Number(process.argv[3]), height = Number(process.argv[4]);
    if (![width, height].every(n => Number.isInteger(n) && n >= 280 && n <= 3000)) throw new Error('Invalid size');
    const path = resolve('docs', 'preview-' + width + '.png');
    await run(['--window-size=' + width + ',' + height, '--virtual-time-budget=3800', '--hide-scrollbars', '--screenshot=' + path,
      base + '/test/preview.html?width=' + width + '&height=' + height]);
    console.log(path);
  } else {
    let assetQuery = '';
    if (existsSync(headers)) {
      assets.listen(0, '127.0.0.1');
      await once(assets, 'listening');
      assetQuery = '&assets=http://127.0.0.1:' + assets.address().port;
    }
    for (const reduced of [false, true]) {
      // Only this disposable test profile can start audio with no user gesture.
      const flags = ['--autoplay-policy=no-user-gesture-required'];
      if (reduced) flags.push('--force-prefers-reduced-motion');
      done = new Promise(resolve => { complete = resolve; });
      const timeout = setTimeout(complete, 20000);
      const url = base + '/test/browser.html?check' + assetQuery + (reduced ? '&reduce' : '');
      const html = await run([...flags, '--dump-dom', '--window-size=1280,860', url])
        .finally(() => { clearTimeout(timeout); complete(); });
      const report = html.match(/<pre id="results"[^>]*>([\s\S]*?)<\/pre>/)?.[1];
      const passed = html.includes('data-result="pass"');
      console.log((reduced ? 'Reduced motion' : 'Default') + ' - ' + (report?.match(/^PASS /gm)?.length ?? 0) + ' checks passed');
      if (!passed) {
        console.log(report || 'No test results');
        process.exitCode = 1;
        break;
      }
    }
  }
} finally {
  if (assets.listening) {
    assets.close();
    assets.closeAllConnections();
  }
  server.close();
  server.closeAllConnections();
  // Only this run's unique profile under the system temporary directory.
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
