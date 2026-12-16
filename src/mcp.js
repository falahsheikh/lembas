// A tiny Model Context Protocol server over stdio. MCP is JSON-RPC 2.0 with
// one JSON message per line, and a tools server only needs four methods,
// so we skip the SDK and keep lembas dependency-free.

import { createInterface } from 'node:readline';
import { mcpToolList, callTool } from './tools/index.js';
import { VERSION } from './version.js';

const INSTRUCTIONS =
  'Lembas tools return the same information as shell commands in far fewer tokens. ' +
  'Prefer run over a raw shell for tests/builds/installs, outline + read(symbol) over reading whole files, ' +
  'search over grep, tree over ls -R/find, diff over git diff, json over cat on JSON.';

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handle(msg) {
  const { id, method, params = {} } = msg;
  const isRequest = id !== undefined && id !== null;

  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'lembas', version: VERSION },
        instructions: INSTRUCTIONS,
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: mcpToolList() };
    case 'tools/call':
      try {
        const text = await callTool(params.name, params.arguments || {});
        return { content: [{ type: 'text', text: String(text) }] };
      } catch (e) {
        // Tool errors go back to the model as text so it can recover.
        return { content: [{ type: 'text', text: e.code === 'ENOENT' ? `No such file: ${e.path}` : e.message }], isError: true };
      }
    default:
      if (method?.startsWith('notifications/') || !isRequest) return undefined;
      throw Object.assign(new Error(`Method not found: ${method}`), { rpc: -32601 });
  }
}

export function serve() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending = new Set(); // calls still running when stdin closes
  rl.on('line', (line) => {
    const p = onLine(line).finally(() => pending.delete(p));
    pending.add(p);
  });
  rl.on('close', async () => {
    await Promise.allSettled([...pending]);
    process.exit(0);
  });
}

async function onLine(line) {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  const isRequest = msg.id !== undefined && msg.id !== null;
  try {
    const result = await handle(msg);
    if (isRequest) send({ jsonrpc: '2.0', id: msg.id, result: result ?? {} });
  } catch (e) {
    if (isRequest) send({ jsonrpc: '2.0', id: msg.id, error: { code: e.rpc || -32603, message: e.message } });
  }
}
