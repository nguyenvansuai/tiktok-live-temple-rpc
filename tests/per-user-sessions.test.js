import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Boots the real server in a throwaway copy so session files never touch ./data.
const root = path.resolve(import.meta.dir, '..');
const port = 39000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
let workdir;
let proc;

async function rpc(session, method, params = {}) {
  const url = session ? `${base}/rpc?s=${session}` : `${base}/rpc`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  return { status: res.status, body: await res.json() };
}

function openWs(session) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?s=${session}`);
    const messages = [];
    ws.onmessage = (e) => messages.push(JSON.parse(e.data));
    ws.onopen = () => resolve({ ws, messages });
    ws.onerror = reject;
  });
}

beforeAll(async () => {
  workdir = mkdtempSync(path.join(tmpdir(), 'temple-sessions-'));
  for (const entry of ['server.js', 'lib', 'public', 'package.json', 'node_modules']) {
    cpSync(path.join(root, entry), path.join(workdir, entry), { recursive: true, verbatimSymlinks: true });
  }
  proc = Bun.spawn(['bun', 'server.js'], {
    cwd: workdir,
    env: { ...process.env, PORT: String(port), DISABLE_ZEROTTS_WORKER: '1' },
    stdout: 'ignore',
    stderr: 'ignore'
  });
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`${base}/admin`);
      if (res.ok) return;
    } catch (_) {}
    await Bun.sleep(100);
  }
  throw new Error('server did not start');
}, 20000);

afterAll(() => {
  proc?.kill();
  if (workdir) rmSync(workdir, { recursive: true, force: true });
});

describe('Per-user temple sessions', () => {
  it('rejects RPC calls without a valid session id', async () => {
    const { status, body } = await rpc(null, 'temple.getState');
    expect(status).toBe(400);
    expect(body.error.code).toBe(-32602);
  });

  it('starts every new session without a default TikTok channel', async () => {
    const { body } = await rpc('sessionAAAA1111', 'temple.getState');
    expect(body.result.tiktok.username).toBe('');
    expect(body.result.tiktok.connected).toBe(false);
  });

  it('keeps merit state separate between two sessions', async () => {
    const before = (await rpc('sessionBBBB2222', 'temple.getState')).body.result.totalIncense;
    await rpc('sessionAAAA1111', 'temple.burnIncense', { user: 'Người A', count: 3 });
    const a = (await rpc('sessionAAAA1111', 'temple.getState')).body.result;
    const b = (await rpc('sessionBBBB2222', 'temple.getState')).body.result;
    expect(a.leaderboard.some((d) => d.name === 'Người A')).toBe(true);
    expect(b.leaderboard.some((d) => d.name === 'Người A')).toBe(false);
    expect(b.totalIncense).toBe(before);
  });

  it('only pushes WebSocket events to screens of the same session', async () => {
    const a = await openWs('sessionCCCC3333');
    const b = await openWs('sessionDDDD4444');
    await Bun.sleep(150);
    a.messages.length = 0;
    b.messages.length = 0;

    await rpc('sessionCCCC3333', 'temple.ringBell', { user: 'Người C', count: 1 });
    await Bun.sleep(200);

    expect(a.messages.some((m) => m.method === 'temple.event')).toBe(true);
    expect(b.messages.some((m) => m.method === 'temple.event')).toBe(false);
    a.ws.close();
    b.ws.close();
  });

  it('closes WebSocket connections that have no session id', async () => {
    const code = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.onclose = (e) => resolve(e.code);
    });
    expect(code).toBe(1008);
  });
});
