# Morphe MCP Server

[![Node.js 24 or newer](https://img.shields.io/badge/Node.js-24%2B-417E38?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-0969da?style=flat-square)](LICENSE)
[![Tests](https://github.com/AP-Dro1d/Morphe-Mcp/actions/workflows/test.yml/badge.svg)](https://github.com/AP-Dro1d/Morphe-Mcp/actions/workflows/test.yml)

Morphe MCP connects your AI assistant to GitHub and a local [Morphe patch project](https://github.com/MorpheApp/morphe-patches-template). Review changed files, preview release notes and push a batch of commits to `dev`. Once you’ve tested the build, a separate confirmation lets you promote that exact revision to `main`.

It runs locally over [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) stdio. Start with public repositories using just Node.js. The server has **no npm dependencies**. This is an independent community project for GitHub.com.

[Quick start](#quick-start) · [Setup modes](#setup-modes) · [MCP clients](#install-in-other-mcp-hosts) · [Tools](#tools) · [Releases](docs/releases.md) · [Troubleshooting](#troubleshooting)

### Use cases

- **Review a patch project.** Compare saved changes with `dev`, spot deletions and see which files would be excluded.
- **Plan a release.** Group changes into Conventional Commits and estimate a version bump before uploading.
- **Investigate a failed build.** Find the workflow run, inspect job steps and read the relevant logs.
- **Work on GitHub.** Search code, triage issues, review pull requests and approve individual edits in full mode.

---

## Quick start

Install [Node.js 24 or newer](https://nodejs.org/en/download) and choose a client that can launch a local stdio server. A token, GitHub App and patch project are all optional.

[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-007ACC?style=flat-square)](https://insiders.vscode.dev/redirect/mcp/install?name=morphe&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22--ignore-scripts%22%2C%22https%3A%2F%2Fgithub.com%2FAP-Dro1d%2FMorphe-Mcp%2Farchive%2Fe4699c31cd1b19151645a108ff45b83434a5faf3.tar.gz%22%2C%22--read-only%22%5D%7D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Server-16825D?style=flat-square)](https://insiders.vscode.dev/redirect/mcp/install?name=morphe&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22--ignore-scripts%22%2C%22https%3A%2F%2Fgithub.com%2FAP-Dro1d%2FMorphe-Mcp%2Farchive%2Fe4699c31cd1b19151645a108ff45b83434a5faf3.tar.gz%22%2C%22--read-only%22%5D%7D&quality=insiders)
[![Download source ZIP](https://img.shields.io/badge/Download-ZIP-24292f?style=flat-square&logo=github)](https://github.com/AP-Dro1d/Morphe-Mcp/archive/refs/heads/main.zip)

The VS Code buttons use `npx` to run the [pinned v4.0.0 source](https://github.com/AP-Dro1d/Morphe-Mcp/commit/e4699c31cd1b19151645a108ff45b83434a5faf3) in **read-only mode**. Review the command in VS Code before starting it. For a patch project or authenticated access, use the ZIP or clone below.

<details>
<summary>Use the same pinned version in another stdio client</summary>

Set the command to `npx` and use the arguments below. This downloads a GitHub source archive on first use. Node.js and npm must be on your PATH.

```json
{
  "mcpServers": {
    "morphe": {
      "command": "npx",
      "args": [
        "--yes",
        "--ignore-scripts",
        "https://github.com/AP-Dro1d/Morphe-Mcp/archive/e4699c31cd1b19151645a108ff45b83434a5faf3.tar.gz",
        "--read-only"
      ]
    }
  }
}
```

To upgrade a pinned installation, replace your server entry with the new version from this page.

</details>

### Windows

1. [Download the ZIP](https://github.com/AP-Dro1d/Morphe-Mcp/archive/refs/heads/main.zip) and extract it to a permanent folder outside your patch project.
2. Double-click **`Setup-Windows.cmd`**. Press Enter at the project prompt to browse public repositories. To enable all GitHub actions, use [full setup](docs/authentication.md#full-mode) instead.
3. Copy the configuration for your client, merge it with any existing servers, then restart the client. [Try the first prompt](#verify-the-connection).

### macOS, Linux and Windows terminals

```sh
git clone https://github.com/AP-Dro1d/Morphe-Mcp.git
cd Morphe-Mcp
node setup.mjs --check
node setup.mjs --read-only
```

The check starts a temporary server and verifies the MCP handshake, tool list, local rate status and release preview offline. The last command prints settings with absolute paths. It leaves your client configuration untouched. If you downloaded the ZIP, run just the two `node` commands from the extracted folder.

### Install in VS Code

Use the [VS Code installer](https://insiders.vscode.dev/redirect/mcp/install?name=morphe&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22--ignore-scripts%22%2C%22https%3A%2F%2Fgithub.com%2FAP-Dro1d%2FMorphe-Mcp%2Farchive%2Fe4699c31cd1b19151645a108ff45b83434a5faf3.tar.gz%22%2C%22--read-only%22%5D%7D) for public browsing. For a local checkout, run `node setup.mjs --read-only --client vscode`. In the Command Palette, choose **MCP: Open User Configuration** and merge the generated `servers.morphe` entry. Start the server from the editor and review the trust prompt.

<details>
<summary>Manual VS Code configuration</summary>

Replace the example path with the absolute path to your copy. On Windows you can use forward slashes, for example `C:/Tools/Morphe-Mcp/server.mjs`.

```json
{
  "servers": {
    "morphe": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/Morphe-Mcp/server.mjs", "--read-only"]
    }
  }
}
```

</details>

### Install in other MCP hosts

| Client | Generate settings from the extracted folder | Where to put them |
| --- | --- | --- |
| [VS Code](docs/clients.md#vs-code) | `node setup.mjs --read-only --client vscode` | User `mcp.json` |
| [Cursor](docs/clients.md#cursor) | `node setup.mjs --read-only --client cursor` | `~/.cursor/mcp.json` |
| [Claude Desktop](docs/clients.md#claude-desktop) | `node setup.mjs --read-only --client claude` | `claude_desktop_config.json` |
| [Codex](docs/clients.md#codex) | `node setup.mjs --read-only --client codex` | `~/.codex/config.toml` |

<details>
<summary>Cursor, Claude Desktop and other clients using mcpServers</summary>

```json
{
  "mcpServers": {
    "morphe": {
      "command": "node",
      "args": ["/absolute/path/to/Morphe-Mcp/server.mjs", "--read-only"]
    }
  }
}
```

</details>

<details>
<summary>Codex CLI</summary>

Use an absolute path so the server works from any project.

```sh
codex mcp add morphe -- node "/absolute/path/to/Morphe-Mcp/server.mjs" --read-only
codex mcp list
```

</details>

### Verify the connection

Ask your assistant to try this offline.

> Call `rate_status`. Then use `morphe_release_preview` with stable version `1.2.3` and the message `fix: correct patch metadata`. What version do you expect?

A fresh public setup reports `authenticated: false` and estimates **1.2.4**. To check GitHub access, ask it to read `README.md` from `AP-Dro1d/Morphe-Mcp` using `get_file_contents`.

---

## Setup modes

Choose a mode by what you want the assistant to do. You can rerun setup and replace the `morphe` entry at any time.

| Mode | Best for | No project | With a project |
| --- | --- | ---: | ---: |
| [Compact](docs/authentication.md#compact-mode) | Public browsing or Morphe uploads through GitHub CLI | 13 tools | 21 tools |
| [Personal](docs/authentication.md#personal-mode) | Discover your own repositories with one fine-grained token | 14 tools | 22 tools |
| [Full](docs/authentication.md#full-mode) | GitHub search, reviews, checks, issues, workflows and confirmed writes | 122 tools | 130 tools |

**Full mode enables writes even without a Morphe project.** Each write needs confirmation. Your account and permissions determine which actions succeed. Some actions require [your own GitHub App](docs/authentication.md#optional-github-app).

### Connect a Morphe project

Install [Git](https://git-scm.com/downloads) and [GitHub CLI](https://cli.github.com/). Use your own [copy of the template](https://github.com/new?template_owner=MorpheApp&template_name=morphe-patches-template) with **Include all branches** enabled. Check that `dev` and `main` exist.

```sh
gh auth login --hostname github.com --git-protocol https --web
node setup.mjs
```

Enter the folder containing `patches/src` and `settings.gradle.kts` or `settings.gradle`. Then enter your patch repository as `OWNER/REPO`. Replace the read-only client entry with the new settings.

> Run `morphe_scan` and `morphe_compare`. Review all pages of changed files. Flag removals, workflow edits and missing tests. Suggest commit groups and stop before uploading.

### Enable the full GitHub tools

On Windows, follow the [token and App guide](docs/authentication.md) and run **`Setup-Full-Windows.cmd`**. On macOS or Linux, run `node setup.mjs --full` and supply `PACED_GITHUB_TOKEN` through your client’s secret settings. Use a trusted client with MCP form support for general writes and promotion outside Windows.

[Token permissions](docs/authentication.md#repository-permissions) · [App setup](docs/authentication.md#optional-github-app) · [All server flags and settings](docs/clients.md#server-configuration)

## Tools

Full mode includes **65 GitHub reads** and **45 confirmed writes**. With a project attached, the compact tools, GitHub tools and Morphe workflow give you **130 distinct tools**. [Browse every tool and its arguments](TOOLS.md).

| Tool group | Examples | Reference |
| --- | --- | --- |
| Repository browsing | `get_repository`, `get_file_contents`, `list_releases` | [Compact tools](TOOLS.md#compact-tools) |
| Morphe projects | `morphe_scan`, `morphe_plan`, `morphe_check_dev` | [Project tools](TOOLS.md#morphe-project) |
| Search and CI | `search_prs`, `fetch_pr_diff`, `fetch_workflow_job_logs` | [GitHub reads](TOOLS.md#github-reads) |
| Issues, PRs and Git | `create_issue`, `add_review_to_pr`, `create_commit` | [GitHub writes](TOOLS.md#github-writes) |

<details>
<summary>Example tool arguments</summary>

Read a public file with `get_file_contents`.

```json
{
  "repository": "AP-Dro1d/Morphe-Mcp",
  "path": "README.md",
  "ref": "main"
}
```

Estimate release notes locally with `morphe_release_preview`.

```json
{
  "stableVersion": "1.2.3",
  "messages": ["feat(ui): add a theme selector", "fix: preserve the selected theme"]
}
```

The estimated stable version is `1.3.0`. Your target project’s release workflow decides what actually ships.

</details>

## Release workflow

| Stage | What happens | Your decision |
| --- | --- | --- |
| Review | The server snapshots saved files, compares them with `dev` and prepares local commits. | Check every change, deletion and workflow edit. |
| Upload | `morphe_push` sends the reviewed commits to `dev` in one push. This may publish a prerelease. | Confirm the plan within 30 minutes. |
| Test | `morphe_check_dev` checks remote revisions and GitHub Actions results. | Test the build and review the exact commit. |
| Promote | `morphe_promote_main` rechecks the approved revision and merges it into `main`. | Confirm testing and type the exact sentence in a separate form. |

> [!WARNING]
> Uploads mirror `patches/` and `extensions/`. Files found only on `dev` in those directories can be **deleted**. Start from a complete checkout and review every `D` entry.

[Read the full release guide](docs/releases.md) for commit groups, local approvals, the confirmation sentence and recovery steps.

## Rate limits and privacy

All local instances share a request budget. By default, operations start at least 10 seconds apart, with up to six per minute and 40 per hour, or 120 per hour with a configured token. `rate_status` checks the budget offline. Git and GitHub CLI can make several requests per operation.

Your MCP client can receive source code, filenames and logs. Keep credentials out of chat and Git. Review [storage, permissions and reporting](SECURITY.md) before connecting private repositories.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Server disconnects on launch | Run `node setup.mjs --check` and regenerate settings after moving the folder. |
| A terminal started with `node server.mjs` stays blank | The server waits for MCP messages on stdin. Use the setup command to configure a client. |
| Only 13 tools appear | That’s the public setup. Attach a project or select a different mode. |
| GitHub returns 403 or 404 | Verify the account, repository, permissions and cooldown before trying again. |
| Approval never appears | Check the client’s form support and [approval options](docs/releases.md#approve-a-development-upload). |

[More troubleshooting](docs/clients.md#troubleshooting) · [Report a bug](https://github.com/AP-Dro1d/Morphe-Mcp/issues/new/choose)

## Contributing

Run `npm test` with Node.js 24+ and Git. The tests use local repositories and simulated GitHub responses. See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout and review checklist.

## License

[MIT](LICENSE) © 2026 AP-Dro1d and Morphe MCP contributors.
