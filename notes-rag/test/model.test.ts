// Unit tests for src/model.ts (node:test, zero dependencies).
// Uses a local mock HTTP server — nothing leaves the machine.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { chat, defaultModelUrl } from '../src/model.ts';

const OLD_RAG_MODEL_URL = process.env.RAG_MODEL_URL;
const OLD_RAG_MODEL_ID = process.env.RAG_MODEL_ID;
const OLD_SANDBOX_NAME = process.env.SANDBOX_NAME;

function setEnv(env: Record<string, string | undefined>): void {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function restoreEnv(): void {
  setEnv({ RAG_MODEL_URL: OLD_RAG_MODEL_URL, RAG_MODEL_ID: OLD_RAG_MODEL_ID, SANDBOX_NAME: OLD_SANDBOX_NAME });
}

interface MockServer {
  server: Server;
  url: string;
  close: () => void;
}

function startMockServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<MockServer> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    const sockets = new Set<import('node:net').Socket>();
    server.on('connection', (s) => sockets.add(s));
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      resolve({
        server,
        url: `http://127.0.0.1:${port}/v1`,
        close: () => {
          for (const s of sockets) s.destroy();
          server.close();
        },
      });
    });
  });
}

test('defaultModelUrl: 127.0.0.1 outside the sandbox', () => {
  setEnv({ RAG_MODEL_URL: undefined, SANDBOX_NAME: undefined });
  try {
    assert.equal(defaultModelUrl(), 'http://127.0.0.1:8080/v1');
  } finally {
    restoreEnv();
  }
});

test('defaultModelUrl: host.docker.internal inside the sandbox', () => {
  setEnv({ RAG_MODEL_URL: undefined, SANDBOX_NAME: 'my-opencode' });
  try {
    assert.equal(defaultModelUrl(), 'http://host.docker.internal:8080/v1');
  } finally {
    restoreEnv();
  }
});

test('defaultModelUrl: RAG_MODEL_URL always wins', () => {
  setEnv({ RAG_MODEL_URL: 'http://localhost:9999/v1', SANDBOX_NAME: 'my-opencode' });
  try {
    assert.equal(defaultModelUrl(), 'http://localhost:9999/v1');
  } finally {
    restoreEnv();
  }
});

test('chat: rejects non-local hosts before any request', async () => {
  setEnv({ RAG_MODEL_URL: 'https://evil.example.com/v1', SANDBOX_NAME: undefined });
  try {
    await assert.rejects(
      chat([{ role: 'user', content: 'u' }]),
      /refusing to call non-local model host: evil\.example\.com/,
    );
  } finally {
    restoreEnv();
  }
});

test('chat: posts to /v1/chat/completions and parses the answer', async () => {
  const mock = await startMockServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = JSON.parse(body);
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.method, 'POST');
      assert.equal(req.headers.authorization, 'Bearer local');
      assert.equal(json.temperature, 0.3);
      assert.equal(json.max_tokens, 2048);
      assert.deepEqual(json.messages, [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u' },
      ]);
      assert.ok(typeof json.model === 'string' && json.model.length > 0);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok answer' } }] }));
    });
  });
  setEnv({ RAG_MODEL_URL: mock.url, SANDBOX_NAME: undefined });
  try {
    const answer = await chat([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }]);
    assert.equal(answer, 'ok answer');
  } finally {
    mock.close();
    restoreEnv();
  }
});

test('chat: surfaces non-2xx responses and empty content', async () => {
  const errServer = await startMockServer((_req, res) => {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('boom');
  });
  setEnv({ RAG_MODEL_URL: errServer.url, SANDBOX_NAME: undefined });
  try {
    await assert.rejects(chat([{ role: 'user', content: 'u' }]), /model request failed \(500\)/);
  } finally {
    errServer.close();
    restoreEnv();
  }

  const emptyServer = await startMockServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '' } }] }));
  });
  setEnv({ RAG_MODEL_URL: emptyServer.url, SANDBOX_NAME: undefined });
  try {
    await assert.rejects(chat([{ role: 'user', content: 'u' }]), /model returned empty content/);
  } finally {
    emptyServer.close();
    restoreEnv();
  }
});
