# Review and release a Morphe project

[Setup](../README.md#connect-a-morphe-project) · [Project tools](../TOOLS.md#morphe-project) · [Permissions](authentication.md#repository-permissions)

Use a complete local checkout of your patch project and your own [Morphe template repository](https://github.com/MorpheApp/morphe-patches-template) with both `dev` and `main`. Configure one project root and destination. Keep the server running during each review. Check your Git author name and email, especially before a public push.

## Review the snapshot

Ask your assistant to do the following.

> Run `morphe_scan`. Show blockers, warnings, exclusions, large files and release settings. Compare the snapshot to `dev` using `morphe_compare`. Use `morphe_files` to inspect every page of changes and inherited files. Explain what changed, which tests ran and what still needs review. Show the repository, removals and workflow changes. Stop before uploading.

The snapshot uses your saved working files, including eligible uncommitted changes. Your checkout, index and commit history stay in place. The server creates temporary Git objects and new commits for the destination. Rescan after any edits.

| Path or file type | What happens |
| --- | --- |
| `patches/` and `extensions/` | Mirrored. Remote-only paths become **deletions**. Investigate every `D` entry before approval. |
| Other remote-only files | Inherited from `dev`. |
| `gradlew` | Made executable with LF endings in the snapshot. |
| Common local settings, keys, caches, APKs, bundles and generated records | Filtered. Inspect skipped files and check for secrets yourself. |
| Git-ignored build inputs | Some may be missing. Check warnings and any intentionally tracked libraries. |
| Files of 100 MiB or more, sparse entries, symlinks, submodules and custom filters | Require manual review. Use a complete supported checkout. |

Use `morphe_files` with `view` set to `selected`, `skipped`, `warnings`, `blocked`, `changes`, `inherited` or `plan`. Follow `nextPage` until it is null. Each page holds up to 100 entries.

## Plan the commits

Run `morphe_plan` after the comparison. Supply factual answers about changes, testing and risk. Match paths to the actual comparison. This example assumes both directories and the remaining documentation changed.

```json
{
  "review": {
    "changes": "Add a theme selector and preserve the selected theme.",
    "testing": "The local build passed. Device tests are pending.",
    "risks": "Verify the settings migration on older devices."
  },
  "stableVersion": "1.5.0",
  "groups": [
    {"message": "feat(ui): add a theme selector", "paths": ["patches/src/main/kotlin/ui/"]},
    {"message": "fix(settings): preserve the theme", "paths": ["extensions/src/main/java/settings/"]},
    {"message": "docs: explain theme options", "paths": ["*"]}
  ]
}
```

A trailing slash selects a directory. A final `["*"]` takes unassigned changes. Inspect the remainder before choosing a message. Assign every changed file exactly once across up to 500 groups. If you omit groups, check the generated headings and correct them before pushing.

The preview estimates a minor bump for `feat` and a patch for `fix`, `perf`, `bump` or `build(Needs bump)`. Ordinary `chore` and `docs` messages do not trigger a release in this estimate. Breaking-change footers, existing prereleases, prior Git history and custom rules can change the real result. Your repository’s workflow runs [semantic-release](https://semantic-release.gitbook.io/semantic-release/). The MCP reads configuration as data and does not build or run your project.

## Approve a development upload

1. Review `morphe_files` with `view: "plan"`. Verify the branch, visibility, author, commits, deletions and workflow edits. Plans expire after **30 minutes**. Replanning replaces the old approval.
2. Request `morphe_push` with the current plan ID. Approve only in a trusted client form. This push can trigger a prerelease. Public pushes expose the files and commit author details immediately.
3. If the server requests local approval, open **`Review-Upload.cmd`** or run `node review.mjs` yourself. Match the plan ID, check all files and type the displayed approval text. Ask for `morphe_push` again with the same ID. The helper only approves `dev` and cannot push.
4. To abandon a plan, call `morphe_cancel`. A refused or used plan cannot be replayed. If the connection fails during a push, inspect the remote branch before making a new plan.

## Test and promote to main

1. Check Actions and test the actual `dev` build. Review device behaviour, signing and release artifacts as appropriate. Fix problems on `dev` and test again.
2. Call `morphe_check_dev`. Review the repository, both branch tips, tested source, workflow URLs and attempts, generated updates, removals and workflow edits. The review lasts **15 minutes**.
3. Resolve any blockers. If `main` has work missing from `dev`, bring it into `dev` and retest. Pending or failed runs block promotion. A release workflow needs a matching result. A project without workflows or runs can show `manualOnly` and relies on your own tests.
4. When you decide testing is complete, give the exact sentence below as a standalone instruction. The assistant can then request `morphe_promote_main` with the review ID, dev SHA and a factual test summary.
5. In the **separate trusted confirmation form**, check the testing box and type the sentence exactly, including capitalization. Quoting it in chat alone cannot authorize the merge.

> We are Done Upload to main branch

The form expires after three minutes. Clients without form support can use the native Windows dialog. On other operating systems, promotion requires a client with MCP form support. There is no approval file for `main`.

The server rechecks repository identity, visibility, branch tips and Actions evidence. It creates a two-parent merge with the approved `dev` file tree and uses a normal Git push. No new local edits enter this merge. Server-side branch protections can reject it. In that case follow your repository’s review policy. Inspect Actions and `list_releases` after the push to confirm publication.

### Generated release commits

If a `dev` tip has no runs, the checker can look behind up to two recognized release metadata commits marked `[skip ci]`. Only specified documentation, patch metadata and a version-only Gradle property change qualify. Compare the returned tested SHA with the actual tip. Source or other build changes require fresh evidence.

### Limits of the review

Approvals cover actions made through this server. A host with shell access, another integration or a GitHub workflow can act separately. Protect important branches [on GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) and review who can change workflows and access secrets.
