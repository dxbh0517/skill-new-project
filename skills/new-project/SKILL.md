---
name: new-project
description: Start a brand-new project the way the developer's other projects are set up - the right folder and name, a scaffolded app, the git repo on GitHub or GitLab, the hosting project, the database and cache for each environment, and every link between them - from a conventions profile. Prints a full plan of every local and remote action first, asks only for what the profile cannot answer, waits for an explicit yes before creating anything remote, billable, public or DNS-related, then runs the steps in order, verifies each one, records them in a setup log with exact undo commands, and finishes with a doctor check. Use when the user says "start a new project", "create a new app", "scaffold a new repo", "set up a new Next.js app with a database", "spin up a new product", "new client site", or "bootstrap a new project like my others". Not for standardising an existing repo (conventions-sync), checking an existing project (project-doctor), or organising existing folders (project-registry).
---

# New project

Goal: on day one the project already lives in the right folder, has the
right repo settings, deploys through the same gate as every other project,
has isolated data per environment, and is listed in the registry, so it
never needs a clean-up later.

This skill orchestrates. The steps are carried out with the companion
dxbh skills (repo-create, hosting-link, data-provision,
conventions-sync, project-doctor, conventions-profile) and, where installed,
the dxbh skills project-bootstrap, quality-gates, secrets-hygiene,
environment-model, release-flow and project-registry. Each step in the plan
names the skill that owns it; open that skill when you reach the step.

## Ground rules

- **Plan first, always.** Nothing is created until the user has seen the full
  plan. Local steps run after the plan is approved; remote steps need an
  explicit "yes" for their phase; billable, public and DNS items need a "yes"
  each. "Looks good" to the plan is not consent for a billable resource.
- **Idempotent.** Every step has a `done-if` check. Run it first; if it
  passes, record the step as done and move on. Re-running the skill on a
  half-built project resumes; it never creates a second repo, project or
  database.
- **Verify after every step** with the step's `verify` commands, then record
  the result. A step that cannot be verified is recorded as `manual` or
  `failed`, never `done`.
- **No secrets in output or files.** Never print tokens, passwords or
  connection strings. Move values with a 0600 file in a private temp folder
  piped into the CLI, then delete it. Some list commands print secrets (the
  Upstash CLI's `redis list` includes passwords): always filter through `jq`.
- **No production URLs in local files.** Local env files point at local
  services only. Hosting env pulls are scoped to Development, which holds no
  hosted database.
- **Every remote step has a CLI/API command and a dashboard fallback.** When
  only the dashboard can do it, give numbered clicks and a way to verify.

## Workflow

### 1. Load the profile

```bash
node <conventions-profile>/scripts/validate-profile.mjs     # finds $NEW_PROJECT_PROFILE or ~/.config/new-project/profile.yaml
```

No profile: run the **conventions-profile** skill first (detect from the
user's existing repos, interview for the rest, write and validate). Errors
in the profile stop here; warnings are shown to the user.

### 2. Ask only what is missing

Read [references/questions.md](references/questions.md). Usually: name,
tier (and client for client work), one-line purpose, stack, and whether it
needs a database, cache, auth, email or payments. Visibility, licence,
region, environments and everything else come from the profile's tier;
offer them as defaults, do not ask.

### 3. Print the plan

```bash
node <this skill>/scripts/plan.mjs --name <name> --tier <tier> --stack <preset> \
  --purpose "<one line>" [--db] [--cache] [--auth better-auth] [--client <c>] [--domain <host>]
```

It prints the resources, then phases 0-6 with, per step: `done-if`, `run`,
`verify`, `manual` fallback, `undo`, the owning skill, and flags
(REMOTE, BILLABLE, PUBLIC, DNS, MANUAL). Show it to the user in full
(`--format md` for chat). Run phase 0 (preflight, read-only) now and
report its result with the plan: missing tools, logins, wrong scope, or a
name that already exists anywhere. If the name exists, say whether this is
a resume (the setup log is there) or a clash (pick another name).

Then ask for approval of the plan as a whole, and list the items that will
need their own yes later.

### 4. Run phase by phase

For each step: `done-if` → skip if done; else `run` → `verify` → record:

```bash
bash <this skill>/scripts/setup-log.sh init <dir> <name>       # once, step L12
bash <this skill>/scripts/setup-log.sh record <dir> <step> done "<what, with names/ids>" "<undo command>"
bash <this skill>/scripts/setup-log.sh status <dir>            # resume: what is already done
```

Phase order and why:

1. **Local** (L*): scaffold, base files, templates, task contract, database
   layer, first `setup` (own local database, hooks, `.env.local`), checks,
   first commit, local doctor. All reversible with `rm -rf` until the push.
2. **Git host** (G*): create the repo empty, apply settings, push, first CI
   run. CI must have run once before the hosting gate can name its check.
3. **Hosting** (V*): create, link, settings, git connection, protection,
   staging environment, per-environment secrets. No production deploy yet.
4. **Data** (D*, C*): production database and cache, isolation for previews
   and staging, guard for laptops. Before the first deploy so the first
   build already has the right variables.
5. **Gate and first deploy** (H*): deployment check, rollout settings, then
   the push that deploys; prove that a PR preview gets its own data.
6. **Record** (R*): homepage, registry entry (**project-registry** owns the
   format), worktree setup command, full doctor.

Stop at the first failed verify. Explain what failed, what state things are
in, and the options (fix and retry the step, or undo the steps so far using
the setup log).

### 5. Finish

Run **project-doctor** in full. Report: what was created (with links), what
is pending and why (dashboard-only steps, DNS waiting), and where the setup
log is. Commit the setup log (`setup_log.commit` in the profile).

## Teardown

```bash
bash <this skill>/scripts/setup-log.sh teardown <dir>
```

prints every recorded undo command, newest first. It runs nothing. Before
running any of them, show the list and get a yes per destructive item;
deleting a database or repo is irreversible once real data or users exist.
Details and the record format: [references/setup-log.md](references/setup-log.md).

## Hand-offs

Profile: **conventions-profile**. Repo: **repo-create**. Hosting:
**hosting-link**. Data: **data-provision**. Templates and drift:
**conventions-sync**. Verification: **project-doctor**. Concepts these
build on (if installed): environment-model, project-bootstrap,
quality-gates, secrets-hygiene, release-flow, project-registry. After day
one, **ship** (if installed) takes each change through PR and deploy.
