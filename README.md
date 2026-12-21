# Morphe MCP

Connect your AI assistant to GitHub. Read code, review pull requests, check failed builds and publish [Morphe patches](docs/releases.md). The server asks before making changes.

[Docker setup](#quick-start) · [Windows or Node.js](docs/local.md) · [All tools](TOOLS.md) · [MIT license](LICENSE)

## Quick start

### 1. Get ready

Install and start [Docker Desktop](https://www.docker.com/products/docker-desktop/). Then choose **one** GitHub token.

| I want to… | Create a token | Prefilled permissions |
| --- | --- | --- |
| Browse code | [Read-only token](https://github.com/settings/personal-access-tokens/new?name=Morphe+MCP&expires_in=30&contents=read) | Read contents |
| Upload Morphe patches | [Upload token](https://github.com/settings/personal-access-tokens/new?name=Morphe+MCP+Uploads&expires_in=30&contents=write&actions=read) | Read and write contents, read Actions |

Choose **Only select repositories**, pick your repositories and click **Generate token**. Both links default to 30 days. You can [add permissions](docs/authentication.md#repository-permissions) later.

**Publishing check runs?** [Create your preconfigured GitHub App](https://github.com/settings/apps/new?public=false&webhook_active=false&checks=write&issues=write&pull_requests=read&contents=read&statuses=read) and [connect it in Docker or Windows](docs/authentication.md#optional-github-app). You can skip this for browsing and uploads.

### 2. Paste this into VS Code

Press `Ctrl+Shift+P` (`Cmd+Shift+P` on Mac) and choose **MCP: Open User Configuration**. Paste this into an empty `mcp.json`. If you already have servers, merge the new input and `morphe` entry.

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "github_token",
      "description": "GitHub fine-grained personal access token",
      "password": true
    }
  ],
  "servers": {
    "morphe": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "GITHUB_PERSONAL_ACCESS_TOKEN",
        "-v", "morphe-mcp-data:/home/node/.github-paced-mcp",
        "ghcr.io/ap-dro1d/morphe-mcp:latest"
      ],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "${input:github_token}"
      }
    }
  }
}
```

Save the file and click **Start** above `morphe`. Enter your token **only in the password prompt**. Never paste it into chat or the file.

### 3. Try it

> Use Morphe MCP to tell me my GitHub username and list my repositories.

If your client expects an outer `mcp` key, [copy this version](examples/mcp-wrapper.json).

[Connect a patch folder](docs/docker.md#connect-a-patch-folder) · [Cursor, Claude Desktop or Codex](docs/clients.md) · [Troubleshooting](docs/docker.md#troubleshooting)
