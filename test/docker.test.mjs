import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {configure} from '../src/account.mjs';
import {childEnv} from '../src/network.mjs';
import {createSession} from '../src/session.mjs';
import standalone from '../examples/vscode.mcp.json' with {type:'json'};
import wrapped from '../examples/mcp-wrapper.json' with {type:'json'};

const token = 'github_pat_' + 'offline_'.repeat(4);
const environment = {GITHUB_PERSONAL_ACCESS_TOKEN: token};
const flags = ['--github-token'];
function fixture(t, overrides = {}, profile = {login: 'Demo'}) {
  const dir = mkdtempSync(join(tmpdir(), 'morphe-account-'));
  const calls = [];
  let now = Date.now();
  const session = createSession({
    ...configure(flags, {...environment, ...overrides}),
    folder: dir, clock: () => now,
    fetcher: async (url, options) => {
      now += 11000;
      assert.equal(url.origin, 'https://api.github.com');
      assert.equal(options.headers.Authorization, 'Bearer ' + token);
      calls.push([options.method, url.pathname]);
      return Response.json(url.pathname === '/user' ? profile : {id: 1, full_name: 'demo/project'});
    }
  });
  t.after(() => {
    session.close();
    rmSync(dir, {recursive: true, force: true, maxRetries: 3});
  });
  return {session, calls};
}

test('Docker profiles use the same masked input, image and saved pacing volume', () => {
  assert.deepEqual(wrapped.mcp, standalone);
  const {inputs, servers: {morphe}} = standalone;
  assert.equal(inputs[0].password, true);
  assert.equal(morphe.env.GITHUB_PERSONAL_ACCESS_TOKEN, '${input:' + inputs[0].id + '}');
  assert.equal(morphe.command, 'docker');
  assert.deepEqual(morphe.args, ['run', '-i', '--rm', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN',
    '-v', 'morphe-mcp-data:/home/node/.github-paced-mcp', 'ghcr.io/ap-dro1d/morphe-mcp:latest']);
});

test('automatic account discovery is opt-in and keeps the token out of child environments', t => {
  const initial = process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
  process.env.GITHUB_PERSONAL_ACCESS_TOKEN = token;
  t.after(() => {
    if (initial === undefined) delete process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
    else process.env.GITHUB_PERSONAL_ACCESS_TOKEN = initial;
  });
  assert.equal(childEnv().GITHUB_PERSONAL_ACCESS_TOKEN, undefined);
  assert.equal(childEnv(true, token).GITHUB_PERSONAL_ACCESS_TOKEN, undefined);
  assert.equal(configure([], environment).full, false);
  assert.equal(configure(['--read-only'], environment).env.PACED_GITHUB_TOKEN, undefined);
  assert.throws(() => configure(flags, {}), /fine-grained/);
  assert.throws(() => configure(flags, {...environment, PACED_REPOS: 'demo/project'}), /Remove/);
  assert.throws(() => configure([...flags, '--owner-token', 'other'], environment), /alone/);
});

test('Docker starts immediately and resolves the verified owner on the first online tool', async t => {
  const {session, calls} = fixture(t);
  assert.equal(session.specs.length, 122);
  assert.equal((await session.call('rate_status')).authentication, 'pending');
  assert.equal((await session.call('morphe_release_preview', {messages:['fix: change name']})).bump, 'patch');
  assert.equal(calls.length, 0);
  assert.deepEqual(await session.call('get_user_login'), {login: 'Demo'});
  assert.equal((await session.call('rate_status')).owner, 'demo');
  assert.equal((await session.call('get_repo', {repository_full_name: 'demo/project'})).id, 1);
  assert.deepEqual(calls, [['GET','/user'], ['GET','/repos/demo/project']]);
});

test('token-only writes require the GitHub owner and a separate confirmation', async t => {
  const {session, calls} = fixture(t);
  let asked = 0;
  const ask = async () => { asked++; return false; };
  const issue = repository_full_name => session.call('create_issue',
    {repository_full_name, title: 'Test'}, undefined, ask);
  await assert.rejects(issue('other/project'), /outside/);
  assert.equal(asked, 0);
  await assert.rejects(issue('demo/project'), /cancelled/);
  assert.equal(asked, 1);
  assert.deepEqual(calls, [['GET','/user']]);
});

test('a mounted project cannot select an identity that differs from the token', async t => {
  const {session, calls} = fixture(t, {PACED_PROJECT: tmpdir(), PACED_TARGET: 'other/project'});
  assert.equal(session.specs.length, 130);
  await assert.rejects(session.call('morphe_scan'), /authenticated GitHub account/);
  assert.deepEqual(calls, [['GET','/user']]);
});

test('a failed account lookup cannot enable writes', async t => {
  const {session} = fixture(t, {}, {});
  await assert.rejects(session.call('get_user_login'), /username/);
  assert.equal((await session.call('rate_status')).authentication, 'pending');
});

test('Docker entry point supports MCP discovery over stdio with no network', t => {
  const home = mkdtempSync(join(tmpdir(), 'morphe-stdio-'));
  t.after(() => rmSync(home, {recursive: true, force: true, maxRetries: 3}));
  const input = ['initialize', 'tools/list'].map((method, id) => JSON.stringify({
    jsonrpc:'2.0', id, method, params:{protocolVersion:'2025-11-25'}
  })).join('\n') + '\n';
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url)), ...flags], {
    env:{...environment, HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot},
    input, encoding: 'utf8', timeout: 10000
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal((run.stdout + run.stderr).includes(token), false);
  assert.equal(JSON.parse(run.stdout.trim().split('\n')[1]).result.tools.length, 122);
});
