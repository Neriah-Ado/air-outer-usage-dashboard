#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(readFileSync(join(PLUGIN_DIR, 'step.plugin.json'), 'utf8')).version;
const DASHBOARD_PATH = join(PLUGIN_DIR, 'web', 'index.html');

const TOOLS = [{
  name: 'open_usage_dashboard',
  description: '在本机默认浏览器打开 Air Outer 额度查询面板。工具不接收 API Key，也不访问额度接口。',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
}];

function openDashboard() {
  if (process.env.AIR_USAGE_DASHBOARD_DRY_RUN === '1') {
    return { opened: false, dryRun: true, path: DASHBOARD_PATH };
  }

  const url = pathToFileURL(DASHBOARD_PATH).href;
  let command;
  let args;
  if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve({ opened: true, path: DASHBOARD_PATH });
    });
  });
}

const rl = createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

rl.on('line', async (line) => {
  if (!line.trim()) return;
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  if (!request || typeof request !== 'object' || Array.isArray(request) || (request.jsonrpc !== undefined && request.jsonrpc !== '2.0') || typeof request.method !== 'string') {
    send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    return;
  }

  const { id, method, params } = request;
  const reply = (message) => { if (Object.hasOwn(request, 'id')) send(message); };

  if (method === 'initialize') {
    reply({
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'air-outer-usage-dashboard', version: VERSION },
      },
    });
    return;
  }
  if (method?.startsWith('notifications/')) return;
  if (method === 'ping') {
    reply({ jsonrpc: '2.0', id, result: {} });
    return;
  }
  if (method === 'tools/list') {
    reply({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }
  if (method === 'tools/call') {
    if (params?.name !== 'open_usage_dashboard') {
      reply({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${params?.name}` } });
      return;
    }
    try {
      const result = await openDashboard();
      reply({
        jsonrpc: '2.0', id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        },
      });
    } catch (error) {
      reply({
        jsonrpc: '2.0', id,
        result: {
          content: [{ type: 'text', text: `无法打开本机浏览器：${error?.message ?? String(error)}` }],
          isError: true,
        },
      });
    }
    return;
  }
  reply({ jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message: `Method not found: ${method}` } });
});
