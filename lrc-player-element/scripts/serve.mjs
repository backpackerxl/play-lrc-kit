import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number.parseInt(process.env.PORT ?? '4173', 10);
const mimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.lrc', 'text/plain; charset=utf-8'],
  ['.yrc', 'text/plain; charset=utf-8'],
  ['.mp3', 'audio/mpeg'],
  ['.svg', 'image/svg+xml; charset=utf-8']
]);

export function createDemoServer() {
  return createServer(serveDemoFile);
}

export async function serveDemoFile(request, response) {
  try {
    const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    const pathname = decodeURIComponent(requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname);
    const filePath = resolve(projectRoot, `.${pathname}`);

    if (filePath !== projectRoot && !filePath.startsWith(`${projectRoot}${sep}`)) {
      response.writeHead(403).end('Forbidden');
      return;
    }

    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }

    const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    if (range) {
      const requestedStart = range[1] === '' ? 0 : Number.parseInt(range[1], 10);
      const requestedEnd = range[2] === '' ? fileStat.size - 1 : Number.parseInt(range[2], 10);
      const start = Math.max(0, requestedStart);
      const end = Math.min(fileStat.size - 1, requestedEnd);

      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileStat.size) {
        response.writeHead(416, { 'Content-Range': `bytes */${fileStat.size}` }).end();
        return;
      }

      response.writeHead(206, {
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${fileStat.size}`,
        'Content-Type': mimeTypes.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream'
      });
      if (request.method === 'HEAD') response.end();
      else createReadStream(filePath, { end, start }).pipe(response);
      return;
    }

    response.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Length': fileStat.size,
      'Content-Type': mimeTypes.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream'
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(filePath).pipe(response);
  } catch (error) {
    const status = error?.code === 'ENOENT' ? 404 : 500;
    response.writeHead(status).end(status === 404 ? 'Not found' : 'Internal server error');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createDemoServer();
  server.listen(port, '127.0.0.1', () => {
    console.log('LRC Player Element demo: http://127.0.0.1:' + server.address().port);
  });
}
