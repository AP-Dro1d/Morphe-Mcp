import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import manifest from '../package.json' with {type: 'json'};
import {configure} from '../src/account.mjs';

const setup = fileURLToPath(new URL('../setup.mjs', import.meta.url));
const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
const fixtureToken = 'github_pat_' + 'dummy_'.repeat(5);
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'Morphe tests '));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  const project = join(home, 'My patches');
  mkdirSync(join(project, 'patches', 'src'), {recursive: true});
  writeFileSync(join(project, 'settings.gradle.kts'), '');
  const env = {HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, PACED_GITHUB_TOKEN: fixtureToken};
  function run(args, input = '', extra = {}) {
    const r = spawnSync(process.execPath, args, {
      input, cwd: home, env: {...env, ...extra}, encoding: 'utf8', timeout: 15000
    });
    assert.doesNotMatch(r.stdout + r.stderr, new RegExp(fixtureToken));
    return r;
  }
  function config(client, ...args) {
    const result = run([setup, '--client', client, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return client === 'codex' ? result.stdout : JSON.parse(result.stdout);
  }
  function tools(entry, extra) {
    assert.equal(entry.command, process.execPath);
    assert.ok(isAbsolute(entry.args[0]));
    const input = ['initialize', 'tools/list'].map((method, id) =>
      JSON.stringify({jsonrpc: '2.0', id, method, params: {protocolVersion: '2025-11-25'}})).join('\n') + '\n';
    const result = run(entry.args, input, extra);
    assert.equal(result.status, 0, result.stderr);
    const [hello, listing] = result.stdout.trim().split('\n').map(line => JSON.parse(line).result);
    assert.equal(hello.serverInfo.version, manifest.version);
    return listing.tools;
  }
  return {home, project, run, config, tools};
}

test('public setup works outside the checkout, ignoring inherited project and token settings', t => {
  const {config, tools, project} = fixture(t);
  const entry = config('vscode', '--read-only').servers.morphe;
  assert.equal(entry.type, 'stdio');
  const list = tools(entry, {PACED_PROJECT: project, PACED_TARGET: 'demo/patches'});
  assert.equal(list.length, 13);
  assert.ok(list.every(x => x.annotations.readOnlyHint));
  assert.equal(config('claude').mcpServers.morphe.args[1], '--read-only');
  assert.match(config('codex'), /^\[mcp_servers\.morphe\]/);
});

test('explicit public mode keeps rate limits and repository filters and rejects extra flags', () => {
  const env = {PACED_GITHUB_TOKEN: fixtureToken, PACED_RPM: '2', PACED_REPOS: 'demo/patches'};
  assert.deepEqual(configure(['--read-only'], env).env, {PACED_RPM: '2', PACED_REPOS: 'demo/patches'});
  assert.throws(() => configure(['--read-only', '--full'], env), /by itself/);
});

test('GitHub CLI project setup normalises URLs and resolves folders with spaces', t => {
  const {config, project, tools} = fixture(t);
  const entry = config('cursor', project, 'https://github.com/demo/patches.git/').mcpServers.morphe;
  assert.deepEqual(entry.args.slice(1), ['--project', realpathSync(project), '--repo', 'demo/patches']);
  assert.equal(tools(entry, {PACED_GITHUB_TOKEN: ''}).length, 21);
});

test('owner setups use secret references and advertise the documented tool counts', t => {
  const {config, project, tools} = fixture(t);
  const owner = ['--owner-token', 'DEMO'];
  for (const [args, count] of [[[], 14], [['--full'], 122]]) {
    const options = [...args, ...owner];
    const {servers, inputs} = config('vscode', ...options);
    assert.equal(inputs[0].password, true);
    assert.equal(servers.morphe.env.PACED_GITHUB_TOKEN, '${input:morphe-pat}');
    assert.equal(tools(servers.morphe).length, count);
    const linked = config('claude', ...options, project, 'demo/patches').mcpServers.morphe;
    assert.equal(tools(linked).length, count + 8);
  }
  assert.match(config('codex', ...owner), /env_vars = \["PACED_GITHUB_TOKEN"\]/);
});

test('full setup passes an absolute App key path without reading its contents', t => {
  const {config, home} = fixture(t);
  const key = join(home, 'test.pem');
  writeFileSync(key, 'dummy contents');
  const result = config('vscode', '--full', '--owner-token', 'demo', '--app-id', '42', '--key', key);
  assert.deepEqual(result.servers.morphe.args.slice(1), ['--full', '--app', '42', realpathSync(key), '--owner-token', 'demo']);
});

test('setup rejects unintended destinations, incomplete flags and mixed access modes', t => {
  const {run, project} = fixture(t);
  for (const args of [['--read-only', '--full'], ['--app-id', '1'], ['--owner-token', 'demo', project, 'other/repo'],
    [project, 'MorpheApp/morphe-patches-template'], ['--client', 'missing'], ['--read-only', project, 'demo/repo']]) {
    assert.equal(run([setup, ...args]).status, 1);
  }
});

test('help and version exit without opening an MCP session', t => {
  const {run} = fixture(t);
  assert.match(run([server, '--help']).stdout, /--read-only/);
  assert.equal(run([server, '--version']).stdout.trim(), manifest.version);
  assert.match(run([setup, '--help']).stdout, /--check/);
});
