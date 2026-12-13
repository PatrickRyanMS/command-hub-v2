# Command Hub development permissions

This is the small permission layer reused from `PatrickRyanMS/agentic-dev-harness`, plus the
separately approved Babylon command-policy hook below. It does not install that harness's updater,
wrapper catalog, workers, or managed-file policy.

## Source and provenance

The harness's committed source is `setup/agent-permissions.json`. `permissions-config.json` is the
machine-local Copilot output, not a repository file to copy between machines.

This profile follows the single-checkout source at upstream commit
[`293a5a7846921165dfeec64c37dbec79d036e6d3`](https://github.com/PatrickRyanMS/agentic-dev-harness/commit/293a5a7846921165dfeec64c37dbec79d036e6d3).
The source and its consequential changes were inspected through authenticated GitHub commit
history, with the current installer and setup guidance checked through indexed code search.
The full Node-based harness transaction installer is not copied.

Retained mechanics:

- Portable `REPLACE_WITH_YOUR_REPO_GIT_ROOT` source key; exact machine path only in user config.
- A single command-approval block, file-write and memory grants, and no extra directories.
- Deliberate application, backup, replacement of this repository's entry only, other locations
  preserved, and restart to load.
- No raw dependency installation/script approvals, no generic shell approval, no Allow All.

Intentional differences:

- The seven Babylon editor MCP grants are omitted because they are unrelated to this product.
- The standalone Node applier updates only permissions. It does not install global agents, edit
  Git configuration, change authentication, or manage the rest of the harness.
- It applies only from a standard main checkout. Linked worktrees share that permission location;
  run setup from the main checkout rather than letting a worker's source grant permissions.
- Invalid state, linked paths, duplicate root aliases and the old extensionless permissions format
  require explicit recovery; they are never silently discarded.

## What is approved

`setup\agent-permissions.json` is the reviewable permission list: normal Git command families,
`gh issue:*`, `gh project:*`, exact `gh auth status`, `node:*`, npm audit/outdated/view, file writes
and memory. There are no extra directories or MCP server-wide grants; the only MCP grants are the
seven per-tool hub-tools issue tools approved by the operator on 2026-11-13 (docs/34), served by
`scripts\hub-tools-mcp.mjs` and registered in the repository's workspace `.mcp.json`.

Direct `gh api`, `gh pr`, `gh label`, package installs, npm scripts, npx, Python, PowerShell and
shell deletion commands are not included. A future need must be reviewed explicitly rather than
executed through Node just to avoid a prompt. We are not copying nonexistent harness PR wrappers
or claiming PR automation has already been enabled.

**This is an approval profile, not an OS sandbox.** In particular:

- `node:*` can execute arbitrary JavaScript. It is retained from the user's existing trust model.
  Agents must use reviewed named scripts, never inline programs or an execution-policy workaround.
- `git push:*`, `git config:*`, `git branch:*`, `git worktree:*`, `gh issue:*` and `gh project:*`
  can include consequential flags or subcommands. These patterns are not enforced bans on
  force-push, destructive operations, other remotes or other GitHub repositories.
- Native path checks still apply to recognized tool paths, but do not contain every subprocess.
- Work must remain in the approved project scope. Destructive/history/permission changes and
  dependency acquisition still require explicit authorization.

Run each Git command standalone, without chaining, directory prefixes or `git -c`.
For example, `git --no-pager diff` is a different prefix from `git diff`; if that spelling is
needed, approve it explicitly rather than granting generic `git:*`. Do not silently add broad
approvals to work around a mismatch. Permission for a child command does not authorize its parent
or siblings.

The exact command spelling matters. A bare command identifier matches literally; a trailing `:*`
allows the prefix alone or followed by a space and more text. A profile file on disk does not mean
the current session has loaded it.

## Optional command-policy hook

The operator approved importing Babylon's pre-tool command-policy hook on 2026-11-10.
`setup\command-policy-hook.mjs` adapts its decision/JSON transport; the separate registration is
**not installed by the permissions applier**. When loaded, it returns an explicit denial and reason
for rejected requests, rather than asking for an approval. A denial is a blocker to report to the
coordinator, never something to bypass with another tool, script, encoding or shell.

- `web_fetch` is denied because URL approval prompts were rejected.
  `web_search` remains available under its normal permissions. `ask_user` remains available for
  attended forms by default; `--block-ask-user` opts into denying it.
- Built-in `view`, `grep`, `glob`, `edit` and `create` paths must stay inside the checkout
  (operator approval 2026-11-17). Relative paths use the session cwd; real-path checks include
  links and missing descendants. `grep`/`glob` check every `paths` entry, defaulting to cwd.
  Reads only (`view`/`grep`/`glob`) may also use the OS temp directory or
  `~\.copilot\session-state`; writes there are denied. Denials request a repository-relative
  path to prevent mistyped absolute paths from triggering approval prompts. Accepted paths get
  no decision, not a new grant; sessions outside this checkout remain unaffected.
- Shell commands must start in the repository root. The hook permits `node` followed by an existing
  regular `.mjs` file directly in `scripts\`, `scripts\github\`, `setup\` or
  `experiments\copilot-sdk\`, or `services\local-preview\server.mjs`; it also permits
  `node --test` with one or more existing `.mjs`, `.cjs` or `.js` files under `tests\`. Literal
  repository-relative paths only; `.\` and `./` prefixes, quoted executable or matched prefix
  tokens, links, traversal, missing files, Node options and test options are refused. Quoted
  arguments after a matched prefix may not contain shell metacharacters. For Bash and non-Windows
  Node paths, use `/` rather than `\`. Working-directory scope uses real paths, so a link into
  the checkout does not bypass the policy. Restricted tools are denied when cwd is outside the
  checkout, missing, malformed, not a directory or unresolvable.
- The Git families and `gh issue`, `gh project`, and exact `gh auth status` prefixes match
  `setup\agent-permissions.json`. `git -c`, other Git/GitHub commands, npm, npx, PowerShell
  cmdlets, chaining, expansions including `%VAR%` and `$env:`, `--%`, redirection, shell
  metacharacters and commas are denied. Some
  otherwise harmless quoted punctuation is conservatively denied too. Git family arguments are
  not independently authorized by this hook: destructive or consequential operations still need
  the applicable authority.

The directory allowlist is intentionally broader than an explicit file catalog so new named scripts
in these existing development directories work without a policy edit. **Every such script and its
arguments must still be reviewed before use.** This is not an OS sandbox, an immutable policy, or
subprocess containment: agents can edit in-repository scripts and the hook itself, and an allowed
script or Git command can invoke other programs or access other paths. Never use one as a workaround.
The hook cannot prevent prompts for other tools, path grants, enterprise policies or missing
permissions, and it cannot guarantee fail-closed behavior if the CLI does not load it, cannot start
it, or times it out. Only exact tool names `powershell`, `bash`, `web_fetch`, `view`, `grep`, `glob`,
`edit`, `create` and, when opted in, `ask_user` are restricted; other names fall through.
Default `ask_user` is left alone even when cwd
is missing or outside the checkout. Because the registration lives in the user-wide Copilot
configuration, it runs for every session on this machine. Any session whose working directory is
outside this checkout gets no decision at all, so other projects' commands are never blocked
(incident 2026-11-10: the first version denied them and stopped another project's status posting).

The installed CLI documentation returned by `fetch_copilot_cli_documentation` for version 1.0.107
lists `/env` as showing loaded hooks but gives no repository-hook configuration schema or discovery
rules. It does **not** establish whether project-level hook files are supported. We therefore do not
guess a `.github\` registration. The fallback follows Babylon's
`setup\apply-workspace-permissions.ps1`: one `version: 1` command `preToolUse` registration in the
user Copilot `hooks` directory, with `matcher`, `exec`, `args` and `timeoutSec`. This is source
evidence, not a live verification of this CLI's hook discovery or failure semantics.

Review the two setup scripts and test results. Stop Copilot sessions that could change the same
configuration. From the main checkout, an operator can preview, review the printed registration
and `digest`, and then deliberately register using that exact digest:

```powershell
node setup\apply-command-policy.mjs --dry-run
node setup\apply-command-policy.mjs --apply --expected-digest SHA256_FROM_PREVIEW
```

The applier writes only this checkout's dedicated, root-hashed JSON registration under
`COPILOT_HOME\hooks\`, or `.copilot\hooks\` in the user's home if `COPILOT_HOME` is unset.
It points to the in-repository hook and the current Node executable; it does not change permissions
or other projects' registrations. **This is a user-level registration, not a proven project-scoped
hook:** if the CLI loads it in another session, restricted tools there will also be denied when cwd
is outside this checkout or unavailable. Check `/env` and disable this registration when working
elsewhere if needed. `--config-dir DIRECTORY` selects the CLI's actual Copilot home.
To opt into blocking questions, include `--block-ask-user` in both preview and apply. To remove
only this checkout's registration, preview with `--disable --dry-run`, then apply with `--disable`
and that preview's `--expected-digest`. A digest binds the checkout, destination, hook source,
original registration bytes and intended replacement or removal; a changed file, source, options
or destination requires a new preview. Existing registrations must match one of this checkout's
known forms, including the current Node executable, or they are refused as foreign.

Before replacing or disabling an existing registration, the applier exclusively creates a uniquely
named `.bak` beside it, retains the original bytes, and prints its path after successful readback.
An error after backup identifies the retained backup. New registrations need no backup. To restore,
stop Copilot and other writers, inspect the backup and destination, then use an attended file
manager to copy that specific backup over the exact registration JSON path, preserving the backup.
Review the restored entry and restart Copilot; never restore over another checkout's registration.
An existing lock is never reclaimed automatically. The lock coordinates applier invocations only:
a non-locking writer can still race after the final drift check, so stop other writers before apply.
No replacement or removal is reported as successful until the resulting state is read back.

Restart Copilot from this repository, inspect `/env` for the hook, and verify in an attended session
that a denied command and `web_fetch` return errors without permission dialogs while `ask_user`,
`web_search` and a permitted command behave as intended. Until that real startup and behavior check
passes, activation is unverified; stop and report failure rather than relying on the hook.
Changes to its repository source take effect on subsequent invocations, so review them before use.

## Preview and apply

Review the JSON first. Keep Allow All disabled. **Stop Copilot sessions that could update the same
permissions file before applying**; an active CLI can otherwise overwrite an external edit.

From the main Command Hub checkout:

```powershell
node setup\apply-permissions.mjs
```

This previews only this location's replacement and target path; it does not print other projects'
configuration or write anything.

To apply deliberately:

```powershell
node setup\apply-permissions.mjs --apply
```

Then restart Copilot in this checkout. Routine file writes and matching commands will use the saved
approvals. Tool-specific/path/enterprise policies can still require approval; do not bypass them.

The default target is `COPILOT_HOME\permissions-config.json`, or the user's
`.copilot\permissions-config.json` when that variable is unset. If the CLI uses a custom configuration
directory, pass its same directory explicitly using `--config-dir DIRECTORY` to either command.
Do not pass the shared parent of project repositories as an allowed directory.

The applier replaces only this root's tool/directory entry rather than preserving stale extra grants.
It preserves all other locations and top-level data. It writes a unique backup beside the user file,
then a same-directory temporary file and atomic replacement, with source/config drift checks.
Its lock coordinates applier invocations, **not the CLI itself**; a stopped-session boundary is still
required. A backup contains other location names and should remain private, outside Git.

If interrupted with a lock present, verify no applier is running before manual recovery. Preserve the
backup and current config; never delete the whole Copilot configuration or reset other projects.
The applier never deletes the destination before replacement. A failed rename leaves it intact.

## Local verification without changing live permissions

No dependency installation or framework is required:

```powershell
node --test tests\permissions.test.mjs
node --test tests\command-policy-hook.test.mjs
```

Tests create and clean their own fixtures under `tests\.permission-fixtures\`, not the user's home
or system temp directory. They cover the profile boundary, root selection, preserving other projects,
idempotence, backups, malformed source/config, source/config drift, lock conflicts and linked paths.
The product application toolchain remains undecided.
The hook tests exercise matching, shell syntax, transport and registration with fixtures under
`tests\`, never the user's configuration. They do not prove live CLI discovery.
