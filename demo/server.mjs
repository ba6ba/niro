import http from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['text/html', 'index.html']],
  ['/demo.css', ['text/css', 'demo.css']],
  ['/demo.js', ['text/javascript', 'demo.js']]
]);

export async function startDemo() {
  const server = http.createServer(async (req, res) => {
    const file = files.get(new URL(req.url, 'http://localhost').pathname);
    if (!file) {
      res.writeHead(req.url === '/favicon.ico' ? 204 : 404);
      return res.end();
    }
    try {
      const body = await readFile(new URL(file[1], import.meta.url));
      res.writeHead(200, { 'content-type': file[0] + '; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(500);
      res.end('Could not load the demo.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })
  };
}
