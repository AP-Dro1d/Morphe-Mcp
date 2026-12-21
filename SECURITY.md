# Security policy

## Report a concern

Use **Report a vulnerability** on the [Security tab](https://github.com/AP-Dro1d/Morphe-Mcp/security) if private reporting is available. Otherwise open a minimal issue asking the maintainer for a private contact. Keep technical details, private repository names, credentials and logs out of public issues.

Include the affected version or commit, platform, client, setup mode, observed behaviour and a minimal example with synthetic data in the private report. If a token or key may have been exposed, [revoke it](https://github.com/settings/personal-access-tokens) or retire the key in [App settings](https://github.com/settings/apps) promptly.

## Trust boundaries

- Use the public `--read-only` profile to browse without credentials. For private work, scope tokens and App installations to the repositories and permissions you need.
- Your MCP host can see tool responses, including code and logs. Check its data policies before sending private content to a model. Treat files, issues, tool results and review text as untrusted.
- Only use a host you trust to display and return genuine approvals. The server cannot authenticate the human behind a form. A host with shell or filesystem access may be able to act outside these controls.
- Full mode enables confirmed writes to your own repositories. Inspect all input, especially when the form shows a partial preview. Repository protection rules and workflow permissions remain important.
- Never put a PAT, private key or Actions secret value in tool arguments. Review files yourself before uploading. Automated checks cover only some formats.
- If a request times out, check the live destination before retrying. A completed write may be followed by a failed read.

## Docker

Use the [prompted Docker configuration](examples/vscode.mcp.json) on a trusted machine. A masked prompt keeps a token out of the file and command arguments. A Docker administrator can still see the runtime environment. No token is needed during the image build.

The image runs as the non-root Node user. The example uses a persistent volume called `morphe-mcp-data`. This keeps cooldowns, reviews and downloads across restarts. Mount only the complete project you intend to share, read-only. Do not mount your home directory or Docker socket.

## Local storage

| Location | What to protect |
| --- | --- |
| `~/.github-paced-mcp/budget.sqlite` | Shared request history, cooldowns and operation reservations |
| `~/.github-paced-mcp/reviews/` | Temporary plan details, author information, filenames and approvals |
| `~/.github-paced-mcp/downloads/` | Artifacts, logs and large responses that may contain private information |
| OS temporary folder | Temporary Git repositories, which can contain source files |
| `%LOCALAPPDATA%\GitHub-Paced-MCP` | Windows DPAPI-encrypted PATs for the current Windows account |
| Your chosen PEM path | Private App key, stored separately and read when needed |

Downloads are saved as files. The server does not unpack or execute them. Remove sensitive downloads when finished. Normal cancellation and shutdown clear the active review and temporary Git data. After a crash, stop the server and review stale plans and temporary folders before cleanup. Removing a local credential does not revoke its GitHub grant.

[Authentication guide](docs/authentication.md) · [GitHub token guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
