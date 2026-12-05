# What to ask, and what not to

Ask in one message, with the profile's defaults filled in, so the user can
answer "yes" or change one line. Never ask for something the profile already
answers unless the user signals an exception.

## Always needed

| Question | Why | Default |
| --- | --- | --- |
| Name | folder, repo, hosting project, database and cache names derive from it | none; check it against `naming.pattern` and `naming.reserved` and for clashes (plan phase 0) |
| Tier | decides folder, visibility, licence, environments (staging or not), topics | `paths.default_tier` |
| Client (client tier only) | folder `clients/<client>/`, topic `client-<client>` | none |
| One-line purpose | repo description, README first line, registry | none |
| Stack | scaffold command, hosting framework preset | `stacks.default` |

## Ask only when the stack is a web app or API

| Question | Effect |
| --- | --- |
| Database? | data-provision D* steps, ORM step L7, migrate-on-deploy L8 |
| Cache / rate limiting / queues? | C* steps, cache client with key prefix |
| Auth? (which library) | per-environment auth secrets (V8), callback URLs per environment |
| Email? | sandbox/test sender for preview and staging, mail catcher locally (environment-model's side-effects reference) |
| Payments? | test-mode keys everywhere except production; webhooks per environment |
| Domain now or later? | DNS is its own confirmation; "later" is a fine answer |

## Defaults to show, not ask

Visibility and licence (from the tier), default branch, merge settings,
region, environments, hosting team, database provisioning route, templates.
If the user wants an exception (a public product, a client repo under a
client's GitHub org), record it as a plan flag (`--visibility public`) and
note it in the setup log.

## Built-in stack presets

`nextjs`, `vite-react`, `astro`, `sveltekit`, `nuxt`, `hono`, `fastapi`
(uv), `go`, `rust`, `library` (package manager `init`), `empty`. The profile
can override any of them or add new ones under `stacks.presets.<name>.scaffold`.
Scaffold commands are the frameworks' own CLIs with flags that skip prompts,
git init and install (git and install happen in later steps, so hooks and
the lockfile come out right). Commands per stack and package manager:
repo-create's references/scaffolds.md.

## Monorepos

If the new project is an app inside an existing monorepo, this skill is the
wrong entry point for the repo part: skip phase 2, pass `--root-dir
apps/<name>` so the hosting project builds only that folder, and give each
app its own database name.
