#!/usr/bin/env node
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.tar': 'application/x-tar',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function parseArgs(argv) {
  let port = Number(process.env.PORT) || 4173;
  let host = process.env.HOST || '0.0.0.0';
  let dir = fileURLToPath(new URL('../dist', import.meta.url));

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
      port = Number(argv[++i]) || port;
    } else if (arg.startsWith('--port=')) {
      port = Number(arg.slice(7)) || port;
    } else if ((arg === '--host' || arg === '-H') && argv[i + 1]) {
      host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      host = arg.slice(7);
    } else if ((arg === '--dir' || arg === '-d') && argv[i + 1]) {
      dir = resolve(argv[++i]);
    } else if (arg.startsWith('--dir=')) {
      dir = resolve(arg.slice(6));
    }
  }
  return { port, host, dir: resolve(dir) };
}

function getLanAddresses() {
  const ifaces = networkInterfaces();
  const addrs = [];
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        addrs.push(info.address);
      }
    }
  }
  return addrs;
}

export function createStaticServer(rootDir) {
  const indexHtml = resolve(rootDir, 'index.html');

  return createServer((req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let pathname = '/';
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      pathname = decodeURIComponent(parsed.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const relPath = pathname.replace(/^\/+/, '');
    let targetPath = resolve(rootDir, relPath || 'index.html');

    // Prevent path traversal outside rootDir
    if (targetPath !== rootDir && !targetPath.startsWith(rootDir + sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    // If directory, serve index.html inside it
    if (existsSync(targetPath) && statSync(targetPath).isDirectory()) {
      targetPath = resolve(targetPath, 'index.html');
    }

    // SPA room-path fallback (e.g. /abc-defg-hij -> dist/index.html)
    if (!existsSync(targetPath)) {
      const hasExtension = extname(pathname) !== '';
      if (!hasExtension && existsSync(indexHtml)) {
        targetPath = indexHtml;
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
    }

    const stat = statSync(targetPath);
    const ext = extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isHashedAsset = targetPath.includes(`${sep}assets${sep}`);
    const cacheControl = isHashedAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';

    const commonHeaders = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheControl,
      'Access-Control-Allow-Origin': '*',
    };

    const range = req.headers.range;
    if (range && range.startsWith('bytes=')) {
      const [startStr, endStr] = range.slice(6).split('-');
      const start = startStr ? Number.parseInt(startStr, 10) : 0;
      const end = endStr ? Number.parseInt(endStr, 10) : stat.size - 1;
      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        end >= stat.size ||
        start > end
      ) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': String(end - start + 1),
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(targetPath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      ...commonHeaders,
      'Content-Length': String(stat.size),
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(targetPath).pipe(res);
  });
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const { port, host, dir } = parseArgs(process.argv.slice(2));
  if (!existsSync(resolve(dir, 'index.html'))) {
    console.error(`Error: ${resolve(dir, 'index.html')} not found.`);
    console.error('Run "npm run build" first to generate dist/.');
    process.exit(1);
  }

  const server = createStaticServer(dir);
  server.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log('');
    console.log('  coding-pages local server is running!');
    console.log('');
    console.log(`  ➜  Local:   http://localhost:${actualPort}/`);
    console.log(`  ➜  Docs:    http://localhost:${actualPort}/docs.html`);
    if (host === '0.0.0.0' || host === '::') {
      for (const ip of getLanAddresses()) {
        console.log(`  ➜  Network: http://${ip}:${actualPort}/`);
      }
    }
    console.log('');
    console.log(`  Serving ${dir} (SPA room-path fallback enabled)`);
    console.log('');
  });
}
