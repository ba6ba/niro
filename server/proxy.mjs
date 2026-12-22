import http from 'node:http';
import https from 'node:https';
import { randomBytes } from 'node:crypto';

const prefix = '/__niro/';
const hopByHop = ['connection', 'proxy-connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authenticate', 'proxy-authorization'];

export function cleanHeaders(headers) {
  const clean = { ...headers };
  for (const name of [...hopByHop, ...(headers.connection || '').toLowerCase().split(',').map(value => value.trim())]) {
    delete clean[name];
  }
  return clean;
}

export function rewritePolicy(policy, nonce) {
  return policy.split(',').map(variant => {
    const directives = variant.split(';').map(value => value.trim()).filter(Boolean);
    const get = name => directives.find(value => value.split(/\s/)[0] === name);
    const add = (name, fallback, permissions) => {
      const original = get(name);
      const source = original || fallback.map(get).find(Boolean);
      if (!source) return;
      const words = source.split(/\s+/).slice(1).filter(token => token !== "'none'");
      const next = [name, ...words, ...permissions].join(' ');
      if (original) directives[directives.indexOf(original)] = next;
      else directives.push(next);
    };
    add('script-src-elem', ['script-src', 'default-src'], ["'nonce-" + nonce + "'"]);
    add('style-src-elem', ['style-src', 'default-src'], ["'nonce-" + nonce + "'"]);
    add('connect-src', ['default-src'], ["'self'"]);
    return directives.join('; ');
  }).join(', ');
}

export function createProxy(target, bootstrap) {
  const transport = target.protocol === 'https:' ? https : http;
  const options = (req, upgrade = false) => {
    const headers = upgrade ? { ...req.headers } : cleanHeaders(req.headers);
    headers.host = target.host;
    const localOrigin = 'http://' + req.headers.host;
    if (headers.origin === localOrigin) headers.origin = target.origin;
    if (headers.referer?.startsWith(localOrigin + '/')) {
      headers.referer = target.origin + headers.referer.slice(localOrigin.length);
    }
    return { hostname: target.hostname.replace(/^\[|\]$/g, ''), port: target.port, path: req.url, method: req.method, headers };
  };

  return {
    handle(req, res) {
      const opts = options(req);
      opts.headers['accept-encoding'] = 'identity';
      const upstream = transport.request(opts, response => {
        response.on('error', () => res.destroy());
        const headers = cleanHeaders(response.headers);
        if (headers.location) {
          try {
            const location = new URL(headers.location, target);
            if (location.origin === target.origin) headers.location = location.pathname + location.search + location.hash;
          } catch { /* Let the browser handle malformed locations. */ }
        }
        if (headers['set-cookie']) {
          headers['set-cookie'] = headers['set-cookie'].map(cookie => cookie.replace(/;\s*Domain=[^;]*/gi, ''));
        }
        const inject = req.method === 'GET' && response.statusCode === 200
          && /^text\/html\b/i.test(headers['content-type'] || '')
          && (!headers['content-encoding'] || headers['content-encoding'] === 'identity');
        if (!inject) {
          res.writeHead(response.statusCode, headers);
          response.pipe(res);
          return;
        }
        const nonce = randomBytes(18).toString('base64');
        for (const key of ['content-security-policy', 'content-security-policy-report-only']) {
          if (headers[key]) headers[key] = rewritePolicy(headers[key], nonce);
        }
        for (const key of ['content-length', 'etag', 'last-modified']) delete headers[key];
        headers['cache-control'] = 'no-store';
        const scripts = ['dom.js', 'geometry.js', 'overlay.js'].map(file => {
          const data = file === 'overlay.js' ? ' data-niro="' + bootstrap + '"' : '';
          return '<script defer nonce="' + nonce + '" src="' + prefix + file + '"' + data + '></script>';
        }).join('');
        res.writeHead(response.statusCode, headers);
        let pending = Buffer.alloc(0);
        let injected = false;
        response.on('data', chunk => {
          if (injected) return res.write(chunk);
          pending = Buffer.concat([pending, chunk]);
          const marker = /<\/head\s*>/i.exec(pending.toString('latin1'));
          if (marker || pending.length > 256_000) {
            const offset = marker?.index ?? 0;
            res.write(pending.subarray(0, offset));
            res.write(scripts);
            res.write(pending.subarray(offset));
            pending = Buffer.alloc(0);
            injected = true;
          }
        });
        response.on('end', () => {
          if (!injected) {
            res.write(pending);
            res.write(scripts);
          }
          res.end();
        });
      });
      req.on('error', () => upstream.destroy());
      res.on('close', () => upstream.destroy());
      upstream.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Niro could not reach the dev server at ' + target.origin);
      });
      req.pipe(upstream);
    },
    upgrade(req, socket, head) {
      socket.on('error', () => socket.destroy());
      const upstream = transport.request(options(req, true));
      socket.on('close', () => upstream.destroy());
      upstream.on('upgrade', (response, remote, extra) => {
        const lines = ['HTTP/1.1 101 Switching Protocols'];
        for (let i = 0; i < response.rawHeaders.length; i += 2) {
          lines.push(response.rawHeaders[i] + ': ' + response.rawHeaders[i + 1]);
        }
        socket.write(lines.join('\r\n') + '\r\n\r\n');
        if (extra.length) socket.write(extra);
        if (head.length) remote.write(head);
        remote.on('error', () => socket.destroy());
        socket.on('close', () => remote.destroy());
        remote.on('close', () => socket.destroy());
        remote.pipe(socket).pipe(remote);
      });
      upstream.on('response', response => { response.resume(); socket.end(); });
      upstream.on('error', () => socket.destroy());
      upstream.end();
    }
  };
}
