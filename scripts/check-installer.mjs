// Optional online smoke test. Use the exact public archive advertised in the Node.js guide.
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const readme = readFileSync(new URL('../docs/local.md', import.meta.url), 'utf8');
const archive = readme.match(/https:\/\/github\.com\/AP-Dro1d\/Morphe-Mcp\/archive\/[0-9a-f]{40}\.tar\.gz/);
assert.ok(archive, 'Missing pinned archive URL');
const home = mkdtempSync(join(tmpdir(), 'morphe-installer-'));
try {
  const messages = [
    {id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: {name: 'morphe-installer-test', version: '1'}}},
    {method: 'notifications/initialized'},
    {id: 2, method: 'tools/list'},
    {id: 3, method: 'tools/call', params: {name: 'rate_status', arguments: {}}}
  ];
  const result = spawnSync('npx', ['--yes', '--ignore-scripts', archive[0], '--read-only'], {
    input: messages.map(m => JSON.stringify({jsonrpc: '2.0', ...m})).join('\n') + '\n',
    cwd: home, encoding: 'utf8', timeout: 90000,
    env: {PATH: process.env.PATH, HOME: home, npm_config_update_notifier: 'false'}
  });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  const replies = new Map(result.stdout.trim().split('\n').map(line => {
    const {id, result} = JSON.parse(line);
    return [id, result];
  }));
  assert.equal(replies.get(1).serverInfo.name, 'morphe-mcp');
  assert.equal(replies.get(2).tools.length, 13);
  assert.ok(replies.get(2).tools.every(tool => tool.annotations.readOnlyHint));
  assert.equal(JSON.parse(replies.get(3).content[0].text).authenticated, false);
  console.log('The pinned npx installer started Morphe MCP with 13 read-only tools.');
} finally {
  rmSync(home, {recursive: true, force: true});
}
