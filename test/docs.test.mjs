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
