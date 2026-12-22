import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { cleanHeaders, createProxy, rewritePolicy } from '../server/proxy.mjs';

test('rewritePolicy adds the nonce and self connect without widening other directives', () => {
  assert.equal(
    rewritePolicy("default-src 'none'; img-src 'self'", 'N'),
    "default-src 'none'; img-src 'self'; script-src-elem 'nonce-N'; style-src-elem 'nonce-N'; connect-src 'self'"
  );
  assert.equal(
    rewritePolicy("script-src 'self' https://cdn; style-src 'unsafe-inline'; connect-src https://api", 'N'),
    "script-src 'self' https://cdn; style-src 'unsafe-inline'; connect-src https://api 'self'; script-src-elem 'self' https://cdn 'nonce-N'; style-src-elem 'unsafe-inline' 'nonce-N'"
  );
  assert.equal(rewritePolicy("script-src-elem 'none'", 'N'), "script-src-elem 'nonce-N'");
  assert.equal(rewritePolicy('frame-ancestors *', 'N'), 'frame-ancestors *', 'policies without a fetch fallback are left alone');
  assert.equal(rewritePolicy("default-src 'self', img-src *", 'N').split(', ').length, 2, 'multiple policies are rewritten separately');
});

test('cleanHeaders drops hop-by-hop headers and those named in Connection', () => {
  assert.deepEqual(cleanHeaders({
    connection: 'keep-alive, x-custom', 'keep-alive': '5', 'x-custom': '1', 'transfer-encoding': 'chunked', accept: '*/*'
  }), { accept: '*/*' });
});

async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return new URL('http://127.0.0.1:' + server.address().port);
}

async function through(t, target) {
  const proxy = createProxy(target, 'BOOT');
  return (await serve(t, (req, res) => proxy.handle(req, res))).origin;
}

test('HTML responses get the overlay scripts before </head>, with CSP, cache and cookie fixes', async t => {
  const seen = [];
  const target = await serve(t, (req, res) => {
    seen.push(req.headers);
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8', etag: 'x',
      'content-security-policy': "script-src 'self'",
      'set-cookie': ['sid=1; Domain=example.test; Path=/']
    });
    res.end('<html><head><title>t</title></HEAD><body>hello</body></html>');
  });
  const response = await fetch(await through(t, target) + '/', { headers: { 'accept-encoding': 'gzip' } });
  const html = await response.text();
  assert.equal(seen[0]['accept-encoding'], 'identity', 'the proxy asks for an uncompressed body it can inject into');
  assert.equal(seen[0].host, target.host);
  const nonce = /nonce="([^"]+)"/.exec(html)[1];
  assert.ok(html.indexOf('/__niro/overlay.js') < html.indexOf('</HEAD>'));
  assert.equal((html.match(/<script defer nonce=/g) || []).length, 3);
  assert.match(html, /data-niro="BOOT"/);
  assert.equal(response.headers.get('etag'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('set-cookie'), 'sid=1; Path=/');
  assert.ok(response.headers.get('content-security-policy').includes("script-src-elem 'self' 'nonce-" + nonce + "'"));
});

test('non-HTML, compressed and non-200 responses pass through, and redirects stay on the proxy', async t => {
  const target = await serve(t, (req, res) => {
    if (req.url === '/app.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end('</head>');
    if (req.url === '/moved') return res.writeHead(302, { location: target.origin + '/next?q=1' }).end();
    if (req.url === '/away') return res.writeHead(302, { location: 'https://elsewhere.test/' }).end();
    res.writeHead(404, { 'content-type': 'text/html' }).end('<head></head>');
  });
  const origin = await through(t, target);
  assert.equal(await (await fetch(origin + '/app.js')).text(), '</head>');
  assert.equal(await (await fetch(origin + '/missing')).text(), '<head></head>');
  assert.equal((await fetch(origin + '/moved', { redirect: 'manual' })).headers.get('location'), '/next?q=1');
  assert.equal((await fetch(origin + '/away', { redirect: 'manual' })).headers.get('location'), 'https://elsewhere.test/');
});

test('pages without </head> still get the overlay, and a dead dev server gives 502', async t => {
  const target = await serve(t, (req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<p>fragment</p>'));
  const html = await (await fetch(await through(t, target) + '/')).text();
  assert.match(html, /^<p>fragment<\/p><script/);

  const response = await fetch(await through(t, new URL('http://127.0.0.1:9')) + '/');
  assert.equal(response.status, 502);
  assert.match(await response.text(), /could not reach the dev server/);
});
