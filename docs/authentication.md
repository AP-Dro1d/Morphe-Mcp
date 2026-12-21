# Connect to GitHub

[Quick start](../README.md#quick-start) · [Client profiles](clients.md) · [Release workflow](releases.md)

Choose the smallest grant that covers your work. Anyone with a copy of a token can use its permissions independently of Morphe MCP’s confirmations.

## Docker

The [Docker quick start](../README.md#quick-start) needs just one fine-grained token. Select your own account as resource owner. Docker uses the `GITHUB_PERSONAL_ACCESS_TOKEN` environment variable and asks GitHub for your login before serving remote requests. The rest of this page explains permissions, optional App access and the native Node.js profiles.

## Compact mode

**Public browsing** only needs `node setup.mjs --read-only`. The generated server command ignores inherited project and credential settings. Existing repository filters and lower rate limits still apply.

**Morphe uploads** use [Git](https://git-scm.com/downloads) and [GitHub CLI](https://cli.github.com/). Sign in locally, verify the displayed account and check the author details that will appear on your commits.

```sh
gh auth login --hostname github.com --git-protocol https --web
gh auth status --hostname github.com
git config --get user.name
git config --get user.email
node setup.mjs
```

Enter the project directory and destination. The project tools use GitHub CLI for metadata, Git transport and Actions checks. General browsing still uses public REST access by default. If you want private REST reads without personal account discovery, start `server.mjs` without `--read-only`, set `PACED_GITHUB_TOKEN` in the server’s secret environment and set `PACED_REPOS` to a comma-separated list such as `octocat/patches,octocat/docs`. Include your project target if attached. In this mode, Git and GitHub CLI use their own authentication.

## Personal mode

Use a single fine-grained personal access token (PAT) to discover your repositories, browse private content and upload to one configured project.

1. Choose a [read-only token](https://github.com/settings/personal-access-tokens/new?name=Morphe+MCP&expires_in=30&contents=read) for browsing code or an [upload token](https://github.com/settings/personal-access-tokens/new?name=Morphe+MCP+Uploads&expires_in=30&contents=write&actions=read) for Morphe patches. Both links set a 30-day expiry.
2. Choose your personal account as the resource owner. Pick **Only select repositories**, select the repositories you need and review the [permissions](#repository-permissions).
3. Generate the token. Keep it in your local credential store. Never include it in a command, chat message, screenshot or tracked file.
4. On Windows run **`Setup-Token-Windows.cmd`**. On other systems run `node setup.mjs --owner-token YOUR-LOGIN` and follow the [client instructions](clients.md). Replace `YOUR-LOGIN` with your GitHub username.
5. Omit the project to enable discovery only. To add a project, enter a full checkout and a matching destination such as `YOUR-LOGIN/my-patches`. Remove `PACED_REPOS` from this profile.
6. Restart the client. Call `rate_status` and `list_repositories`. Check the account and a repository you recognise. Personal discovery returns 20 entries per page by default.

<details>
<summary>Account-wide discovery and token lifetime</summary>

Choosing **All repositories** lets a personal token cover current and future repositories for the selected owner. GitHub may offer **No expiration** where policy allows it. Either choice increases the impact of a leaked token, particularly with write access. Prefer an expiry and rotate credentials regularly. GitHub can still revoke access. [Manage or revoke tokens](https://github.com/settings/personal-access-tokens).

The personal modes are designed for your own account. Organization policies, collaborator access, API capabilities and repository rules can limit individual operations. Creating an App is a separate grant.

</details>

## Full mode

This profile exposes 65 GitHub reads and 45 confirmed writes, including searches, review threads, files, workflows and Git objects. **Writes can affect any repository owned by the configured username that the relevant credential can access.** The selected project limits the Morphe workflow only. A blank project leaves general writes enabled.

1. Follow the [personal token steps](#personal-mode). Select the repository permissions needed below. Install Git and GitHub CLI for project operations or `update_ref`. GitHub CLI is also required to set an Actions secret.
2. If you need installation or check tools, [create an App](#optional-github-app). Otherwise leave the App ID blank.
3. On Windows, run **`Setup-Full-Windows.cmd`**. On macOS or Linux run `node setup.mjs --full` in a terminal.
4. Supply the optional App ID and PEM file path, then your optional patch project and repository. Without a project, enter your personal GitHub login. Check the login before continuing.
5. Windows setup asks for the PAT in a hidden prompt. For other platforms, use the generated VS Code password prompt or provide `PACED_GITHUB_TOKEN` through a trusted client secret store.
6. Install the [generated profile](clients.md). Ask for `get_user_login`, then `list_repositories`. With an App configured, try `get_repo_installation_id` on an installed repository. These checks do not publish anything.

Every general write presents a review, which can include a partial preview for large inputs. Review the complete request in your client. Check the owner, repository, branch, workflow effects and any people who may be notified. File updates, branch creation, ref moves, PR merge destinations and job reruns target `dev`. Comments, issues and reviews can affect other conversations. Auto-merge can happen later under GitHub’s rules.

## Repository permissions

Use this as a menu for a fine-grained token. Add only the rows and levels needed for the tools you intend to use. A tool can appear in the client even if GitHub will deny the request.

| Permission | When to grant read | When to grant write |
| --- | --- | --- |
| Metadata | Included by GitHub | — |
| Contents | Private files, branches and commits | Morphe uploads, Git and file writes, merging |
| Actions | Runs, logs, artifacts and `morphe_check_dev` | Rerun jobs |
| Issues | View issues and conversation details | Change issues, labels, assignees and comments |
| Pull requests | Read PRs, reviews and changes | Manage PRs, reviewers, reviews and merges |
| Commit statuses | Read combined commit status | — |
| Workflows | — | Add or edit files in `.github/workflows/` |
| Administration | Certain protected-branch queries where required | — |
| Secrets | — | Set a repository Actions secret |

For a typical Morphe upload start with **Contents read/write** and **Actions read**. Grant **Workflows write** only if the upload changes workflows. Repository-specific checks can require additional access. See [GitHub’s token permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens).

## Optional GitHub App

Your token is enough to browse code or upload patches with the right permissions. To [publish check runs](https://docs.github.com/en/rest/checks/runs), you also need a GitHub App. Morphe uses the App for installation discovery, installed repository searches, `ensure_issue_label` and `get_pr_statuses` too.

[**Create your preconfigured GitHub App**](https://github.com/settings/apps/new?public=false&webhook_active=false&checks=write&issues=write&pull_requests=read&contents=read&statuses=read)

1. Give the App a unique name and enter your repository URL as the **Homepage URL**.
2. Keep webhooks disabled and choose **Only on this account**. Review the permissions below. You can remove permissions for features you won't use.
3. Click **Create GitHub App** and copy the numeric **App ID**. The **Client ID** is a different field.
4. Click **Generate a private key**. Save the downloaded `.pem` file outside your repositories and synced folders. Restrict access to your OS account.
5. Click **Install App**, choose your account and select only the repositories you need.

| App repository permission | Level | Used for |
| --- | --- | --- |
| Checks | Read/write | Read and publish App check runs |
| Issues | Read/write | Create and apply labels as the App |
| Pull requests, Contents, Commit statuses | Read | Batched PR check results |
| Metadata | Read | Installation and repository information |

The App has its own identity and repository access. Keep your personal token for the other tools. Never paste the private key into chat or your configuration.

### Connect the App

- **Docker** — [Add the App ID and mount the key file](docker.md#connect-a-github-app) in your VS Code configuration.
- **Windows without Docker** — Install [Node.js 24 or newer](https://nodejs.org/en/download), [download the ZIP](https://github.com/AP-Dro1d/Morphe-Mcp/archive/refs/heads/main.zip) and extract it. Run **`Setup-Full-Windows.cmd`**. Enter the App ID, the path to your `.pem` file and your project details or GitHub login. Enter the token only in the hidden prompt. [Connect your client](clients.md).
- **macOS or Linux without Docker** — Run `node setup.mjs --full` and follow the [full setup steps](#full-mode).

Restart Morphe MCP and try this with a repository where you installed the App. This checks the connection without writing anything.

> Use get_repo_installation_id for YOUR-LOGIN/YOUR-REPOSITORY.

[GitHub App registration guide](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app) · [Private key management](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps)

## Local credential handling

- **Windows** stores the PAT using DPAPI under `%LOCALAPPDATA%\GitHub-Paced-MCP`. Run the same wizard and type `REPLACE` to rotate it. Press Enter to reuse it. Programs running as your Windows user may be able to access the token.
- **Other platforms** can use `--owner-token LOGIN` with the server-only `PACED_GITHUB_TOKEN` environment variable. A token value never belongs in `args`. Remove old credentials and duplicate profiles after migration.
- **Actions secrets** use `upsert_actions_secret` with a repository and secret name only. Confirm the destination and supply the value in the separate local Windows dialog. For multiline values or another OS, temporarily inject `PACED_SECRET_TARGET` as the exact `OWNER/REPO:NAME` and `PACED_SECRET_INPUT` from the server’s secret store. Remove both and restart afterwards. This can replace a value. There is no read-back tool.

See [SECURITY.md](../SECURITY.md) for revocation, local storage and safe reporting.
