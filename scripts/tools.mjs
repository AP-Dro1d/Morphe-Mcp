// Keep the reference in sync with the argument names sent over MCP.
import {fileURLToPath} from 'node:url';
import {writeFileSync} from 'node:fs';
import {specs, accountSpec} from '../src/github.mjs';
import {previewSpec, projectSpecs} from '../src/project.mjs';
import {fullSpecs} from '../src/extended.mjs';

function table(tools) {
  const fields = keys => keys.map(key => '`' + key + '`').join(', ') || '—';
  return [
    '| Tool | Required | Optional | Purpose |',
    '| --- | --- | --- | --- |',
    ...tools.map(({name, inputSchema, description}) => {
      const {properties, required} = inputSchema;
      const optional = Object.keys(properties).filter(key => !required.includes(key));
      const purpose = description.replace(/ Requires confirmation\.$/, '').replaceAll('|', '\\|');
      return ['| `' + name + '`', fields(required), fields(optional), purpose + ' |'].join(' | ');
    })
  ].join('\n');
}

export function reference() {
  const byName = (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  const reads = fullSpecs.filter(s => s.annotations.readOnlyHint).sort(byName);
  const writes = fullSpecs.filter(s => !s.annotations.readOnlyHint).sort(byName);
  return `# Morphe MCP tool reference

[Setup](README.md#quick-start) · [Authentication](docs/authentication.md) · [Morphe releases](docs/releases.md)

Generated from the server schemas by \`npm run docs\`. Use \`tools/list\` in a running client for types, enums, nested objects and the tools enabled for that session.

## Compact tools

The 13 public tools work without a token. Compact personal mode adds \`list_repositories\`. In full mode, use the definitions in [GitHub reads](#github-reads) for \`list_commits\` and \`list_repositories\`.

${table([...specs, previewSpec, accountSpec])}

## Morphe project

Available when both a folder and destination are configured. Use [the release guide](docs/releases.md) for an example of a grouped plan. Only \`morphe_push\` and \`morphe_promote_main\` change the remote repository in this group.

${table(projectSpecs)}

## GitHub reads

Full mode adds ${reads.length} GitHub reads and [${writes.length} confirmed writes](#github-writes). Pass \`repository_full_name\` as \`OWNER/REPO\`. Where the table lists all three repository selectors, supply exactly one of name, numeric ID or URL. Some tools require an [installed GitHub App](docs/authentication.md#optional-github-app).

${table(reads)}

## GitHub writes

Every write requires human confirmation. The destination must belong to the configured personal account. Development branch updates target \`dev\`. A write may notify other people or run workflows.

${table(writes)}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(new URL('../TOOLS.md', import.meta.url), reference());
