# Contributing to Morphe MCP

Use Node.js 24 or newer and Git. There are no packages to install. You can run the checks without a token, GitHub account or patch project.

```sh
git clone https://github.com/AP-Dro1d/Morphe-Mcp.git
cd Morphe-Mcp
npm run doctor
npm test
```

The offline suite uses temporary repositories, fake GitHub responses and simulated confirmations. It covers MCP startup, tool schemas, throttling, owner restrictions, large uploads and promotion checks. Two tests use POSIX shell fixtures and skip on Windows. For a focused run, use a command such as `node --test test/setup.test.mjs`.

## Check Docker locally

With Docker running, build the image and exercise its JSON-RPC interface without a real token.

```sh
docker build -t ghcr.io/ap-dro1d/morphe-mcp:latest .
node scripts/check-docker.mjs
```

The container tests use a temporary volume and disable the container network. The [Docker workflow](.github/workflows/docker.yml) runs them before publishing on changes to the runtime on `main`. Pull requests can test the image without pushing a package.

## Source map

| Location | Responsibility |
| --- | --- |
| [server.mjs](server.mjs) and [src/server.mjs](src/server.mjs) | CLI entry, MCP stdio, tool dispatch and shutdown |
| [setup.mjs](setup.mjs) and [src/check.mjs](src/check.mjs) | Client settings and offline diagnostics |
| [src/github.mjs](src/github.mjs) | Compact GitHub reads |
| [src/extended.mjs](src/extended.mjs), [reads](src/reads.mjs) and [writes](src/writes.mjs) | Full tool registrations, input review and actions |
| [src/budget.mjs](src/budget.mjs), [API client](src/api.mjs) and [transport](src/network.mjs) | Shared SQLite budget, GitHub API, Git and GitHub CLI |
| [src/project.mjs](src/project.mjs), [snapshot](src/snapshot.mjs) and [promotion](src/promotion.mjs) | Project review, development uploads and stable release |
| [src/forms.mjs](src/forms.mjs) and [review.mjs](review.mjs) | Human confirmations and local development review |

## Propose a change

1. Work in a fork or topic branch. Keep each change focused.
2. Add a regression test or fixture. Use dummy identities and mock responses. Keep live credentials and personal paths out of the repository.
3. For tool changes, update the schemas and [inventory](src/actions.json) as appropriate. Run `npm run docs` to regenerate [TOOLS.md](TOOLS.md). Update mode counts, tests and user-facing examples if they change.
4. Run `npm test` and `npm run doctor`. Keep server stdout reserved for JSON-RPC.
5. Open a pull request with the change, how you tested it, remaining limitations and any change to permissions or approval behaviour. Conventional Commit subjects such as `fix(setup): handle paths with spaces` are welcome.

For setup problems, open a [bug report](https://github.com/AP-Dro1d/Morphe-Mcp/issues/new/choose) with a minimal, redacted example. Follow the [security policy](SECURITY.md) for sensitive reports.
