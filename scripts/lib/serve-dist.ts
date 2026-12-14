/**
 * Serve a web export with a single-page fallback (used by `npm run try` and the web e2e).
 *
 * With `api`, requests under `/sb/` are passed to the local Supabase API, so a
 * phone or a tunnel needs only this one address: the app is built with
 * EXPO_PUBLIC_SUPABASE_URL=/sb and finds the database on whatever host served it.
 */
import { createServer, request, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
export const API_PREFIX = '/sb';

export function serveDist(dir: string, port: number, host = '127.0.0.1', api?: string): Promise<Server> {
  const root = resolve(dir);
  const target = api ? new URL(api) : null;
  const server = createServer(async (req, res) => {
    const raw = req.url ?? '/';
    if (target && (raw === API_PREFIX || raw.startsWith(`${API_PREFIX}/`))) {
      const headers = { ...req.headers, host: target.host };
      const up = request({ hostname: target.hostname, port: target.port, method: req.method, path: raw.slice(API_PREFIX.length) || '/', headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(up);
      return;
    }
    try {
      const path = decodeURIComponent(raw.split('?')[0]!);
      let file = join(root, path);
      if (!file.startsWith(root) || !existsSync(file) || path.endsWith('/')) file = join(root, 'index.html');
      res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
      res.end(await readFile(file));
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(port, host, () => ok(server)); });
}
