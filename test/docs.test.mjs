import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {reference} from '../scripts/tools.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

test('tool reference matches the live schemas', () => {
  assert.equal(read(join(root, 'TOOLS.md')), reference(), 'Run npm run docs after changing a tool.');
});

test('documentation links, section anchors and JSON examples are usable', () => {
  for (const dir of [root, join(root, 'docs')]) {
    for (const name of readdirSync(dir).filter(file => file.endsWith('.md'))) {
      const path = join(dir, name);
      const text = read(path);
      for (const [, json] of text.matchAll(/```json\n([\s\S]+?)\n```/g)) JSON.parse(json);
      for (const [, url] of text.matchAll(/\]\(([^)]+)\)/g)) {
        if (url.startsWith('https://')) continue;
        const [file, anchor] = url.split('#');
        const target = file ? resolve(dirname(path), file) : path;
        assert.ok(existsSync(target), name + ' links to missing ' + url);
        if (anchor) {
          const anchors = [...read(target).matchAll(/^#+ (.+)$/gm)]
            .map(([, title]) => title.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-'));
          assert.ok(anchors.includes(anchor), name + ' links to missing ' + url);
        }
      }
    }
  }
});

test('both VS Code installers use the same pinned read-only command as the manual profile', () => {
  const readme = read(join(root, 'docs/local.md'));
  const links = [...readme.matchAll(/\[!\[Install in VS Code[^\n]+?\]\((https:\/\/insiders\.vscode\.dev\/[^)]+)\)/g)]
    .map(([, link]) => new URL(link).searchParams);
  assert.deepEqual(links.map(link => link.get('quality')), [null, 'insiders']);
  const profiles = [...readme.matchAll(/```json\n([\s\S]+?)\n```/g)].map(([, json]) => JSON.parse(json));
  const pinned = profiles.find(profile => profile.mcpServers?.morphe.command === 'npx').mcpServers.morphe;
  const archive = pinned.args[2];
  assert.match(archive, /^https:\/\/github\.com\/AP-Dro1d\/Morphe-Mcp\/archive\/[0-9a-f]{40}\.tar\.gz$/);
  assert.deepEqual(pinned.args, ['--yes', '--ignore-scripts', archive, '--read-only']);
  for (const link of links) {
    assert.equal(link.get('name'), 'morphe');
    assert.deepEqual(JSON.parse(link.get('config')), {type: 'stdio', ...pinned});
  }
});

test('the quick start uses the exact Docker configuration exercised by CI', () => {
  const readme = read(join(root, 'README.md'));
  const json = readme.match(/```json\n([\s\S]+?)\n```/);
  assert.deepEqual(JSON.parse(json[1]), JSON.parse(read(join(root, 'examples/vscode.mcp.json'))));
});
