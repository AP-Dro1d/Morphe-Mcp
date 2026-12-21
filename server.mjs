#!/usr/bin/env node
// Keep startup diagnostics out of the JSON-RPC stream.
if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error('Morphe MCP needs Node.js 24 or newer. Get it at https://nodejs.org/');
  process.exitCode = 1;
} else if (['--help', '-h'].includes(process.argv[2])) {
  console.log(`Morphe MCP • local stdio server

  morphe-mcp --read-only
  morphe-mcp --github-token
  morphe-mcp [--project PATH --repo OWNER/REPO]
  morphe-mcp [--full [--app ID PEM_PATH]] (--owner-token LOGIN | --windows-token LOGIN)
             [--project PATH --repo OWNER/REPO]

--read-only ignores inherited project and credential settings.
--github-token uses GITHUB_PERSONAL_ACCESS_TOKEN and detects the owner on first use.
--owner-token reads PACED_GITHUB_TOKEN. Never pass a token on the command line.
Use node setup.mjs in a checkout to generate an MCP client configuration.
https://github.com/AP-Dro1d/Morphe-Mcp#readme`);
} else if (['--version', '-v'].includes(process.argv[2])) {
  const {default: manifest} = await import('./package.json', {with: {type: 'json'}});
  console.log(manifest.version);
} else {
  await import('./src/server.mjs');
}
