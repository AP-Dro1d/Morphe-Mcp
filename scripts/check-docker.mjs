// Run after docker build. Use a synthetic token, no network and a named test volume.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import config from '../examples/vscode.mcp.json' with {type: 'json'};

const {command, args} = config.servers.morphe;
const token = 'github_pat_' + 'fixture_'.repeat(4);
const volume = 'morphe-test-' + randomUUID();
const cmd = args.map(arg => arg.replace('morphe-mcp-data:', volume + ':'));
cmd.splice(1, 0, '--network=none', '--pull=never');
const messages = [
  {id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: {name: 'docker-test', version: '1'}}},
  {method: 'notifications/initialized'},
  {id: 2, method: 'tools/list'},
  {id: 3, method: 'tools/call', params: {name: 'rate_status', arguments: {}}}
];
try {
  for (const [flags, count] of [[[], 122], [['--read-only'], 13]]) {
    const result = spawnSync(command, [...cmd, ...flags], {
      input: messages.map(m => JSON.stringify({jsonrpc: '2.0', ...m})).join('\n') + '\n',
      encoding: 'utf8', timeout: 30000,
      env: {...process.env, GITHUB_PERSONAL_ACCESS_TOKEN: token}
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!(result.stdout + result.stderr).includes(token));
    const replies = new Map(result.stdout.trim().split('\n').map(line => {
      const {id, result} = JSON.parse(line);
      return [id, result];
    }));
    assert.equal(replies.get(1).serverInfo.name, 'morphe-mcp');
    assert.equal(replies.get(2).tools.length, count);
    assert.equal(JSON.parse(replies.get(3).content[0].text).usedLastHour, 0);
    console.log('Docker stdio OK with ' + count + ' tools.');
  }
} finally {
  spawnSync('docker', ['volume', 'rm', volume]);
}
