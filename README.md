# Morphe MCP

Connect your AI assistant to GitHub. Read code, review pull requests, check failed builds and publish [Morphe patches](docs/releases.md). The server asks before making changes.

[Docker setup](#quick-start) · [Windows or Node.js](docs/local.md) · [All tools](TOOLS.md) · [MIT license](LICENSE)

## Quick start

### 1. Start Docker

Install and open [Docker Desktop](https://www.docker.com/products/docker-desktop/). Run this once in a terminal to build Morphe MCP from the public source.

```sh
docker build -t ghcr.io/ap-dro1d/morphe-mcp:latest https://github.com/AP-Dro1d/Morphe-Mcp.git
```

### 2. Create a GitHub token

[Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Morphe+MCP&expires_in=30&contents=read). Select your repositories and give **Contents** read access to start. [Add permissions](docs/authentication.md#repository-permissions) only for features you need.

### 3. Paste this into VS Code

Open the Command Palette and choose **MCP: Open User Configuration**. Paste this into an empty `mcp.json`. If you already have servers, merge the new input and `morphe` entry.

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

### 4. Try it

> Use Morphe MCP to tell me my GitHub username and list my repositories.

**Other setups** · [JSON with an outer `mcp` key](examples/mcp-wrapper.json) · [Connect a patch folder](docs/docker.md#connect-a-patch-folder) · [Cursor, Claude Desktop or Codex](docs/clients.md) · [Troubleshooting](docs/docker.md#troubleshooting)
