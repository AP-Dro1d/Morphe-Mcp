# MCP client setup

[Quick start](../README.md#quick-start) · [Authentication](authentication.md) · [Troubleshooting](#troubleshooting)

Morphe MCP is a local process. Your client starts it with Node.js and communicates through standard input and output. There is no hosted endpoint, port or browser connector. Keep the extracted server folder in a permanent location separate from your patches.

## Docker

For the single token prompt, use the [Docker quick start](../README.md#quick-start). If your client expects a top-level `mcp` section, copy the [wrapped example](../examples/mcp-wrapper.json). The rest of this guide covers direct Node.js installs.

## Generate your settings

Run the commands in the directory containing `setup.mjs`. Start with the offline check, then choose a profile.

```sh
node setup.mjs --check
node setup.mjs --help
```

| Profile | Command |
| --- | --- |
| Public repositories only | `node setup.mjs --read-only` |
| Project with GitHub CLI | `node setup.mjs` |
| Personal account using a client secret | `node setup.mjs --owner-token YOUR-LOGIN` |
| Full GitHub tools | `node setup.mjs --full` |

The interactive wizard asks for a project and optional account details. Choose the matching [Windows launcher](local.md#windows) for a hidden token prompt. Windows users can also generate a client-managed profile with `--owner-token YOUR-LOGIN`.

To generate one configuration without questions, add `--client vscode`, `--client cursor`, `--client claude` or `--client codex`. Supply any folder and repository together. For example, replace the login, folder and destination below to print a full profile for VS Code.

```sh
node setup.mjs --full --owner-token YOUR-LOGIN --client vscode "/absolute/path/to/my-patches" YOUR-LOGIN/my-patches
```

For App support, add `--app-id 123456 --key "/absolute/path/to/app.pem"` to the full setup command. Use your actual numeric App ID and **file path**. These are wizard flags. The generated server command uses `--app ID PEM_PATH`.

Setup prints the absolute paths to the running Node executable and the server script. **Merge the new entry** with existing settings so you keep your other servers. Restart the client and ask for `rate_status`. On a remote development host, both paths must exist where the MCP process runs.

## VS Code

1. Generate the profile using `node setup.mjs --read-only --client vscode` or copy the VS Code block from the wizard.
2. Open the Command Palette and run **MCP: Open User Configuration**. Merge `servers.morphe`. If the profile includes `inputs`, merge those too.
3. Start the server and review its command before trusting it. When the profile uses an external token, enter it only into the local masked input.
4. In chat, enable the relevant tools and try the [verification prompt](local.md#verify-the-connection).

Use the editor-managed user configuration for secret prompts. [VS Code MCP configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)

## Cursor

Generate `node setup.mjs --read-only --client cursor`. Add the `morphe` entry under `mcpServers` in your user `~/.cursor/mcp.json`. Open MCP settings, check the server is enabled and restart if needed. Keep machine-specific paths and tokens out of shared project configuration.

## Claude Desktop

Use **Settings → Developer → Edit Config** and merge the wizard’s `mcpServers` block. For the public profile, run `node setup.mjs --read-only --client claude`. Fully quit and reopen the app.

| OS | Typical settings file |
| --- | --- |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |

Desktop clients launched from a graphical environment may have a different PATH or environment from your terminal. With `--owner-token`, the generated Cursor and Claude JSON expects the client to provide `PACED_GITHUB_TOKEN` securely to the subprocess. If your client cannot do that, use public mode, GitHub CLI project mode or the Windows credential wizard. [MCP local server guide](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

## Codex

Run `node setup.mjs --read-only --client codex`. Add the resulting table once to `~/.codex/config.toml`. For example, a public profile looks like this.

```toml
[mcp_servers.morphe]
command = "node"
args = ["/absolute/path/to/Morphe-Mcp/server.mjs", "--read-only"]
tool_timeout_sec = 300
```

Alternatively, use `codex mcp add morphe -- node "/absolute/path/to/Morphe-Mcp/server.mjs" --read-only`. Verify with `codex mcp list`. When using an external token, the generated `env_vars` entry forwards the named environment variable. Arrange for a secret manager to supply it to the launching process. [Codex MCP documentation](https://developers.openai.com/codex/mcp/)

## Server configuration

Use `node server.mjs --help` for argument order. A bare `node server.mjs` reads existing environment settings for compatibility. To keep startup independent of any previous project or credentials, use `--read-only`.

| Server option | Effect |
| --- | --- |
| `--github-token` | Docker default. Uses `GITHUB_PERSONAL_ACCESS_TOKEN`, verifies the owner on the first online call and enables confirmed writes. Use alone. |
| `--read-only` | Public compact tools. Use alone. Ignores inherited project and authentication settings. |
| `--project PATH --repo OWNER/REPO` | Enable the eight project tools for one absolute root and destination. |
| `--owner-token LOGIN` | Personal mode using a fine-grained PAT from the process environment. |
| `--windows-token LOGIN` | Personal mode using the encrypted token saved by the Windows wizard. |
| `--full` | Put first, followed by an optional App and a personal mode. Enables confirmed general writes. |
| `--app ID PEM_PATH` | Put immediately after `--full`. The key path must be absolute. |
| `--version` | Print the installed version and exit. |

| Environment setting | Purpose |
| --- | --- |
| `PACED_PROJECT` and `PACED_TARGET` | Alternative to the paired project arguments. Set both or neither. |
| `PACED_REPOS` | Comma-separated compact REST allowlist. Required for a standalone REST token. Remove in personal and full modes. |
| `PACED_GITHUB_TOKEN` | Client-provided token. Avoid storing its value in a file. |
| `PACED_APP_ID` and `PACED_APP_KEY_FILE` | Alternative to the App arguments in full mode. |
| `PACED_RPM` | Rolling minute limit, from 1 to 6. |
| `PACED_HOURLY` | Rolling hour limit, from 1 to 40 or up to 120 with a configured token. |
| `PACED_SECRET_TARGET` and `PACED_SECRET_INPUT` | Temporary [Actions secret inputs](authentication.md#local-credential-handling) for the specific destination. |

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Missing Node or SQLite module | Install Node.js 24 or later, reopen the terminal and rerun `node setup.mjs --check`. |
| Terminal stays blank | `server.mjs` waits for JSON-RPC. Stop with Ctrl+C. Use `setup.mjs` for interactive setup. |
| Client cannot find a command | Regenerate absolute paths. For project operations make sure `git` and `gh` are on the client’s PATH. |
| Missing project tools | Remove `--read-only` by regenerating the profile with a folder and destination. Check that the client has enabled the new tools. |
| Server asks to remove `PACED_REPOS` | A legacy compact filter is active. Choose either that filter or an explicit personal account profile. |
| 401, 403 or 404 | Check the active login, token expiry, repository selection, App installation, branch rules and rate status. A private repo without access may report 404. |
| Client reports a timeout | Check `rate_status`. Requests are paced and a form can wait three minutes. Allow at least 300 seconds for long calls where supported. Check GitHub before retrying a write. |
| Large response returns a path | Full mode saves JSON over 450,000 bytes and downloads under `~/.github-paced-mcp/downloads`. The path belongs to the server machine. |
| A tool is unavailable | Check the [mode table](local.md#setup-modes), `tools/list`, client tool limits and [App requirements](authentication.md#optional-github-app). |

## Update or remove

For a clone, stop the server, run `git pull --ff-only` in its folder and rerun `node setup.mjs --check`. For a ZIP, extract a fresh copy and regenerate settings. If upgrading from GitHub Paced MCP, replace the old `github-paced` client entry to avoid duplicates. Existing `PACED_*` variable names, the local budget directory and Windows credential location are preserved.

To uninstall, remove the client entry, restart the client and delete the server folder. Review [local data](../SECURITY.md#local-storage) and revoke any dedicated token or App key you no longer use.
