# Install with Node.js

[Docker quick start](../README.md#quick-start) · [Client setup](clients.md) · [Token permissions](authentication.md#repository-permissions)

## Quick start

Install [Node.js 24 or newer](https://nodejs.org/en/download) and choose a client that can launch a local stdio server. A token, GitHub App and patch project are all optional.

[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-007ACC?style=flat-square)](https://insiders.vscode.dev/redirect/mcp/install?name=morphe&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22--ignore-scripts%22%2C%22https%3A%2F%2Fgithub.com%2FAP-Dro1d%2FMorphe-Mcp%2Farchive%2Fe4699c31cd1b19151645a108ff45b83434a5faf3.tar.gz%22%2C%22--read-only%22%5D%7D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Server-16825D?style=flat-square)](https://insiders.vscode.dev/redirect/mcp/install?name=morphe&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22--ignore-scripts%22%2C%22https%3A%2F%2Fgithub.com%2FAP-Dro1d%2FMorphe-Mcp%2Farchive%2Fe4699c31cd1b19151645a108ff45b83434a5faf3.tar.gz%22%2C%22--read-only%22%5D%7D&quality=insiders)
[![Download source ZIP](https://img.shields.io/badge/Download-ZIP-24292f?style=flat-square&logo=github)](https://github.com/AP-Dro1d/Morphe-Mcp/archive/refs/heads/main.zip)

These optional public browsing buttons use `npx` to run the [pinned v4.0.0 public client](https://github.com/AP-Dro1d/Morphe-Mcp/commit/e4699c31cd1b19151645a108ff45b83434a5faf3) in **read-only mode**. Review the command in VS Code before starting it. For a patch project or authenticated access, use the ZIP or clone below.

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
2. Double-click **`Setup-Windows.cmd`**. Press Enter at the project prompt to browse public repositories. To enable all GitHub actions, use [full setup](authentication.md#full-mode) instead.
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
| [VS Code](clients.md#vs-code) | `node setup.mjs --read-only --client vscode` | User `mcp.json` |
| [Cursor](clients.md#cursor) | `node setup.mjs --read-only --client cursor` | `~/.cursor/mcp.json` |
| [Claude Desktop](clients.md#claude-desktop) | `node setup.mjs --read-only --client claude` | `claude_desktop_config.json` |
| [Codex](clients.md#codex) | `node setup.mjs --read-only --client codex` | `~/.codex/config.toml` |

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
| [Compact](authentication.md#compact-mode) | Public browsing or Morphe uploads through GitHub CLI | 13 tools | 21 tools |
| [Personal](authentication.md#personal-mode) | Discover your own repositories with one fine-grained token | 14 tools | 22 tools |
| [Full](authentication.md#full-mode) | GitHub search, reviews, checks, issues, workflows and confirmed writes | 122 tools | 130 tools |

**Full mode enables writes even without a Morphe project.** Each write needs confirmation. Your account and permissions determine which actions succeed. Some actions require [your own GitHub App](authentication.md#optional-github-app).

### Connect a Morphe project

Install [Git](https://git-scm.com/downloads) and [GitHub CLI](https://cli.github.com/). Use your own [copy of the template](https://github.com/new?template_owner=MorpheApp&template_name=morphe-patches-template) with **Include all branches** enabled. Check that `dev` and `main` exist.

```sh
gh auth login --hostname github.com --git-protocol https --web
node setup.mjs
```

Enter the folder containing `patches/src` and `settings.gradle.kts` or `settings.gradle`. Then enter your patch repository as `OWNER/REPO`. Replace the read-only client entry with the new settings.

> Run `morphe_scan` and `morphe_compare`. Review all pages of changed files. Flag removals, workflow edits and missing tests. Suggest commit groups and stop before uploading.

### Enable the full GitHub tools

On Windows, follow the [token and App guide](authentication.md) and run **`Setup-Full-Windows.cmd`**. On macOS or Linux, run `node setup.mjs --full` and supply `PACED_GITHUB_TOKEN` through your client’s secret settings. Use a trusted client with MCP form support for general writes and promotion outside Windows.

[Token permissions](authentication.md#repository-permissions) · [App setup](authentication.md#optional-github-app) · [All server flags and settings](clients.md#server-configuration)

## Rate limits and privacy

All local instances share a request budget. By default, operations start at least 10 seconds apart, with up to six per minute and 40 per hour, or 120 per hour with a configured token. `rate_status` checks the budget offline. Git and GitHub CLI can make several requests per operation.

Your MCP client can receive source code, filenames and logs. Keep credentials out of chat and Git. Review [storage, permissions and reporting](../SECURITY.md) before connecting private repositories.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Server disconnects on launch | Run `node setup.mjs --check` and regenerate settings after moving the folder. |
| A terminal started with `node server.mjs` stays blank | The server waits for MCP messages on stdin. Use the setup command to configure a client. |
| Only 13 tools appear | That’s the public setup. Attach a project or select a different mode. |
| GitHub returns 403 or 404 | Verify the account, repository, permissions and cooldown before trying again. |
| Approval never appears | Check the client’s form support and [approval options](releases.md#approve-a-development-upload). |

[More troubleshooting](clients.md#troubleshooting) · [Report a bug](https://github.com/AP-Dro1d/Morphe-Mcp/issues/new/choose)
