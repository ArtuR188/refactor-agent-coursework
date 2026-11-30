import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

import { loadLocalEnv } from '../src/env';
import {
  handleFilesGet,
  handleHealth,
  handleMemoryGet,
  handleMemoryPost,
  handleReady,
  handleRefactorPost,
  handleSamples,
} from '../src/web/handlers';

loadLocalEnv();
const port = Number(process.env.PORT || '3000');
const htmlPath = resolve(process.cwd(), 'public/index.html');

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(readFileSync(htmlPath, 'utf8'));
      return;
    }

    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
    const webReq = new Request(url.toString(), {
      method: req.method || 'GET',
      headers: req.headers as Record<string, string>,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });

    let webRes: Response;
    if (url.pathname === '/api/health') webRes = await handleHealth();
    else if (url.pathname === '/api/ready') webRes = await handleReady();
    else if (url.pathname === '/api/samples') webRes = await handleSamples();
    else if (url.pathname === '/api/files') webRes = await handleFilesGet();
    else if (url.pathname === '/api/memory' && req.method === 'POST') webRes = await handleMemoryPost(webReq);
    else if (url.pathname === '/api/memory') webRes = await handleMemoryGet();
    else if (url.pathname === '/api/refactor' && req.method === 'POST') webRes = await handleRefactorPost(webReq);
    else webRes = new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } });

    res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
    res.end(Buffer.from(await webRes.arrayBuffer()));
  } catch (err) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'internal_error' }));
  }
});

server.listen(port, () => {
  console.log(`RefactorAgent Studio listening on http://localhost:${port}`);
});
