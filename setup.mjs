import {createInterface} from 'node:readline/promises';
import {fileURLToPath} from 'node:url';
import {realpathSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';

const help = `Morphe MCP setup

  node setup.mjs                                Interactive setup
  node setup.mjs --check                        Test the local server offline
  node setup.mjs --read-only                    Public browsing, no token
  node setup.mjs [FOLDER OWNER/REPO]            Morphe project via GitHub CLI
  node setup.mjs --windows-token                Use encrypted Windows storage
  node setup.mjs --owner-token LOGIN            Use the client's secret store
  node setup.mjs --full                         All GitHub tools with confirmation

Add --client vscode, cursor, claude or codex to print just one configuration.
For unattended full setup use --full --owner-token LOGIN [--app-id ID --key PATH].
Append FOLDER OWNER/REPO to connect a Morphe project.
Never pass a token, private key contents or secret value as an argument.`;

function configs(args) {
  const entry = {command: process.execPath, args: [fileURLToPath(new URL('./server.mjs', import.meta.url)), ...args]};
  const external = args.includes('--owner-token');
  const vscode = {servers: {morphe: {type: 'stdio', ...entry}}};
  if (external) {
    vscode.inputs = [{id: 'morphe-pat', type: 'promptString', description: 'Morphe GitHub token', password: true}];
    vscode.servers.morphe.env = {PACED_GITHUB_TOKEN: '${input:morphe-pat}'};
  }
  const desktop = JSON.stringify({mcpServers: {morphe: entry}}, null, 2);
  const codex = [
    '[mcp_servers.morphe]',
    'command = ' + JSON.stringify(entry.command),
    'args = ' + JSON.stringify(entry.args),
    ...(external ? ['env_vars = ["PACED_GITHUB_TOKEN"]'] : []),
    'tool_timeout_sec = 300'
  ].join('\n');
  return {vscode: JSON.stringify(vscode, null, 2), cursor: desktop, claude: desktop, codex};
}

function pathInput(value) {
  return value.trim().replace(/^"(.*)"$/, '$1');
}
function resolveFile(value) {
  const key = pathInput(value);
  if (!/\.pem$/i.test(key) || !statSync(key, {throwIfNoEntry: false})?.isFile()) {
    throw Error('Select an existing GitHub App .pem file outside the project.');
  }
  return realpathSync(key);
}

async function setup() {
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Install Node.js 24 or newer from https://nodejs.org/');
  const flag = {type: 'boolean'}, option = {type: 'string'};
  const {values: v, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      help: {...flag, short: 'h'}, check: flag, 'read-only': flag, full: flag,
      'windows-token': flag, 'owner-token': option, 'app-id': option, key: option, client: option
    }
  });
  if (v.help) return console.log(help);
  if (v.check) return (await import('./src/check.mjs')).check();

  const {login, saveWindowsCredential} = await import('./src/account.mjs');
  const {destination} = await import('./src/snapshot.mjs');
  const [projectArg, repoArg] = positionals;
  const full = v.full, external = v['owner-token'] !== undefined;
  const windows = v['windows-token'] || (full && !external && process.platform === 'win32');
  const personal = full || windows || external;
  if (v.client !== undefined && !['vscode', 'cursor', 'claude', 'codex'].includes(v.client)) {
    throw Error('Choose --client vscode, cursor, claude or codex.');
  }
  if (positionals.length > 2 || (repoArg && !projectArg)) throw Error('Supply a project folder followed by OWNER/REPO.');
  if (v['read-only'] && (personal || projectArg)) throw Error('Use --read-only without account or project options.');
  if (external && windows) throw Error('Choose one token source.');
  if (windows && process.platform !== 'win32') throw Error('Use --owner-token LOGIN outside Windows.');
  if ((v['app-id'] !== undefined || v.key !== undefined) && !(full && v['app-id'] && v.key)) {
    throw Error('Use --full --app-id ID --key PATH together.');
  }
  const interactive = process.stdin.isTTY && !v.client && !v['read-only'];
  if (windows && !interactive) throw Error('Run Windows token setup in a terminal without --client.');
  const cli = interactive ? createInterface({input: process.stdin, output: process.stdout}) : undefined;
  const ask = async question => cli ? (await cli.question(question + '\n> ')).trim() : '';
  const args = [];
  let owner = external ? login(v['owner-token']) : undefined;
  if (!v.client) {
    console.log('Morphe MCP • local setup\n');
    if (full) console.log('Full mode allows confirmed writes across your personal repositories, even without a project.');
    if (personal) console.log('Use a fine-grained token with only the permissions you need. See docs/authentication.md.');
    if (windows) console.log('Wait for the hidden Windows prompt before entering a token.');
  }
  try {
    if (full) {
      args.push('--full');
      const id = v['app-id'] || await ask('Optional GitHub App ID for checks and installations. Press Enter to skip.');
      if (id) {
        if (!/^[1-9]\d{0,15}$/.test(id)) throw Error('Use the numeric GitHub App ID.');
        const pem = v.key || await ask('Path to the private PEM file outside the project. Enter only its path.');
        args.push('--app', id, resolveFile(pem));
      }
    }
    const folder = v['read-only'] ? '' : pathInput(projectArg || await ask(
      'Morphe patch project folder. Leave blank to skip project tools.'));
    let repo;
    if (folder) {
      const isFile = p => statSync(join(folder, p), {throwIfNoEntry: false})?.isFile();
      if (!statSync(join(folder, 'patches', 'src'), {throwIfNoEntry: false})?.isDirectory() ||
          !['settings.gradle.kts', 'settings.gradle'].some(isFile)) {
        throw Error('Select the folder containing settings.gradle.kts or settings.gradle and patches/src.');
      }
      repo = (repoArg || await ask('Your destination OWNER/REPO or GitHub URL')).trim()
        .replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/, '');
      destination(repo);
      if (personal) {
        const target = login(repo.split('/')[0]);
        if (owner && target !== owner) throw Error('The repository must belong to the selected account.');
        owner = target;
      }
    }
    if (personal) {
      owner ||= login(await ask('Your personal GitHub username'));
      args.push(windows ? '--windows-token' : '--owner-token', owner);
    }
    if (folder) args.push('--project', realpathSync(folder), '--repo', repo);
    if (!personal && !folder) args.push('--read-only');
  } finally {
    cli?.close();
  }

  if (windows) {
    console.log('Saving or reusing a local Windows credential for ' + owner + '.');
    saveWindowsCredential(owner);
  }
  const output = configs(args);
  if (v.client) return console.log(output[v.client]);
  if (personal) console.log('Remove PACED_REPOS from this entry. Verify the configured login is ' + owner + '.');
  if (personal && !windows) {
    console.log('VS Code will prompt for the token. For other clients, securely supply PACED_GITHUB_TOKEN to the server process.');
  }
  if (args.includes('--project')) {
    console.log('Uploads go to dev. Main requires separate approval after testing.');
    if (!personal) console.log('Sign in once with gh auth login --hostname github.com --git-protocol https --web');
  }
  console.log('Choose one configuration. Merge it into your settings. No client settings were changed.');
  console.log('\nVS Code • MCP: Open User Configuration\n' + output.vscode);
  console.log('\nCursor or Claude Desktop • mcpServers\n' + output.cursor);
  console.log('\nCodex • config.toml\n' + output.codex);
  console.log('\nRestart the client and ask it to call rate_status' + (personal ? ', then list_repositories' : '') + '.');
}

setup().catch(error => {
  console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? 'Invalid option. Run node setup.mjs --help.' : error.message);
  process.exitCode = 1;
});
