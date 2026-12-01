// Skills Bench app: the HTTP server. It listens on 127.0.0.1 only, sends the security headers on every response (and
// no CORS header ever), refuses a foreign Host or Origin and a cross-site fetch, needs the token, a JSON content type
// and a body of at most 64 KB on every POST and DELETE, serves the static UI folder and hands /api/ to api.mjs.
import { createServer } from 'node:http';
import { lstatSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { APP_CSP, MAX_BODY, HttpError, checkParts, isJsonType, refusal, splitPath, tokenMatches } from './security.mjs';
import { under } from './files.mjs';
import { api } from './api.mjs';

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'], ['.ico', 'image/x-icon'],
]);
// A body over MAX_BODY is read to its end (so the 413 reaches the client) only up to this; past it the socket closes
// and the request ends with a 413 that no client sees.
const DRAIN_MAX = 8 * 1024 * 1024;

function send(res, status, { json, body, headers = {} } = {}) {
  if (res.headersSent) { res.end(); return; }
  if (json !== undefined) {
    body = JSON.stringify(json);
    headers = { 'Content-Type': 'application/json; charset=utf-8', ...headers };
  }
  // A Content-Security-Policy in headers (the share report's) replaces the APP_CSP set for every response.
  res.writeHead(status, headers);
  res.end(body ?? undefined);
}
const fail = (res, status, error, headers) => send(res, status, { json: { error }, headers });

/** The body as text, at most MAX_BODY bytes; a longer one is drained and refused with 413. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = Number(req.headers['content-length'] ?? 0) > MAX_BODY;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) over = true;
      else chunks.push(c);
      if (size > DRAIN_MAX) {
        // The socket closes, so no answer reaches the client; the request still ends here, never left pending.
        req.destroy();
        reject(new HttpError(413, `body: at most ${MAX_BODY} bytes`));
      }
    });
    req.on('end', () => (over ? reject(new HttpError(413, `body: at most ${MAX_BODY} bytes`)) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

/** A file of the UI folder: only the known extensions, no empty, . or .. part, no link, and inside the folder. */
function serveStatic(app, req, res, seg) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method: only GET here');
  const parts = seg.length === 1 && seg[0] === '' ? ['index.html'] : seg;
  checkParts('path', parts);
  const type = TYPES.get(extname(parts[parts.length - 1]).toLowerCase());
  if (!type) throw new HttpError(404, 'not found');
  let file;
  try {
    lstatSync(app.uiDir);
    file = under(app.uiDir, parts, 'path');
  } catch (e) {
    throw e instanceof HttpError ? e : new HttpError(404, 'not found');
  }
  if (!lstatSync(file).isFile()) throw new HttpError(404, 'not found');
  const body = readFileSync(file);
  res.writeHead(200, { 'Content-Type': type });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function handle(app, req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', APP_CSP);
  const why = refusal(req, app.port);
  if (why) { req.resume(); return fail(res, 403, why); }
  const seg = splitPath(req.url);
  if (seg[0] !== 'api') { req.resume(); return serveStatic(app, req, res, seg); }
  res.setHeader('Cache-Control', 'no-store');
  const query = new URLSearchParams(String(req.url).includes('?') ? String(req.url).slice(String(req.url).indexOf('?') + 1) : '');
  let body = null;
  if (req.method === 'POST' || req.method === 'DELETE') {
    if (!tokenMatches(req.headers['x-bench-token'], app.token)) { req.resume(); return fail(res, 403, 'token: X-Bench-Token is missing or wrong'); }
    if (!isJsonType(req.headers['content-type'])) { req.resume(); return fail(res, 415, 'content-type: must be application/json'); }
    const text = await readBody(req);
    try { body = text.trim() === '' ? {} : JSON.parse(text); } catch { throw new HttpError(400, 'body: is not JSON'); }
  } else if (req.method !== 'GET' && req.method !== 'HEAD') {
    req.resume();
    return fail(res, 405, `method: ${req.method} is not allowed`);
  } else req.resume();
  const out = await api(app, req.method === 'HEAD' ? 'GET' : req.method, seg.slice(1), query, body, res);
  if (out) send(res, out.status, out);
}

/** The server of one app, listening on 127.0.0.1:<port>; resolves the server once it listens. */
export function listen(app, port) {
  const server = createServer({ requireHostHeader: false }, (req, res) => {
    handle(app, req, res).catch((e) => {
      if (e instanceof HttpError) return fail(res, e.status, e.message, e.status === 413 ? { Connection: 'close' } : {});
      app.log(`internal error: ${e.stack || e.message}`);
      return fail(res, 500, 'internal error');
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(server); });
  });
}
