# Morphe MCP tool reference

[Setup](README.md#quick-start) · [Authentication](docs/authentication.md) · [Morphe releases](docs/releases.md)

Generated from the server schemas by `npm run docs`. Use `tools/list` in a running client for types, enums, nested objects and the tools enabled for that session.

## Compact tools

The 13 public tools work without a token. Compact personal mode adds `list_repositories`. In full mode, use the definitions in [GitHub reads](#github-reads) for `list_commits` and `list_repositories`.

| Tool | Required | Optional | Purpose |
| --- | --- | --- | --- |
| `rate_status` | — | — | Show local budget and cooldown. No GitHub connection. |
| `get_repository` | `repository` | — | Read repository details and default branch. |
| `get_file_contents` | `repository` | `path`, `ref` | Read one UTF-8 file or list a directory. |
| `list_issues` | `repository` | `state`, `page` | List issues (default open). GitHub also returns PRs here. |
| `get_issue` | `repository`, `number` | — | Read one issue by number. |
| `list_pull_requests` | `repository` | `state`, `page` | List pull requests (default open). |
| `get_pull_request` | `repository`, `number` | — | Read one pull request by number. |
| `list_commits` | `repository` | `ref`, `page` | List commits for a branch or ref. |
| `list_branches` | `repository` | `page` | List repository branches. |
| `list_pull_files` | `repository`, `number` | `page` | List changed filenames in a pull request. |
| `list_workflow_runs` | `repository` | `page` | List GitHub Actions runs. |
| `list_releases` | `repository` | `page` | List 20 GitHub releases, including prereleases, tags and published .mpp assets. |
| `morphe_release_preview` | `messages` | `stableVersion` | Estimate release notes and a version bump for standard Morphe commit headers. Offline. Does not run any code. |
| `list_repositories` | — | `page` | List the configured personal account’s public and private repositories, 20 per page. Follow nextPage only when needed. |

## Morphe project

Available when both a folder and destination are configured. Use [the release guide](docs/releases.md) for an example of a grouped plan. Only `morphe_push` and `morphe_promote_main` change the remote repository in this group.

| Tool | Required | Optional | Purpose |
| --- | --- | --- | --- |
| `morphe_scan` | — | — | Take a fresh local snapshot. Inspect workflow, release config, excluded paths and largest files. Invalidates any earlier approval. Never reads outside the configured project paths for source. |
| `morphe_compare` | — | — | Compare the scanned source with the configured GitHub dev branch. One metadata lookup and one shallow Git fetch. No push. |
| `morphe_files` | `view` | `page` | Page through the local snapshot, exclusions, warnings, remote comparison or planned commits. No network. |
| `morphe_plan` | `review` | `groups`, `stableVersion` | Think first. Review the changed paths and answer the three review questions with concise facts. Prepare local Conventional Commits for dev after comparing. Provide meaningful groups, or omit for generic module headings. Assign each changed file once. Review notes and show the destination before asking to push. No GitHub writes. |
| `morphe_push` | `planId` | — | Upload a reviewed plan directly to dev after ordinary approval. This may publish a prerelease. It can never write to main. An unapproved request can show an MCP confirmation form. |
| `morphe_check_dev` | — | — | Read current remote dev and main plus GitHub Actions results. Show exact revisions and blockers to the owner. This only checks readiness. No user approval or push. |
| `morphe_promote_main` | `reviewId`, `devSha`, `testSummary` | — | Only after the owner explicitly requests the stable release following testing. Request a separate human confirmation form. Merge the exact tested remote dev commit to main, keeping all commits. May publish a stable release. Never pass approval text to a tool. |
| `morphe_cancel` | — | — | Discard local snapshot, plan and approval. Does not change GitHub. |

## GitHub reads

Full mode adds 65 GitHub reads and [45 confirmed writes](#github-writes). Pass `repository_full_name` as `OWNER/REPO`. Where the table lists all three repository selectors, supply exactly one of name, numeric ID or URL. Some tools require an [installed GitHub App](docs/authentication.md#optional-github-app).

| Tool | Required | Optional | Purpose |
| --- | --- | --- | --- |
| `check_repo_initialized` | — | `repository_full_name`, `repository_id`, `repository_url` | Check whether this repository has a branch. Supply one repository name, ID or GitHub URL. |
| `check_repository_push_access` | `repository_full_name` | — | Check user push permission and the installed GitHub App’s Contents grant. Branch rules can still block a push. |
| `compare_commits` | `repository_full_name`, `base`, `head` | — | Compare two refs and include per-file statistics. |
| `download_git_tree_archive` | `repository_full_name`, `tree_sha` | `commit_sha` | Download a ZIP at a full immutable Git SHA. A commit SHA can pin a verified root tree. |
| `download_user_content` | `url`, `source_url` | — | Download a GitHub issue or PR attachment without forwarding credentials to media hosts. |
| `download_workflow_artifact` | `repository_full_name`, `artifact_id` | — | Download an Actions ZIP to private local storage. |
| `fetch` | `url` | — | GET an approved GitHub repository resource, raw file, code search or issue search. No private API families. |
| `fetch_blob` | `repository_full_name`, `sha` | `encoding` | Read an immutable Git blob. Binary output is base64. |
| `fetch_commit` | `repository_full_name`, `sha` | — | Return commit metadata, URL and raw diff. |
| `fetch_commit_workflow_runs` | `repository_full_name`, `sha` | `event` | Fetch up to 100 Actions runs at a commit. Event defaults to pull_request. |
| `fetch_file` | `repository_full_name`, `path` | `ref`, `encoding`, `start_line`, `end_line` | Read UTF-8 or base64 repository file content. Optional inclusive lines are 1-based. |
| `fetch_git_blob` | `repository_full_name`, `sha` | `encoding` | Read an immutable Git blob. Binary output is base64. |
| `fetch_issue` | `issue_number` | `repository_full_name`, `repository_id`, `repository_url` | Read an issue and its metadata. Supply one repository name, ID or GitHub URL. |
| `fetch_issue_comments` | `repository_full_name`, `issue_number` | — | Read all pages of top-level conversation comments. |
| `fetch_pr` | `repository_full_name`, `pr_number` | `include_comments` | Read a PR with its diff and optional merged discussion. |
| `fetch_pr_comments` | `repository_full_name`, `pr_number` | — | Combine thread replies, reviews and conversation comments across pages. |
| `fetch_pr_file_patch` | `repository_full_name`, `pr_number`, `path` | — | Read all available changed-file pages. Supply a filename exactly as listed. |
| `fetch_pr_patch` | `repository_full_name`, `pr_number` | — | Read all available changed-file pages. |
| `fetch_workflow_job_logs` | `repository_full_name`, `job_id` | — | Read decoded workflow job logs. |
| `fetch_workflow_job_steps` | `repository_full_name`, `job_id` | — | Read a workflow job’s steps. |
| `fetch_workflow_run_artifacts` | `repository_full_name`, `run_id` | `page`, `per_page` | Get one page of workflow artifacts. |
| `fetch_workflow_run_jobs` | `repository_full_name`, `run_id` | `page`, `per_page` | Get one page of workflow jobs. |
| `get_check_run` | `repository_full_name`, `check_run_id`, `app_id` | — | Read one check only if it belongs to the requested GitHub App. |
| `get_commit_combined_status` | `repository_full_name`, `ref` | — | Read a combined commit status and individual checks. |
| `get_commit_diff` | `repository_full_name`, `sha` | `format` | Read a commit diff or patch. |
| `get_commit_tree_sha` | `repository_full_name`, `sha` | — | Read the immutable root tree SHA of a commit. |
| `get_issue_comment_reactions` | `repository_full_name`, `comment_id` | — | List reactions on a issue comment. |
| `get_latest_check_run` | `repository_full_name`, `ref` | `name`, `app_id` | Read the newest check matching an optional app and name. |
| `get_pr_diff` | `repository_full_name`, `pr_number` | `format` | Read a PR diff or patch. |
| `get_pr_info` | `repository_full_name`, `pr_number` | — | Read PR metadata and revisions. |
| `get_pr_mergeability` | `repository_full_name`, `pr_number` | — | Read current merge readiness and both SHAs. Unknown means pending. |
| `get_pr_reactions` | `repository_full_name`, `pr_number` | — | List reactions on a pr. |
| `get_pr_review_comment_reactions` | `repository_full_name`, `comment_id` | — | List reactions on a pr review comment. |
| `get_pr_statuses` | `repository_full_name`, `pr_numbers` | — | Batch PR checks in caller order using your GitHub App. Incomplete results are never proof of success. |
| `get_profile` | — | — | Read your own GitHub profile. nickname contains the login. |
| `get_repo` | — | `repository_full_name`, `repository_id`, `repository_url` | Read repository metadata. Supply one repository name, ID or GitHub URL. |
| `get_repo_collaborator_permission` | `repository_full_name`, `username` | — | Read one user’s effective repository permission. |
| `get_repo_installation_id` | `repository_full_name` | — | Read your GitHub App installation ID for a repository. |
| `get_repos` | `repositories` | — | Resolve an ordered batch of repository names with optional numeric IDs. |
| `get_user_login` | — | — | Read your authenticated GitHub login. |
| `get_users_recent_prs_in_repo` | `repository_full_name` | `limit`, `include_diff` | Find your latest PRs in a repo. Diff retrieval costs one extra operation per PR. |
| `list_commits` | `repository_full_name` | `page`, `per_page`, `ref`, `path`, `author`, `since`, `until` | Read newest commits for a path or ref. |
| `list_directory` | `repository_full_name` | `path`, `ref` | Read the root or a repository directory. |
| `list_git_tree` | `repository_full_name`, `tree_sha` | — | List a Git tree and report whether GitHub truncated the response. |
| `list_git_tree_recursive` | `repository_full_name`, `tree_sha` | — | List a Git tree and report whether GitHub truncated the response. |
| `list_installations` | — | `page`, `per_page`, `account` | List your GitHub App installations or their account identities. |
| `list_installed_accounts` | — | `page`, `per_page`, `account` | List your GitHub App installations or their account identities. |
| `list_pr_changed_filenames` | `repository_full_name`, `pr_number` | — | Read all available changed-file pages. |
| `list_pull_request_review_threads` | `repository_full_name`, `pr_number` | `after` | Read review threads with resolved state and GraphQL IDs. Follow the cursor for later pages. |
| `list_pull_request_reviews` | `repository_full_name`, `pr_number` | — | Read all review submissions. |
| `list_recent_issues` | — | `top_k`, `filter` | Read recently updated visible issues across repositories. |
| `list_repositories` | — | `page`, `per_page`, `affiliation`, `visibility` | List visible repositories by page. Affiliation defaults to owner for list_repositories. |
| `list_repositories_by_affiliation` | — | `page`, `per_page`, `affiliation`, `visibility` | List visible repositories by page. Affiliation defaults to owner for list_repositories. |
| `list_repositories_by_installation` | `installation_id` | `page`, `per_page` | List repositories available to your selected GitHub App installation. |
| `list_user_org_memberships` | — | `page`, `per_page` | List visible organization or membership data for this account. |
| `list_user_orgs` | — | `page`, `per_page` | List visible organization or membership data for this account. |
| `resolve_ref` | `repository_full_name`, `ref` | — | Resolve a branch, tag or commit and validate a GitHub branch rename within the same repository. |
| `search` | `query` | `repository_full_name`, `org`, `repository_name`, `topn` | Search default-branch code for plain keywords and return matching snippets. |
| `search_branches` | `repository_full_name`, `query` | — | Search repository branch names by substring. |
| `search_commits` | `query` | `repository_full_name`, `org`, `repository_name`, `top_k`, `page`, `per_page` | Search commits. |
| `search_installed_repositories_streaming` | `query` | `repository_full_name`, `org`, `repository_name`, `top_k`, `page`, `per_page`, `installation_id` | Search installed repositories streaming. Search linked installations. Supply installation_id to select one. |
| `search_installed_repositories_v2` | `query` | `repository_full_name`, `org`, `repository_name`, `top_k`, `page`, `per_page`, `installation_id` | Search installed repositories v2. Search linked installations. Supply installation_id to select one. |
| `search_issues` | `query` | `repository_full_name`, `org`, `repository_name`, `top_k`, `page`, `per_page` | Search issues. |
| `search_prs` | `query` | `repository_full_name`, `org`, `repository_name`, `top_k`, `page`, `per_page` | Search prs. |
| `search_repositories` | `query` | `repository_full_name`, `org`, `repository_name`, `top_k`, `page`, `per_page` | Search repositories. |

## GitHub writes

Every write requires human confirmation. The destination must belong to the configured personal account. Development branch updates target `dev`. A write may notify other people or run workflows.

| Tool | Required | Optional | Purpose |
| --- | --- | --- | --- |
| `add_comment_to_issue` | `repository_full_name`, `issue_number`, `body` | — | Comment on an issue or PR conversation. |
| `add_issue_assignees` | `repository_full_name`, `issue_number`, `assignees` | — | Change the assignees of an issue or PR. |
| `add_issue_labels` | `repository_full_name`, `issue_number`, `labels` | — | Add existing labels to this conversation. |
| `add_reaction_to_issue_comment` | `repository_full_name`, `comment_id`, `content` | — | Change a reaction on a issue comment. |
| `add_reaction_to_pr` | `repository_full_name`, `pr_number`, `content` | — | Change a reaction on a pr. |
| `add_reaction_to_pr_review_comment` | `repository_full_name`, `comment_id`, `content` | — | Change a reaction on a pr review comment. |
| `add_review_to_pr` | `repository_full_name`, `pr_number`, `event` | `review`, `commit_id`, `comments` | Submit a review, optionally with inline comments. A review message is required for comments or changes. |
| `convert_pull_request_to_draft` | `repository_full_name`, `pr_number` | — | Transition a pull request between draft and ready for review. |
| `create_blob` | `repository_full_name`, `content` | `encoding` | Create an unreferenced Git blob. |
| `create_branch` | `repository_full_name` | `branch`, `sha`, `base_ref` | Create the dev branch from one SHA or base ref. |
| `create_check_run` | `repository_full_name`, `name`, `head_sha` | `details_url`, `external_id`, `status`, `started_at`, `completed_at`, `conclusion`, `output` | Publish a check using your own GitHub App. Never represent untested work as passing. |
| `create_commit` | `repository_full_name`, `tree_sha`, `parents`, `message` | — | Create a Git commit object without moving any branch. |
| `create_file` | `repository_full_name`, `path`, `message`, `content` | `branch` | create one UTF-8 file on dev. |
| `create_issue` | `repository_full_name`, `title` | `body`, `labels`, `assignees`, `milestone` | Create a repository issue. |
| `create_pull_request` | `repository_full_name`, `title`, `head` | `body`, `base`, `maintainer_can_modify`, `draft` | Open a pull request into dev. Specify the source branch as head. |
| `create_tree` | `repository_full_name`, `tree` | `base_tree` | Create a Git tree. Provide exactly one of sha or content for each entry. |
| `delete_file` | `repository_full_name`, `path`, `message`, `sha` | `branch` | delete one UTF-8 file on dev. sha must be the current file blob SHA. |
| `dismiss_pull_request_review` | `repository_full_name`, `pr_number`, `review_id`, `message` | — | Dismiss a submitted review with an explanation. |
| `enable_auto_merge` | `repository_full_name`, `pr_number`, `expected_head_sha` | `merge_method` | Let GitHub merge this PR into dev after requirements pass. Omit merge_method for queues. This can run later outside the MCP. |
| `ensure_issue_label` | `repository_full_name`, `issue_number`, `label` | `color`, `description` | Create a missing label and apply it as your installed GitHub App. |
| `label_pr` | `repository_full_name`, `pr_number`, `labels` | — | Add existing labels to this conversation. |
| `lock_issue_conversation` | `repository_full_name`, `issue_number` | `lock_reason` | Change issue or PR conversation lock. |
| `mark_pull_request_ready_for_review` | `repository_full_name`, `pr_number` | — | Transition a pull request between draft and ready for review. |
| `merge_pull_request` | `repository_full_name`, `pr_number`, `expected_head_sha` | `merge_method`, `commit_title`, `commit_message` | Merge a reviewed PR into dev at the exact head SHA. Main requires the separate promotion flow. |
| `remove_issue_assignees` | `repository_full_name`, `issue_number`, `assignees` | — | Change the assignees of an issue or PR. |
| `remove_issue_label` | `repository_full_name`, `issue_number`, `label` | — | Remove one label. |
| `remove_pull_request_reviewers` | `repository_full_name`, `pr_number` | `reviewers`, `team_reviewers` | Change reviewer requests for users or teams. |
| `remove_reaction_from_issue_comment` | `repository_full_name`, `comment_id`, `reaction_id` | — | Change a reaction on a issue comment. |
| `remove_reaction_from_pr` | `repository_full_name`, `pr_number`, `reaction_id` | — | Change a reaction on a pr. |
| `remove_reaction_from_pr_review_comment` | `repository_full_name`, `comment_id`, `reaction_id` | — | Change a reaction on a pr review comment. |
| `reply_to_review_comment` | `repository_full_name`, `pr_number`, `comment_id`, `body` | — | Reply to the top-level comment of an inline thread. |
| `request_pull_request_reviewers` | `repository_full_name`, `pr_number` | `reviewers`, `team_reviewers` | Change reviewer requests for users or teams. |
| `rerun_failed_workflow_run_jobs` | `repository_full_name`, `run_id` | — | Re-run the selected development job or failed jobs on dev. Workflows may publish prereleases. |
| `rerun_workflow_job` | `repository_full_name`, `job_id` | — | Re-run the selected development job or failed jobs on dev. Workflows may publish prereleases. |
| `resolve_review_thread` | `repository_full_name`, `pr_number`, `thread_id` | — | Change the resolution of a review thread by GraphQL node ID. |
| `unlock_issue_conversation` | `repository_full_name`, `issue_number` | — | Change issue or PR conversation lock. |
| `unresolve_review_thread` | `repository_full_name`, `pr_number`, `thread_id` | — | Change the resolution of a review thread by GraphQL node ID. |
| `update_check_run` | `repository_full_name`, `check_run_id` | `name`, `details_url`, `external_id`, `status`, `started_at`, `completed_at`, `conclusion`, `output` | Publish a check using your own GitHub App. Never represent untested work as passing. |
| `update_file` | `repository_full_name`, `path`, `message`, `content`, `sha` | `branch` | update one UTF-8 file on dev. sha must be the current file blob SHA. |
| `update_issue` | `repository_full_name`, `issue_number` | `title`, `body`, `labels`, `assignees`, `milestone`, `state`, `state_reason` | Edit an issue, including state, labels, assignees and milestone. |
| `update_issue_comment` | `repository_full_name`, `comment_id`, `body` | — | Edit an existing issues comment. |
| `update_pull_request` | `repository_full_name`, `pr_number` | `title`, `body`, `base`, `maintainer_can_modify`, `state` | Edit PR text, open/closed state or change base to dev. |
| `update_ref` | `repository_full_name`, `sha`, `expected_sha` | `branch` | Fast-forward dev to a Git commit after checking expected_sha during the push. No force. |
| `update_review_comment` | `repository_full_name`, `comment_id`, `body` | — | Edit an existing pulls comment. |
| `upsert_actions_secret` | `repository_full_name`, `secret_name` | — | Store a repository Actions secret through GitHub CLI and a separate local secret prompt. Supply only its name. Never supply a value in MCP or chat. |
