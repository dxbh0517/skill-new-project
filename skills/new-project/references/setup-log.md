# Setup log and project record

Every project created by new-project keeps two files in `setup_log.dir`
(default `.project/`), committed with the code unless the profile says
otherwise.

## `.project/setup-log.md`

Append-only Markdown table, written by `scripts/setup-log.sh`:

```
| When (UTC) | Step | Status | What | Undo |
| --- | --- | --- | --- | --- |
| 2026-01-05T10:02Z | G1 | done | created github repo owner/acme-notes (private) | `gh repo delete owner/acme-notes --yes` |
| 2026-01-05T10:09Z | D2 | manual | preview branching switched on in the dashboard | |
```

- **Step ids** are the plan's (`L4`, `G1`, `V7`, `D1`, ...), so a resumed run
  can match them.
- **Status**: `done`, `skipped` (with the reason in What), `failed`,
  `manual` (a person must do or confirm it), `pending`.
- **What** names the resource with its ids (repo slug, project name, store
  name, branch id). Ids are not secrets, but in a public repo they are
  visible; the profile's `setup_log.public_repos: gitignore` keeps the
  folder out of git for public repos.
- **Undo** is the exact command that removes what the step created. Leave it
  empty when the step created nothing (settings changes are undone by
  deleting the resource they belong to).

Never write secret values, connection strings or tokens into either file.

## `.project/project.yaml`

Written by `plan.mjs --record <file>`: the answers and resource names
(tier, stack, repo, hosting project, database and cache names, environments,
profile path). project-doctor reads it to know what the project should have,
instead of guessing from the folder.

## Resume

`setup-log.sh status <dir>` prints the last status of each step. On a
re-run, skip `done` steps after re-running their `done-if` check (state can
drift: a repo may have been deleted by hand). Retry `failed` steps after
fixing the cause. Re-check `manual` steps with the user.

## Teardown

`setup-log.sh teardown <dir>` prints the undo commands of `done` steps,
newest first, and runs nothing. Order matters: remove the data resources and
the hosting project before the repo (the hosting project holds a git
connection). Show the list, warn which items destroy data, and get a yes for
each destructive one. Afterwards remove the registry entry (project-registry)
and the local folder, and drop the local databases
(`dropdb` the main and any `_wt_` databases; workspace-cleanup lists them).
