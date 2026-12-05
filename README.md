# skill-new-project

Start a project right on day one: folder, repo, hosting, data and links, from your profile.

Part of [dxbh-skills](https://github.com/dxbh0517/dxbh-skills). Browse all skills at
[skills.dxbh.dev](https://skills.dxbh.dev).

## What it does

Start a brand-new project the way the developer's other projects are set up - the right folder and name, a scaffolded app, the git repo on GitHub or GitLab, the hosting project, the database and cache for each environment, and every link between them - from a conventions profile. Prints a full plan of every local and remote action first, asks only for what the profile cannot answer, waits for an explicit yes before creating anything remote, billable, public or DNS-related, then runs the steps in order, verifies each one, records them in a setup log with exact undo commands, and finishes with a doctor check.

Goal: on day one the project already lives in the right folder, has the right repo settings, deploys through the same gate as every other project, has isolated data per environment, and is listed in the registry, so it never needs a clean-up later.

## Install

```sh
# 1. skills CLI
npx skills add dxbh0517/skill-new-project

# 2. hub installer
git clone https://github.com/dxbh0517/dxbh-skills && ./dxbh-skills/install.sh new-project

# 3./4. manual: clone and symlink into your harness's skills folder
git clone https://github.com/dxbh0517/skill-new-project
ln -s "$PWD/skill-new-project/skills/new-project" ~/.claude/skills/new-project   # Claude Code
# or ~/.agents/skills/new-project, ~/.cursor/skills/new-project, ~/.codex/skills/new-project
```

## Triggers

Use when the user says "start a new project", "create a new app", "scaffold a new repo", "set up a new Next.js app with a database", "spin up a new product", "new client site", or "bootstrap a new project like my others".

Not for standardising an existing repo (conventions-sync), checking an existing project (project-doctor), or organising existing folders (project-registry).

Works alongside [repo-create](https://skills.dxbh.dev/skills/repo-create), [hosting-link](https://skills.dxbh.dev/skills/hosting-link), [data-provision](https://skills.dxbh.dev/skills/data-provision), [conventions-sync](https://skills.dxbh.dev/skills/conventions-sync), [project-doctor](https://skills.dxbh.dev/skills/project-doctor), [conventions-profile](https://skills.dxbh.dev/skills/conventions-profile), [project-registry](https://skills.dxbh.dev/skills/project-registry), [environment-model](https://skills.dxbh.dev/skills/environment-model), [ship](https://skills.dxbh.dev/skills/ship) if installed; it does not need them.

## Requirements

- `git`
- `node>=20`
- `bash`
- `gh or glab`
- `hosting CLI (optional)`
- Harnesses: Claude Code, Codex, Cursor, T3 Code.

## Privacy

The plan and the setup log (`.project/setup-log.md`) record what was created and how to undo it, never secret values. Every remote, billable or public step waits for your explicit yes.

## Development

```sh
python3 tools/check_skill.py
bash tests/run.sh
```

## License

MIT
