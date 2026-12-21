# Run Morphe MCP in Docker

[Quick start](../README.md#quick-start) · [VS Code JSON](../examples/vscode.mcp.json) · [JSON with an outer `mcp` key](../examples/mcp-wrapper.json)

## Choose the right file

| Your settings expect | Use |
| --- | --- |
| `inputs` and `servers` at the top level | [VS Code `mcp.json`](../examples/vscode.mcp.json) |
| An outer `mcp` object containing `inputs` and `servers` | [Wrapped settings](../examples/mcp-wrapper.json) |
| `mcpServers` or a TOML profile | [Client guide](clients.md) |

VS Code’s password input works in the editor-managed configuration. A client that only accepts `mcpServers` needs its own way to supply secrets. Never replace the input placeholder with your token in a file.

The client starts the container and passes a fine-grained PAT by environment variable. The first online call asks GitHub for the account associated with that token. You can use `get_user_login` to verify it. Tool discovery, `rate_status` and release previews work before that request. The server never needs your password or GitHub username in its arguments.

Docker uses full mode with 122 tools. Your token controls access. Each general write needs a confirmation form and is limited to repositories owned by the authenticated account. Some checks and installation tools require an [optional GitHub App](authentication.md#optional-github-app).

## Build or update

The quick start downloads the published image the first time it runs. For a newer version, stop the server, run the following command and start the server again.

```sh
docker pull ghcr.io/ap-dro1d/morphe-mcp:latest
```

If you prefer to build from the public Git repository or cannot reach the registry, run this instead. The image includes Node.js, Git and GitHub CLI.

```sh
docker build --pull -t ghcr.io/ap-dro1d/morphe-mcp:latest https://github.com/AP-Dro1d/Morphe-Mcp.git
```

If you have a checkout, run `docker build -t ghcr.io/ap-dro1d/morphe-mcp:latest .` from its root. Restart the MCP server after rebuilding. The [Docker workflow](https://github.com/AP-Dro1d/Morphe-Mcp/actions/workflows/docker.yml) tests the image and publishes Linux amd64 and arm64 builds. GitHub package visibility is separate from the public source repository.

For public browsing without a token, remove `inputs` and `env` from the VS Code configuration and replace the server arguments with this array.

```json
[
  "run", "-i", "--rm",
  "-v", "morphe-mcp-data:/home/node/.github-paced-mcp",
  "ghcr.io/ap-dro1d/morphe-mcp:latest", "--read-only"
]
```

## Connect a patch folder

Use a full checkout of your own Morphe patch repository with `dev` and `main` branches. The default configuration cannot see local project files. To add the eight project tools, replace only `args` in the [quick start](../README.md#quick-start) with the array below. Change the host folder, destination and Git author details first.

```json
[
  "run", "-i", "--rm",
  "-e", "GITHUB_PERSONAL_ACCESS_TOKEN",
  "-v", "morphe-mcp-data:/home/node/.github-paced-mcp",
  "--mount", "type=bind,source=/absolute/path/to/patches-project,target=/project,readonly",
  "-e", "PACED_PROJECT=/project",
  "-e", "PACED_TARGET=YOUR-LOGIN/my-patches",
  "-e", "GIT_AUTHOR_NAME=Your Name",
  "-e", "GIT_AUTHOR_EMAIL=your-email@example.org",
  "-e", "GIT_COMMITTER_NAME=Your Name",
  "-e", "GIT_COMMITTER_EMAIL=your-email@example.org",
  "ghcr.io/ap-dro1d/morphe-mcp:latest"
]
```

On Windows, a host folder can look like `C:/Projects/my-patches`. Use a path shared with Docker Desktop. Git names and emails may be visible on public commits. The mount is read-only inside Docker. Remote changes still use your GitHub permissions.

Ask for `morphe_scan` and `morphe_compare` first. Inspect every deletion before uploading. A development upload mirrors `patches/` and `extensions/` to `dev`. Promotion to `main` needs a separate approval after testing. See [the release guide](releases.md).

## Connect a GitHub App

First [create and install your private App](authentication.md#optional-github-app). Keep your token prompt. In the [quick start](../README.md#quick-start), replace the `args` array with this one. Change `123456` to your numeric App ID and `/absolute/path/to/app.pem` to the full path of your downloaded key file.

```json
[
  "run", "-i", "--rm",
  "-e", "GITHUB_PERSONAL_ACCESS_TOKEN",
  "-v", "morphe-mcp-data:/home/node/.github-paced-mcp",
  "--mount", "type=bind,source=/absolute/path/to/app.pem,target=/run/secrets/morphe-app.pem,readonly",
  "-e", "PACED_APP_ID=123456",
  "-e", "PACED_APP_KEY_FILE=/run/secrets/morphe-app.pem",
  "ghcr.io/ap-dro1d/morphe-mcp:latest"
]
```

On Windows, use a path such as `C:/Users/YourName/Keys/app.pem`. Docker mounts just the key file as read-only. The container's `node` user needs to be able to read it. Keep the key private.

If you already connected a patch folder, keep your existing array. Copy only the three lines for the key mount, `PACED_APP_ID` and `PACED_APP_KEY_FILE` just before the image name.

Restart the server and [test the connection](authentication.md#connect-the-app).

## Troubleshooting

| Problem | Try this |
| --- | --- |
| Docker cannot connect | Start Docker Desktop and verify that `docker version` reports a server. |
| Pull denied or image missing | Run the [local build](#build-or-update), then restart the server. No registry login is needed to build from public source. |
| Token prompt missing | Use the editor-managed VS Code `mcp.json`, check that the input ID is `github_token` and start the server. |
| Token rejected | Use a fine-grained PAT for the correct owner. Check repository selection and expiry. |
| The first response takes time | Account verification counts toward the request budget. Requests start at least 10 seconds apart by default. |
| Approval unavailable | Use a client with MCP form support. The Linux container cannot display Windows dialogs. |
| Project access or Git ownership error | Verify that the container user can read the mounted checkout. The [native setup](local.md) also works directly under your OS account. |

## Where data goes

The Docker volume `morphe-mcp-data` persists the shared request budget, plans and downloads after the container exits. Download paths refer to the container. Copy files out before removing a volume. Removing the server entry stops future launches.

Use only a trusted Docker host. Users with Docker administration access can inspect container environment variables, including credentials. Review [local storage and reporting](../SECURITY.md).
