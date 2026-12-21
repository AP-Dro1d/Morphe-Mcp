import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export function check() {
  const home = mkdtempSync(join(tmpdir(), 'morphe-mcp-check-'));
  const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
  try {
    const messages = [
      {id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25', capabilities: {},
        clientInfo: {name: 'morphe-check', version: '1'}}},
      {method: 'notifications/initialized'},
      {id: 2, method: 'tools/list'},
      {id: 3, method: 'tools/call', params: {name: 'rate_status', arguments: {}}},
      {id: 4, method: 'tools/call', params: {name: 'morphe_release_preview',
        arguments: {messages: ['fix: correct patch metadata'], stableVersion: '1.2.3'}}}
    ];
    const run = spawnSync(process.execPath, [server, '--read-only'], {
      input: messages.map(msg => JSON.stringify({jsonrpc: '2.0', ...msg})).join('\n') + '\n',
      env: {HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot},
      timeout: 15000, encoding: 'utf8', windowsHide: true
    });
    if (run.status !== 0) throw Error(run.error?.message || run.stderr || 'Server startup failed.');
    const replies = new Map(run.stdout.trim().split(/\r?\n/).map(line => {
      const {id, result} = JSON.parse(line);
      return [id, result];
    }));
    const tools = replies.get(2)?.tools;
    if (!replies.get(1)?.serverInfo || tools?.length !== 13 ||
        !tools.every(tool => tool.annotations.readOnlyHint) ||
        JSON.parse(replies.get(3).content[0].text).authenticated !== false ||
        JSON.parse(replies.get(4).content[0].text).estimatedStable !== '1.2.4') {
      throw Error('Unexpected response from the local read-only server.');
    }
    console.log('OK   Node.js ' + process.versions.node + ' • Morphe MCP ' + replies.get(1).serverInfo.version);
    console.log('OK   Stdio handshake, 13 read-only tools, rate_status and offline release preview');
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
  for (const command of ['git', 'gh']) {
    const run = spawnSync(command, ['--version'], {encoding: 'utf8', timeout: 5000, windowsHide: true});
    console.log(run.status === 0 ? 'OK   ' + run.stdout.split(/\r?\n/)[0]
      : 'INFO ' + command + ' is optional for browsing. Install it for Morphe uploads.');
  }
  console.log('No GitHub requests made. This checks local setup only.');
}
