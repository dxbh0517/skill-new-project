#!/usr/bin/env node
// plan.mjs: turn a conventions profile + a few answers into the ordered list of
// every local and remote action for a new project. Prints only; runs nothing.
//
// Usage:
//   node plan.mjs --name <name> [--tier <tier>] [--client <c>] [--stack <preset>]
//                 [--purpose "<one line>"] [--visibility private|public]
//                 [--db|--no-db] [--cache|--no-cache] [--auth <lib>] [--email] [--payments]
//                 [--domain <host>] [--root-dir <subdir>] [--profile <file>]
//                 [--answers <answers.yaml>] [--code-root <dir>]
//                 [--format text|md|json] [--record <file>]
//   --record <file>  also write the answers + resource names as YAML (for .project/project.yaml)
// Exit: 0 plan printed, 1 invalid answers, 2 no profile.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findProfile, loadProfile, parseYaml, fill, get, nameVars } from "./profile-lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS = path.resolve(HERE, "..", "..");

// ---------- args ----------
const argv = process.argv.slice(2);
if (argv.includes("-h") || argv.includes("--help")) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 15).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(0);
}
const A = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith("--")) continue;
  const key = a.slice(2);
  if (key.startsWith("no-")) { A[key.slice(3)] = false; continue; }
  const next = argv[i + 1];
  if (next === undefined || next.startsWith("--")) A[key] = true;
  else { A[key] = next; i++; }
}
if (A.answers) Object.assign(A, parseYaml(fs.readFileSync(A.answers, "utf8")), Object.fromEntries(Object.entries(A).filter(([k]) => k !== "answers")));

const found = findProfile(A.profile);
if (!found) {
  console.error("plan: no profile. Create one with the conventions-profile skill, or pass --profile <file>.");
  process.exit(2);
}
const P = loadProfile(found.path);
const fmt = A.format || "text";

// ---------- answers ----------
const problems = [];
const name = A.name;
if (!name) problems.push("--name is required");
const pattern = new RegExp(get(P, "naming.pattern", "^[a-z][a-z0-9-]+$"));
if (name && !pattern.test(name)) problems.push(`name "${name}" does not match naming.pattern ${get(P, "naming.pattern")}`);
if (name && get(P, "naming.reserved", []).includes(name)) problems.push(`name "${name}" is reserved`);
const tier = A.tier || get(P, "paths.default_tier");
const T = get(P, `paths.tiers.${tier}`);
if (!T) problems.push(`unknown tier "${tier}" (profile has: ${Object.keys(get(P, "paths.tiers", {})).join(", ")})`);
const client = A.client || "";
if (T && /\{client\}/.test(T.dir) && !client) problems.push(`tier ${tier} needs --client`);
if (problems.length) { for (const m of problems) console.error(`plan: ${m}`); process.exit(1); }

const owner = get(P, "git.owner");
const vars = nameVars(name, { tier, client, owner });
const folder = fill(get(P, "naming.folder", "{name}"), vars);
const repo = fill(get(P, "naming.repo", "{name}"), vars);
const hostingProject = fill(get(P, "naming.hosting_project", "{name}"), vars);
const dbName = fill(get(P, "naming.database", "{name}"), vars);
const cacheName = fill(get(P, "naming.cache", "{name}"), vars);
const codeRoot = A["code-root"] || get(P, "paths.code_root");
const tierDir = fill(T.dir, vars);
const parent = `${codeRoot.replace(/\/$/, "")}/${tierDir}`;
const dir = `${parent}/${folder}`;
Object.assign(vars, { dir, repo });
const envs = T.environments || ["local", "preview", "production"];
const hasStaging = envs.includes("staging");
const deploys = envs.some((e) => e !== "local");
const visibility = A.visibility || T.visibility || "private";
const isPublic = visibility === "public";
const license = T.license || get(P, "license.default", "MIT");
const topics = (T.topics || []).map((t) => fill(t, vars));
const stack = A.stack || get(P, "stacks.default", "empty");
const purpose = typeof A.purpose === "string" ? A.purpose : `${name}`;
const branch = get(P, "git.default_branch", "main");
const gitHost = get(P, "git.host", "github");
const gitPlan = get(P, "git.plan", "free");
const pm = get(P, "toolchain.package_manager", "pnpm");
const runner = get(P, "toolchain.task_runner", "scripts");
const hooks = get(P, "toolchain.hooks", "none");
const host = deploys ? get(P, "hosting.provider", "none") : "none";
const scope = get(P, "hosting.scope", "");
const hf = (f) => get(P, `hosting.features.${f}`) === true;
const dbProvider = get(P, "database.provider", "none");
const cacheProvider = get(P, "cache.provider", "none");
const STACKS = builtinStacks();
const S = { ...(STACKS[stack] || {}), ...(get(P, `stacks.presets.${stack}`) || {}) };
if (!S.scaffold) { console.error(`plan: unknown stack "${stack}" (built-in: ${Object.keys(STACKS).join(", ")}; or add stacks.presets.${stack}.scaffold to the profile)`); process.exit(1); }
const wantsDb = A.db !== undefined ? A.db !== false : dbProvider !== "none" && S.web !== false && deploys;
const wantsCache = A.cache !== undefined ? A.cache !== false : false;
const useDb = wantsDb && dbProvider !== "none";
const useCache = wantsCache && cacheProvider !== "none";
const orm = useDb ? get(P, "stacks.orm", "none") : "none";
const rootDir = A["root-dir"] || "";
const domain = typeof A.domain === "string" ? A.domain : fill(get(P, "hosting.domains.production", ""), vars);
const stagingDomain = hasStaging ? fill(get(P, "hosting.domains.staging", ""), vars) : "";
const ghRepo = `${owner}/${repo}`;
const sc = scope ? ` --scope ${scope}` : "";
const ls = get(P, "local_services", {});
const migrateEnvs = get(P, "environments.migrate_on_deploy", ["production"]).filter((e) => envs.includes(e));

// A companion skill is found next to this one, in an agent skills folder, or in
// the dxbh-skills installer's checkout folder; otherwise it is named only.
const skillRoots = (n) => [
  path.join(SKILLS, n),
  ...[".agents/skills", ".claude/skills", ".codex/skills", ".cursor/skills"].map((d) => path.join(process.env.HOME || "", d, n)),
  path.join(process.env.DXBH_SKILLS_HOME || path.join(process.env.HOME || "", ".local/share/dxbh-skills"), `skill-${n}`, "skills", n),
];
const skill = (n) => skillRoots(n).find((d) => fs.existsSync(path.join(d, "SKILL.md"))) || `<${n} skill>`;
const pmx = { pnpm: "pnpm dlx", npm: "npx --yes", bun: "bunx", yarn: "yarn dlx" }[pm] || "npx --yes";
const pmCreate = { pnpm: "pnpm create", npm: "npm create --yes", bun: "bun create", yarn: "yarn create" }[pm] || "npm create --yes";
const pmRun = { pnpm: "pnpm", npm: "npm run", bun: "bun run", yarn: "yarn", uv: "uv run", poetry: "poetry run", cargo: "cargo", go: "go" }[pm] || pm;
const pmExec = { pnpm: "pnpm exec", npm: "npx", bun: "bunx", yarn: "yarn" }[pm] || "npx";
const pmAdd = { pnpm: "pnpm add", npm: "npm install", bun: "bun add", yarn: "yarn add", uv: "uv add" }[pm] || `${pm} add`;
const task = (t) => ({ mise: `mise run ${t}`, just: `just ${t}`, make: `make ${t}` }[runner] || `${pmRun} ${t}`);
const tmpfile = "umask 077; t=$(mktemp -d)";

// ---------- step model ----------
const phases = [];
let cur;
const phase = (id, title, gate) => { cur = { id, title, gate, steps: [] }; phases.push(cur); };
const step = (s) => cur.steps.push({ flags: [], run: [], verify: [], ...s });

// ---------- phase 0: preflight (read-only) ----------
phase("0", "Preflight (read-only; safe to run now)", "none");
const tools = new Set(["git"]);
if (["pnpm", "npm", "bun", "yarn"].includes(pm)) { tools.add("node"); tools.add(pm); }
else tools.add(pm === "poetry" ? "poetry" : pm);
if (runner !== "scripts") tools.add(runner);
if (hooks !== "none") tools.add(hooks === "pre-commit" ? "pre-commit" : hooks);
if (get(P, "toolchain.secret_scanner", "none") !== "none") tools.add(get(P, "toolchain.secret_scanner"));
if (gitHost === "github") tools.add("gh"); else tools.add("glab");
if (host !== "none") tools.add({ vercel: "vercel", netlify: "netlify", cloudflare: "wrangler", fly: "flyctl", render: "render" }[host]);
if (useDb && ls.compose_file) tools.add("docker");
if (useCache && cacheProvider === "upstash" && get(P, "cache.provisioning") === "direct") tools.add("upstash");
tools.add("jq");
step({ id: "P1", title: "Profile is valid", run: [`node ${skill("conventions-profile")}/scripts/validate-profile.mjs ${found.path}`], verify: ["exit 0"] });
step({ id: "P2", title: "Tools installed", run: [`for t in ${[...tools].join(" ")}; do command -v "$t" >/dev/null || echo "missing: $t"; done`], verify: ["no 'missing:' lines"] });
const auth = [gitHost === "github" ? "gh auth status" : "glab auth status"];
if (host === "vercel") auth.push(`vercel whoami && vercel teams ls | grep -w ${scope}`);
if (host === "netlify") auth.push("netlify status");
if (host === "cloudflare") auth.push("wrangler whoami");
if (host === "fly") auth.push("flyctl auth whoami");
if (useCache && cacheProvider === "upstash" && get(P, "cache.provisioning") === "direct") auth.push("upstash redis list | jq -r '.[].database_name' >/dev/null   # raw output contains passwords: always filter through jq");
step({ id: "P3", title: "Logged in to every provider, in the right account/scope", run: auth, verify: ["each command exits 0; the scope line is printed"] });
const free = [`test ! -e ${dir} || echo "EXISTS locally: resume from the setup log in ${dir}/${get(P, "setup_log.dir", ".project")}"`];
free.push(gitHost === "github" ? `gh repo view ${ghRepo} --json name >/dev/null 2>&1 && echo "EXISTS on GitHub"` : `glab repo view ${ghRepo} >/dev/null 2>&1 && echo "EXISTS on GitLab"`);
if (host === "vercel") free.push(`vercel project inspect ${hostingProject}${sc} >/dev/null 2>&1 && echo "EXISTS on Vercel"`);
if (useDb && host === "vercel" && get(P, "database.provisioning") === "marketplace") free.push(`vercel api /v1/storage/stores${sc} | jq -r '.stores[].name' | grep -qx ${dbName} && echo "store EXISTS"`);
if (useCache && cacheProvider === "upstash" && get(P, "cache.provisioning") === "direct") free.push(`upstash redis list | jq -r '.[].database_name' | grep -qx ${cacheName} && echo "cache EXISTS"`);
step({ id: "P4", title: "Name is free everywhere (or this is a resume)", run: free, verify: ["no EXISTS lines; if any appear, this is a resume: read the setup log and skip steps already recorded as done"] });
if (useDb && ls.compose_file) step({ id: "P5", title: "Shared local services are up", run: [`docker compose -f ${ls.compose_file} up -d --wait`, `docker compose -p ${ls.compose_project} ps --format '{{.Service}} {{.Health}}'`], verify: ["postgres healthy" + (useCache ? ", redis healthy" : "")] });

// ---------- phase 1: local ----------
phase("1", `Local repository at ${dir} (no remote effects)`, "plan approval");
step({ id: "L1", title: `Create ${parent}`, skill: "repo-create", check: `test -d ${parent}`, run: [`mkdir -p ${parent}`], verify: [`test -d ${parent}`] });
step({ id: "L2", title: `Scaffold ${stack} with its official CLI (non-interactive)`, skill: "repo-create", check: `test -e ${dir}`, run: [`cd ${parent} && ${fill(S.scaffold, { ...vars, dir: folder, pmx, create: pmCreate, pm })}`], verify: [S.verify ? `test -f ${dir}/${S.verify}` : `test -d ${dir}`, "record the resolved generator version in the setup log"], undo: `rm -rf ${dir}   # only while nothing was pushed`, manual: "run the framework's create command interactively with the same choices" });
step({ id: "L3", title: `git init on ${branch}`, skill: "repo-create", check: `git -C ${dir} rev-parse --git-dir`, run: [`git -C ${dir} init -b ${branch}`], verify: [`git -C ${dir} symbolic-ref --short HEAD   # ${branch}`] });
const base = [".editorconfig", ".gitignore (adds .env*.local, .vercel, .project/tmp)", `README.md with a Development section`];
if (!["proprietary", "none"].includes(license)) base.push(`LICENSE (${license}, ${get(P, "license.holder", get(P, "owner.display_name", ""))})`);
if (license === "proprietary") base.push('package metadata: "private": true, "license": "UNLICENSED"; README states "All rights reserved"');
if (get(P, "git.pr_template")) base.push(gitHost === "github" ? ".github/pull_request_template.md" : ".gitlab/merge_request_templates/Default.md");
if (get(P, "git.issue_templates")) base.push(".github/ISSUE_TEMPLATE/ (bug, feature)");
if (get(P, "git.codeowners")) base.push(`.github/CODEOWNERS (* @${owner})`);
if (get(P, "git.dependency_updates") === "dependabot") base.push(".github/dependabot.yml");
step({ id: "L4", title: "Base files", skill: "repo-create", run: [`copy and fill from ${skill("repo-create")}/assets: ${base.join("; ")}`], verify: [`grep -q '^## Development' ${dir}/README.md`, `git -C ${dir} check-ignore -q .env.local`] });
const syncCmd = get(P, "templates.sync_command") ? fill(get(P, "templates.sync_command"), { ...vars, repo: dir }) + " --write" : `node ${skill("conventions-sync")}/scripts/sync-templates.mjs ${dir} --write`;
step({ id: "L5", title: `Apply profile templates (${(get(P, "templates.files", []) || []).map((f) => f.dest).join(", ")})`, skill: "conventions-sync", run: [syncCmd], verify: [`node ${skill("conventions-sync")}/scripts/sync-templates.mjs ${dir}   # exit 0 = no drift`] });
const contract = ["setup", "dev", "check", "lint", "typecheck", "test:unit", "test:int", "test:e2e"].concat(useDb ? ["db:migrate", "db:deploy", "db:seed", "db:reset", "db:check"] : []);
step({ id: "L6", title: "Task contract and dev dependencies", skill: "conventions-sync", run: [`add the scripts ${contract.join(", ")} (honest stubs where nothing exists yet; see project-bootstrap's contract)`, stack === "nextjs" ? `typecheck = "next typegen && tsc --noEmit" (route types such as LayoutProps exist only after typegen)` : null, S.devDeps ? `cd ${dir} && ${pmAdd} -D ${S.devDeps}` : null].filter(Boolean), verify: [`each contract name resolves: ${task("check")} runs`] });
if (useDb) {
  const ormSteps = { prisma: [`V=$(npm view prisma@7 version --json | node -p 'String(JSON.parse(require("fs").readFileSync(0))).split(",").pop()') && cd ${dir} && ${pmAdd} @prisma/client@$V @prisma/adapter-pg@$V pg && ${pmAdd} -D prisma@$V tsx dotenv   # same exact version for all three; prisma's latest tag can be a pre-release`, `cd ${dir} && ${pmExec} prisma init --datasource-provider postgresql   # then prisma.config.ts reads .env.local, url via process.env (see data-provision references/postgres.md)`, "db scripts run scripts/guard-db.ts first; db:check uses a shadow database (uncomment SHADOW_DATABASE_URL= in .env.example)"], drizzle: [`cd ${dir} && ${pmAdd} drizzle-orm pg && ${pmAdd} -D drizzle-kit tsx`, "drizzle.config.ts reads DATABASE_URL; db:check = drizzle-kit check"], sqlalchemy: [`cd ${dir} && uv add sqlalchemy alembic psycopg[binary] && uv run alembic init migrations`], none: ["no ORM: plain SQL migrations folder + a migrate script"] }[orm] || [];
  step({ id: "L7", title: `Database layer (${orm}) wired to the local service, never a hosted URL`, skill: "data-provision", run: ormSteps, verify: [`grep -q guard-db ${dir}/package.json || echo "guard not wired"`] });
  if (host !== "none" && migrateEnvs.length) step({ id: "L8", title: `Migrate on deploy for ${migrateEnvs.join(", ")} only`, skill: "data-provision", run: [`copy release-flow's assets/migrate-on-deploy.mjs to ${dir}/scripts/ and set the host build hook (Vercel: "vercel-build": "node scripts/migrate-on-deploy.mjs && ${pmRun} build")`, "previews skip unless MIGRATE_ON_PREVIEW=1 (set only after branch-per-preview is verified, step D7)"], verify: [`node ${dir}/scripts/migrate-on-deploy.mjs   # locally prints "skipping"`] });
}
if (useCache) step({ id: "L9", title: "Cache client with an environment key prefix", skill: "data-provision", run: [cacheProvider === "upstash" ? `cd ${dir} && ${pmAdd} @upstash/redis` : `cd ${dir} && ${pmAdd} ioredis`, `src/lib/cache.ts prefixes every key with CACHE_PREFIX (${fill(get(P, "cache.key_prefix", "{name}:{env}:"), { ...vars, env: "<env>" })}; previews add the branch) and sets TTLs on preview keys`], verify: ["unit test: keys carry the prefix"] });
const setupRun = runner === "mise" ? [`cd ${dir} && mise trust && ${task("setup")}`] : [`cd ${dir} && ${task("setup")}`];
step({ id: "L10", title: "First setup: install, hooks, own local database, .env.local, migrate, seed", skill: "conventions-sync", run: setupRun, verify: [`node ${skill("project-doctor")}/scripts/doctor.mjs ${dir} --local-only --only hooks,env,localdb`], note: ls.scripts?.ensure_db ? `local database via ${ls.scripts.ensure_db} on ${ls.postgres?.host}:${ls.postgres?.port}` : "local database via project-bootstrap's ensure-db.sh" });
step({ id: "L11", title: "Checks pass locally", run: [`cd ${dir} && ${task("check")}`], verify: ["exit 0"] });
step({ id: "L12", title: "Setup log and project record", skill: "new-project", check: `test -f ${dir}/${get(P, "setup_log.dir", ".project")}/setup-log.md`, run: [`bash ${skill("new-project")}/scripts/setup-log.sh init ${dir} ${name}`, `node ${skill("new-project")}/scripts/plan.mjs <same answers> --record ${dir}/${get(P, "setup_log.dir", ".project")}/project.yaml`], verify: [`bash ${skill("new-project")}/scripts/setup-log.sh status ${dir}`] });
step({ id: "L13", title: "First commit (hooks run)", skill: "repo-create", check: `git -C ${dir} rev-parse --verify HEAD`, run: [`git -C ${dir} add -A && git -C ${dir} commit -m "${fill(get(P, "git.first_commit_message", "chore: initial commit"), vars)}"`], verify: [`git -C ${dir} log --oneline -1`, `git -C ${dir} ls-files | grep -E '(^|/)\\.env($|\\.local)' && echo "env file committed!"`] });
step({ id: "L14", title: "Doctor, local checks", skill: "project-doctor", run: [`node ${skill("project-doctor")}/scripts/doctor.mjs ${dir} --local-only`], verify: ["no FAIL lines"] });

// ---------- phase 2: git host ----------
phase("2", `${gitHost === "github" ? "GitHub" : "GitLab"} repository ${ghRepo} (${visibility})`, "explicit yes");
if (gitHost === "github") {
  step({ id: "G1", title: `Create ${visibility} repo`, skill: "repo-create", flags: ["remote", ...(isPublic ? ["public"] : [])], check: `gh repo view ${ghRepo} --json name`, run: [`gh repo create ${ghRepo} --${visibility} --description "${purpose.replace(/"/g, "'")}" --disable-wiki`], verify: [`gh repo view ${ghRepo} --json visibility,isEmpty --jq '.visibility + " empty=" + (.isEmpty|tostring)'`], undo: `gh repo delete ${ghRepo} --yes   # needs: gh auth refresh -s delete_repo`, manual: `github.com/new: owner ${owner}, name ${repo}, ${visibility}, no README/licence/.gitignore` });
  const edit = [`gh repo edit ${ghRepo} --enable-squash-merge --enable-merge-commit=false --enable-rebase-merge=false${get(P, "git.merge.delete_branch_on_merge", true) ? " --delete-branch-on-merge" : ""} --enable-projects=false${topics.map((t) => ` --add-topic ${t}`).join("")}`];
  if (get(P, "git.merge.squash_title") === "pr_title") edit.push(`gh api -X PATCH repos/${ghRepo} -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY --silent`);
  step({ id: "G2", title: `Merge settings (squash only, delete head branches) and topics ${topics.join(", ")}`, skill: "repo-create", flags: ["remote"], run: edit, verify: [`gh repo view ${ghRepo} --json squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed,deleteBranchOnMerge,repositoryTopics`], manual: "Settings > General > Pull Requests; About (gear) > Topics" });
  if (get(P, "git.security_updates")) step({ id: "G3", title: "Vulnerability alerts and automated security fixes", skill: "repo-create", flags: ["remote"], run: [`gh api -X PUT repos/${ghRepo}/vulnerability-alerts --silent`, `gh api -X PUT repos/${ghRepo}/automated-security-fixes --silent`], verify: [`gh api repos/${ghRepo}/automated-security-fixes --jq .enabled   # true`], manual: "Settings > Code security > Dependabot alerts + security updates: Enable" });
  step({ id: "G4", title: `Add origin and push ${branch}`, skill: "repo-create", flags: ["remote"], check: `git -C ${dir} ls-remote --exit-code origin ${branch}`, run: [`git -C ${dir} remote get-url origin 2>/dev/null || git -C ${dir} remote add origin git@github.com:${ghRepo}.git`, `git -C ${dir} push -u origin ${branch}`], verify: [`test "$(git -C ${dir} ls-remote origin ${branch} | cut -f1)" = "$(git -C ${dir} rev-parse HEAD)"`, `gh repo view ${ghRepo} --json defaultBranchRef --jq .defaultBranchRef.name   # ${branch}`] });
  if (get(P, "git.dependency_updates") === "renovate") step({ id: "G5", title: "Give the hosted Renovate app access to the repo", skill: "repo-create", flags: ["remote"], run: [`inst=$(gh api /user/installations --jq '.installations[] | select(.app_slug=="renovate") | .id'); rid=$(gh api repos/${ghRepo} --jq .id); gh api -X PUT /user/installations/$inst/repositories/$rid --silent`], verify: [`gh api /user/installations/$inst/repositories --paginate --jq '.repositories[].full_name' | grep -x ${ghRepo}`, "Renovate opens its onboarding PR (or config is already in renovate.json)"], manual: "github.com/settings/installations > Renovate > Configure > Only select repositories > add the repo (skip if it has access to all repositories)" });
  const canProtect = isPublic || gitPlan !== "free";
  const bp = get(P, "git.branch_protection", "auto");
  if (bp !== "none") step(canProtect ? { id: "G6", title: `Ruleset on ${branch}: PRs only, required check ${get(P, "ci.check_name", "verify")}, no force push`, skill: "repo-create", flags: ["remote"], check: `gh api repos/${ghRepo}/rulesets --jq '.[].name' | grep -x default-branch`, run: [`gh api -X POST repos/${ghRepo}/rulesets --input ${skill("repo-create")}/assets/ruleset-default-branch.json   # after the first CI run so the check name exists`], verify: [`gh api repos/${ghRepo}/rulesets --jq '.[].name'`], undo: `gh api -X DELETE repos/${ghRepo}/rulesets/<id>`, manual: "Settings > Rules > Rulesets > New branch ruleset" } : { id: "G6", title: "Branch protection: skipped", kind: "skip", run: [], note: `GitHub ${gitPlan} plan with a private repo has no rulesets/branch protection; production is gated by the host instead (step H1)` });
  if (get(P, "ci.provider") === "github-actions") step({ id: "G7", title: `First CI run of ${get(P, "ci.check_name", "verify")} is green`, skill: "repo-create", run: [`gh run list --repo ${ghRepo} --workflow ${get(P, "ci.template", "verify.yml")} --limit 1 --json databaseId,status,conclusion`, `gh run watch <id> --repo ${ghRepo} --exit-status`], verify: ["conclusion success"] });
  if (hasStaging) step({ id: "G8", title: `Create the ${get(P, "environments.staging.branch", "staging")} branch`, skill: "repo-create", flags: ["remote"], check: `git -C ${dir} ls-remote --exit-code origin ${get(P, "environments.staging.branch", "staging")}`, run: [`git -C ${dir} push origin ${branch}:refs/heads/${get(P, "environments.staging.branch", "staging")}`], verify: [`git -C ${dir} ls-remote origin ${get(P, "environments.staging.branch", "staging")}`], undo: `git -C ${dir} push origin --delete ${get(P, "environments.staging.branch", "staging")}` });
} else {
  step({ id: "G1", title: `Create ${visibility} project`, skill: "repo-create", flags: ["remote", ...(isPublic ? ["public"] : [])], check: `glab repo view ${ghRepo}`, run: [`glab repo create ${ghRepo} --${visibility} --description "${purpose.replace(/"/g, "'")}" --defaultBranch ${branch}`], verify: [`glab repo view ${ghRepo}`], undo: `glab repo delete ${ghRepo} --yes`, manual: "gitlab.com/projects/new > Create blank project, no README" });
  step({ id: "G2", title: "Merge settings, topics, protected default branch", skill: "repo-create", flags: ["remote"], run: [`glab api -X PUT "projects/$(printf %s ${ghRepo} | jq -sRr @uri)" -f squash_option=always -f merge_method=ff -f remove_source_branch_after_merge=true -f only_allow_merge_if_pipeline_succeeds=true -f topics=${topics.join(",")}`], verify: [`glab api "projects/$(printf %s ${ghRepo} | jq -sRr @uri)" | jq '{squash_option, merge_method, topics}'`], manual: "Settings > Merge requests; Settings > Repository > Protected branches" });
  step({ id: "G4", title: `Add origin and push ${branch}`, skill: "repo-create", flags: ["remote"], run: [`git -C ${dir} remote add origin git@gitlab.com:${ghRepo}.git`, `git -C ${dir} push -u origin ${branch}`], verify: [`git -C ${dir} ls-remote origin ${branch}`] });
  if (hasStaging) step({ id: "G8", title: "Create the staging branch", skill: "repo-create", flags: ["remote"], run: [`git -C ${dir} push origin ${branch}:refs/heads/staging`], verify: [`git -C ${dir} ls-remote origin staging`], undo: `git -C ${dir} push origin --delete staging` });
}

// ---------- phase 3: hosting ----------
if (host === "vercel") {
  phase("3", `Vercel project ${hostingProject} in ${scope} (${get(P, "hosting.plan", "")})`, "explicit yes");
  step({ id: "V1", title: "Create the project", skill: "hosting-link", flags: ["remote"], check: `vercel project inspect ${hostingProject}${sc}`, run: [`vercel project add ${hostingProject}${sc}`], verify: [`vercel project inspect ${hostingProject}${sc}`], undo: `vercel project remove ${hostingProject}${sc}`, manual: "vercel.com/new > Import the GitHub repo (this also links git; then skip V4)" });
  step({ id: "V2", title: "Link the local folder", skill: "hosting-link", check: `test -f ${dir}/.vercel/project.json`, run: [`cd ${dir} && vercel link --yes --project ${hostingProject}${sc}`], verify: [`test -f ${dir}/.vercel/project.json && git -C ${dir} check-ignore -q .vercel`], undo: `rm -rf ${dir}/.vercel` });
  step({ id: "V3", title: `Framework ${S.framework || "auto"}, Node ${get(P, "hosting.node_version", "24.x")}${rootDir ? `, root ${rootDir}` : ""}`, skill: "hosting-link", flags: ["remote"], run: [`vercel project update ${hostingProject}${S.framework ? ` --framework ${S.framework}` : ""} --node-version ${get(P, "hosting.node_version", "24.x")}${rootDir ? ` --root-directory ${rootDir}` : ""} --yes${sc}`], verify: [`vercel project inspect ${hostingProject}${sc}   # Framework, Node.js Version${rootDir ? ", Root Directory" : ""}`], manual: "Settings > Build and Deployment" });
  step({ id: "V4", title: `Connect ${ghRepo}; production branch ${get(P, "hosting.production_branch", branch)}`, skill: "hosting-link", flags: ["remote"], run: [`cd ${dir} && vercel git connect https://github.com/${ghRepo}.git${sc}`], verify: [`vercel api /v9/projects/${hostingProject}${sc} | jq '.link | {type, repo, productionBranch}'`], undo: `cd ${dir} && vercel git disconnect${sc}`, manual: "Settings > Git > Connect Git Repository; Settings > Environments > Production > Branch Tracking" });
  const prot = [`vercel project protection ${hostingProject}${sc}   # standard protection (Vercel Authentication on previews) is the default for new projects`];
  if (get(P, "hosting.automation_bypass")) prot.push(`vercel project protection enable ${hostingProject} --protection-bypass${sc}   # never print the generated secret`);
  if (hf("skew_protection")) prot.push(`vercel project protection enable ${hostingProject} --skew${sc}`);
  step({ id: "V5", title: "Deployment protection" + (get(P, "hosting.automation_bypass") ? ", automation bypass" : "") + (hf("skew_protection") ? ", skew protection" : ""), skill: "hosting-link", flags: ["remote"], run: prot, verify: [`vercel project protection ${hostingProject}${sc}`], manual: "Settings > Deployment Protection" });
  const an = [];
  if (hf("web_analytics")) an.push(`vercel project web-analytics enable ${hostingProject}${sc}`);
  if (hf("speed_insights")) an.push(`vercel project speed-insights enable ${hostingProject}${sc}`);
  if (hf("observability_plus")) an.push(`vercel project observability enable ${hostingProject}${sc}`);
  if (an.length) step({ id: "V6", title: "Analytics / observability", skill: "hosting-link", flags: ["remote", ...(hf("speed_insights") || hf("observability_plus") ? ["billable"] : [])], run: an, verify: [`vercel project inspect ${hostingProject}${sc}`], manual: "Project > Analytics / Speed Insights / Observability > Enable" });
  if (hasStaging) {
    if (hf("custom_environments")) step({ id: "V7", title: `Custom environment "staging" tracking the staging branch`, skill: "hosting-link", flags: ["remote"], check: `cd ${dir} && vercel target list${sc} | grep -w staging`, run: [`${tmpfile}; printf '%s' '{"slug":"staging","description":"Pre-production; tracks the staging branch","branchMatcher":{"type":"equals","pattern":"${get(P, "environments.staging.branch", "staging")}"}}' > $t/body.json; vercel api /v9/projects/${hostingProject}/custom-environments -X POST --input $t/body.json${sc}; rm -rf $t`], verify: [`cd ${dir} && vercel target list${sc}`], undo: `vercel api /v9/projects/${hostingProject}/custom-environments/<id> -X DELETE${sc}`, manual: "Settings > Environments > Create Environment: staging, Branch Tracking = staging" });
    else step({ id: "V7", title: "Staging without custom environments", skill: "hosting-link", flags: ["remote"], run: [`branch-scoped Preview variables (vercel env add NAME preview --git-branch staging) + a fixed alias: vercel alias set <staging-deployment-url> ${stagingDomain || `${hostingProject}-staging.vercel.app`}${sc}`], verify: ["the staging branch deploys with its own variables"], manual: "Settings > Environment Variables > Preview > branch: staging" });
  }
  if (A.auth) {
    const authEnvs = ["production", "preview", ...(hasStaging ? ["staging"] : [])];
    step({ id: "V8", title: `${A.auth} secrets: a different value per environment`, skill: "hosting-link", flags: ["remote"], run: authEnvs.map((e) => `${tmpfile}; openssl rand -base64 32 > $t/v; vercel env add ${String(A.auth).includes("better") ? "BETTER_AUTH_SECRET" : "AUTH_SECRET"} ${e} --sensitive --project ${hostingProject} < $t/v${sc}; rm -rf $t`), verify: [`vercel env ls${sc} --format json | jq -r '.envs[] | .key + " " + (.target|tostring)' | grep AUTH_SECRET`], note: "Base/callback URLs: production = the production domain; previews derive from VERCEL_BRANCH_URL in code; local = http://localhost:3000 in .env.local" });
  }
  if (domain) step({ id: "V9", title: `Domain ${domain}`, skill: "hosting-link", flags: ["remote", "dns"], check: `vercel domains inspect ${domain}${sc}`, run: [`vercel domains add ${domain} ${hostingProject}${sc}`, `vercel domains inspect ${domain}${sc}   # shows the DNS records to create; change DNS only after a separate yes`], verify: [`vercel domains inspect ${domain}${sc}   # Valid Configuration`], undo: `vercel domains rm ${domain}${sc}`, manual: "Settings > Domains > Add" });
  step({ id: "V10", title: "Spend management (team-wide, once)", kind: "manual", skill: "hosting-link", run: [], manual: "Team Settings > Billing > Spend Management: set an amount and the action (notify, or pause projects). No CLI/API in use here; confirm it is already on.", verify: ["shown as on in the dashboard"] });
} else if (host !== "none") {
  phase("3", `${host} site/app ${hostingProject}`, "explicit yes");
  step({ id: "V1", title: `Create and link the ${host} project, connect git, set runtime and production branch`, skill: "hosting-link", flags: ["remote"], run: [`see ${skill("hosting-link")}/references/${host}.md (create, link, git, protection, staging, domain)`], verify: ["per the reference"], manual: "per the reference" });
}

// ---------- phase 4: data ----------
if ((useDb || useCache) && host !== "none") {
  phase("4", "Data: production, staging, previews and local, each isolated", "explicit yes per billable item");
  if (useDb) {
    const dbProv = get(P, "database.provisioning");
    if (dbProvider === "neon" && dbProv === "marketplace" && host === "vercel") {
      step({ id: "D1", title: `Neon database "${dbName}" via the Vercel marketplace in ${get(P, "database.region")}, connected to Production + Preview only`, skill: "data-provision", flags: ["remote", "billable"], check: `vercel api /v1/storage/stores${sc} | jq -r '.stores[].name' | grep -x ${dbName}`, run: [`cd ${dir} && vercel integration add neon --name ${dbName} -m region=${get(P, "database.region")} -e production -e preview --no-env-pull${sc}`], verify: [`vercel env ls${sc} --format json | jq -r '.envs[] | select(.key=="DATABASE_URL") | (.target|tostring)'   # production and preview, never development`], undo: `vercel integration resource remove ${dbName}${sc}   # DELETES THE DATABASE; only before real data exists`, manual: `Vercel > Storage > Create Database > Neon > region ${get(P, "database.region")} > name ${dbName} > Connect Project ${hostingProject}: Production + Preview, Development off` });
      if (get(P, "database.preview") === "branch-per-preview") step({ id: "D2", title: "Branch per preview + Development off (dashboard only)", kind: "manual", skill: "data-provision", run: [], manual: `Vercel > Storage > ${dbName} > Projects > ${hostingProject} > ... > Edit connection (Deployments Configuration): Preview = "Create database branch for deployment" ON, Development OFF, Production unchanged > Save. Not settable by API/CLI today.`, verify: [`after the next preview deploy: vercel integration open neon ${dbName} > Branches lists preview/<git-branch> as a child of ${get(P, "database.production_branch", "main")}`] });
      const neonApi = "curl -sS -H \"Authorization: Bearer $NEON_API_KEY\" -H 'Content-Type: application/json' https://console.neon.tech/api/v2";
      if (get(P, "database.protect_production")) step({ id: "D3", title: `Protect the ${get(P, "database.production_branch", "main")} branch`, skill: "data-provision", flags: ["remote"], run: [`${neonApi}/projects/<neon_project_id>/branches/<main_branch_id> -X PATCH -d '{"branch":{"protected":true}}' | jq .branch.protected`], verify: [`${neonApi}/projects/<neon_project_id>/branches/<main_branch_id> | jq .branch.protected   # true`], manual: `vercel integration open neon ${dbName} > Branches > ${get(P, "database.production_branch", "main")} > ... > Set as protected`, note: "NEON_API_KEY: an org API key for the Vercel-managed org, read from your password manager into the environment, never echoed" });
      step({ id: "D4", title: `History retention ${get(P, "database.history_retention_days", 1)} day(s); preview compute min ${get(P, "database.preview_compute_min", 0.25)} CU`, skill: "data-provision", flags: ["remote", "billable"], run: [`${neonApi}/projects/<neon_project_id> -X PATCH -d '{"project":{"history_retention_seconds":${Number(get(P, "database.history_retention_days", 1)) * 86400},"default_endpoint_settings":{"autoscaling_limit_min_cu":${get(P, "database.preview_compute_min", 0.25)},"autoscaling_limit_max_cu":2}}}' | jq '.project | {history_retention_seconds, default_endpoint_settings}'`], verify: ["the same GET shows the new values"], manual: "Neon console > Settings > Instant restore (window); Settings > Compute (default min/max)" });
      if (hasStaging) step({ id: "D5", title: `Staging branch "${get(P, "database.staging_branch", "staging")}" (${get(P, "database.preview_data") === "production-copy" ? "copy" : "schema only"}) wired to the staging environment`, skill: "data-provision", flags: ["remote", "billable"], check: `neonctl branches get ${get(P, "database.staging_branch", "staging")} --project-id <neon_project_id>`, run: [`neonctl branches create --project-id <neon_project_id> --name ${get(P, "database.staging_branch", "staging")} --parent ${get(P, "database.production_branch", "main")}${get(P, "database.preview_data") === "production-copy" ? "" : " --schema-only"}`, `${tmpfile}; neonctl connection-string ${get(P, "database.staging_branch", "staging")} --project-id <neon_project_id> --pooled > $t/u; vercel env add DATABASE_URL staging --sensitive --project ${hostingProject} < $t/u${sc}; neonctl connection-string ${get(P, "database.staging_branch", "staging")} --project-id <neon_project_id> > $t/u; vercel env add DATABASE_URL_UNPOOLED staging --sensitive --project ${hostingProject} < $t/u${sc}; rm -rf $t`], verify: [`vercel env ls staging${sc}   # DATABASE_URL, DATABASE_URL_UNPOOLED`, "staging endpoint id differs from production's"], undo: `neonctl branches delete ${get(P, "database.staging_branch", "staging")} --project-id <neon_project_id>; vercel env rm DATABASE_URL staging --yes${sc}`, manual: "Neon console > Branches > New branch from main (schema only) > Connect: copy pooled + direct URLs into Vercel > Settings > Environment Variables > staging (sensitive)" });
      step({ id: "D6", title: "Teach the local guard the production host", skill: "data-provision", run: [get(P, "secrets.guard") === "deny-list" ? `add the production endpoint id (ep-..., from Neon > Branches > main > Computes) to ${get(P, "secrets.prod_hosts_env", "PROD_DB_HOSTS")} in your shell profile (comma-separated)` : "allow-list guard: nothing to add; confirm it refuses a non-local URL"], verify: [`DATABASE_URL=postgres://u:p@db.example.com/x ${pmRun} db:migrate   # must refuse`] });
      if (get(P, "database.preview") === "branch-per-preview" && migrateEnvs.length) step({ id: "D7", title: "Allow preview migrations (only after D2 is verified)", skill: "data-provision", flags: ["remote"], run: [`${tmpfile}; printf 1 > $t/v; vercel env add MIGRATE_ON_PREVIEW preview --no-sensitive --project ${hostingProject} < $t/v${sc}; rm -rf $t`], verify: ["next preview build log: migrate-on-deploy: applying migrations for preview"], undo: `vercel env rm MIGRATE_ON_PREVIEW preview --yes${sc}` });
    } else {
      step({ id: "D1", title: `${dbProvider} database "${dbName}" (${dbProv}) for production; isolated preview${hasStaging ? " and staging" : ""} data`, skill: "data-provision", flags: ["remote", "billable"], run: [`see ${skill("data-provision")}/references/${dbProvider === "postgres" ? "postgres" : dbProvider}.md`], verify: ["production, preview and local hosts all differ"], manual: "per the reference" });
    }
  }
  if (useCache) {
    const prefix = (env) => fill(get(P, "cache.key_prefix", "{name}:{env}:"), { ...vars, env });
    if (cacheProvider === "upstash" && get(P, "cache.provisioning") === "direct") {
      step({ id: "C1", title: `Upstash Redis "${cacheName}" for production (${get(P, "cache.region")})`, skill: "data-provision", flags: ["remote", "billable"], check: `upstash redis list | jq -r '.[].database_name' | grep -x ${cacheName}`, run: [`upstash redis create --name ${cacheName} --region ${get(P, "cache.region")} | jq '{database_id, database_name, endpoint}'   # raw output includes the password`, `${tmpfile}; id=$(upstash redis list | jq -r '.[] | select(.database_name=="${cacheName}") | .database_id'); upstash redis get --db-id "$id" | jq -r '"https://" + .endpoint' > $t/u; upstash redis get --db-id "$id" | jq -r .rest_token > $t/k; vercel env add UPSTASH_REDIS_REST_URL production --no-sensitive --project ${hostingProject} < $t/u${sc}; vercel env add UPSTASH_REDIS_REST_TOKEN production --sensitive --project ${hostingProject} < $t/k${sc}; printf '%s' '${prefix("production")}' > $t/p; vercel env add CACHE_PREFIX production --no-sensitive --project ${hostingProject} < $t/p${sc}; rm -rf $t`], verify: [`vercel env ls production${sc} | grep -E 'UPSTASH_REDIS_REST_(URL|TOKEN)|CACHE_PREFIX'`], undo: `upstash redis delete --db-id <id>; vercel env rm UPSTASH_REDIS_REST_URL production --yes${sc}; vercel env rm UPSTASH_REDIS_REST_TOKEN production --yes${sc}`, manual: `console.upstash.com > Redis > Create database: ${cacheName}, ${get(P, "cache.region")}; copy REST URL and token into Vercel (Production only)` });
      if (get(P, "cache.nonprod") === "shared") {
        const npEnvs = ["preview", ...(hasStaging ? ["staging"] : [])];
        step({ id: "C2", title: `Previews${hasStaging ? " and staging" : ""} use the shared "${get(P, "cache.nonprod_resource")}" database with their own prefix`, skill: "data-provision", flags: ["remote"], check: `vercel env ls preview${sc} | grep -w CACHE_PREFIX`, run: [`${tmpfile}; id=$(upstash redis list | jq -r '.[] | select(.database_name=="${get(P, "cache.nonprod_resource")}") | .database_id'); upstash redis get --db-id "$id" | jq -r '"https://" + .endpoint' > $t/u; upstash redis get --db-id "$id" | jq -r .rest_token > $t/k; ${npEnvs.map((e) => `vercel env add UPSTASH_REDIS_REST_URL ${e} --no-sensitive --project ${hostingProject} < $t/u${sc}; vercel env add UPSTASH_REDIS_REST_TOKEN ${e} --sensitive --project ${hostingProject} < $t/k${sc}; printf '%s' '${prefix(e)}' > $t/p; vercel env add CACHE_PREFIX ${e} --no-sensitive --project ${hostingProject} < $t/p${sc}`).join("; ")}; rm -rf $t`], verify: [`vercel env ls preview${sc}`, "the production and preview UPSTASH_REDIS_REST_URL hostnames differ (compare hostnames only)"], undo: npEnvs.map((e) => `vercel env rm UPSTASH_REDIS_REST_URL ${e} --yes${sc}; vercel env rm UPSTASH_REDIS_REST_TOKEN ${e} --yes${sc}; vercel env rm CACHE_PREFIX ${e} --yes${sc}`).join("; "), note: `previews append the branch in code (${prefix("preview")}<branch>:) and set TTL ${get(P, "cache.preview_ttl_seconds", 604800)}s` });
      }
    } else {
      step({ id: "C1", title: `${cacheProvider} cache "${cacheName}" (${get(P, "cache.provisioning")})`, skill: "data-provision", flags: ["remote", "billable"], run: [`see ${skill("data-provision")}/references/${cacheProvider}.md`], verify: ["production and preview use different instances or prefixes"], manual: "per the reference" });
    }
  }
  step({ id: "D9", title: "Local stays local", skill: "data-provision", run: [`node ${skill("project-doctor")}/scripts/doctor.mjs ${dir} --local-only --only env`], verify: ["no hosted database or cache hostnames in .env*, development scope has no database URL"] });
}

// ---------- phase 5: gate and first deploy ----------
if (host === "vercel") {
  phase("5", "Production gate and first deployments", "explicit yes");
  if (hf("deployment_checks")) step({ id: "H1", title: `Production waits for the ${get(P, "ci.check_name", "verify")} check`, skill: "hosting-link", flags: ["remote"], check: `vercel project checks ${hostingProject} --blocks deployment-alias${sc}`, run: [`dashboard first (the GitHub check must have run once, step G7): Settings > Deployment Checks > Add > GitHub > ${get(P, "ci.check_name", "verify")} > Save`, `CLI alternative: vercel project checks add ${hostingProject} --check-name ${get(P, "ci.check_name", "verify")} --requires build-ready --blocks deployment-alias --targets production --source '<git-provider source JSON>'${sc}   # confirm the source shape with --help before using`], verify: [`vercel project checks ${hostingProject} --blocks deployment-alias${sc}   # lists ${get(P, "ci.check_name", "verify")}`], manual: "Settings > Deployment Checks" });
  if (hasStaging && hf("rolling_releases")) step({ id: "H2", title: "Rolling releases for production", skill: "hosting-link", flags: ["remote"], run: [`cd ${dir} && vercel rolling-release configure --enable --advancement-type=automatic --stage=10,5m --stage=50,10m${sc}`], verify: [`cd ${dir} && vercel rolling-release fetch${sc}`], undo: `cd ${dir} && vercel rolling-release configure --disable${sc}`, manual: "Settings > Rolling Releases" });
  step({ id: "H3", title: "Commit the setup log and push: first production" + (hasStaging ? " and staging" : "") + " deployments", skill: "new-project", flags: ["remote"], run: [`git -C ${dir} add ${get(P, "setup_log.dir", ".project")} && git -C ${dir} commit -m "chore: record project setup" && git -C ${dir} push`, hasStaging ? `git -C ${dir} push origin ${branch}:${get(P, "environments.staging.branch", "staging")}` : null].filter(Boolean), verify: [`vercel ls ${hostingProject} --environment production --status READY${sc}`, hasStaging ? `vercel ls ${hostingProject} --environment staging${sc}` : null, `build log: migrate-on-deploy ran only for ${migrateEnvs.join(", ") || "nothing"}`].filter(Boolean) });
  step({ id: "H4", title: "A pull request gets its own preview data", skill: "data-provision", flags: ["remote"], run: [`git -C ${dir} switch -c chore/preview-check && git -C ${dir} commit --allow-empty -m "chore: preview check" && git -C ${dir} push -u origin chore/preview-check && gh pr create --repo ${ghRepo} --fill --draft`], verify: ["the preview's database host (endpoint id) differs from production's; previews can log in and stay on their own URL", "close the PR and delete the branch afterwards"], undo: `gh pr close chore/preview-check --repo ${ghRepo} --delete-branch` });
}

// ---------- phase 6: record ----------
phase("6", "Record and verify", "none (local files) / yes (repo homepage)");
if (gitHost === "github" && host !== "none") step({ id: "R1", title: "Repo homepage", skill: "repo-create", flags: ["remote"], run: [`gh repo edit ${ghRepo} --homepage https://${domain || `${hostingProject}.vercel.app`}`], verify: [`gh repo view ${ghRepo} --json homepageUrl`] });
step({ id: "R2", title: `Registry entry in ${get(P, "registry.file")}`, skill: "project-registry", check: `grep -q "name: ${name}$" ${get(P, "registry.file")}`, run: [`append: name ${name}, tier ${tier}, path ${tierDir}/${folder}, repo ${gitHost}.com/${ghRepo}, hosting ${host}:${hostingProject}, data ${useDb ? `${dbProvider}:${dbName}` : "none"}${useCache ? `, cache ${cacheProvider}:${cacheName} + ${get(P, "cache.nonprod_resource", "")}` : ""}, status active`], verify: [`grep -n "name: ${name}" ${get(P, "registry.file")}`] });
step({ id: "R3", title: "Agent worktree setup command", kind: "manual", run: [], manual: `in each agent tool's project settings, set the worktree setup command to: ${runner === "mise" ? "mise trust && mise run setup" : task("setup")}`, verify: ["a new worktree gets its own database"] });
step({ id: "R4", title: "Doctor: full check", skill: "project-doctor", run: [`node ${skill("project-doctor")}/scripts/doctor.mjs ${dir}`], verify: ["no FAIL lines; WARN lines are explained in the setup log"] });

// ---------- output ----------
const resources = [];
resources.push(["local folder", dir]);
resources.push([`${gitHost} repo`, `${ghRepo} (${visibility})`]);
if (host !== "none") resources.push([`${host} project`, `${hostingProject}${scope ? ` in ${scope}` : ""}`]);
if (useDb) resources.push(["database", `${dbProvider} "${dbName}" (${get(P, "database.provisioning")}, ${get(P, "database.region")}); ${hasStaging ? `staging branch ${get(P, "database.staging_branch")}; ` : ""}previews: ${get(P, "database.preview")}`]);
if (useDb) resources.push(["local database", `${vars.name_snake} on ${ls.postgres?.host ?? "127.0.0.1"}:${ls.postgres?.port ?? 5432} (+ ${vars.name_snake}_wt_<id> per worktree)`]);
if (useCache) resources.push(["cache", `${cacheProvider} "${cacheName}" (production)${get(P, "cache.nonprod") === "shared" ? ` + shared "${get(P, "cache.nonprod_resource")}" for previews${hasStaging ? "/staging" : ""}` : ""}`]);
if (hasStaging) resources.push(["staging", `branch ${get(P, "environments.staging.branch", "staging")}${host === "vercel" ? (hf("custom_environments") ? ", Vercel custom environment" : ", branch-scoped preview") : ""}`]);
if (domain) resources.push(["domain", domain]);

const record = {
  name, tier, client: client || undefined, stack, purpose, visibility, license, path: `${tierDir}/${folder}`,
  repo: `${gitHost}:${ghRepo}`, default_branch: branch, topics,
  hosting: host === "none" ? "none" : { provider: host, scope, project: hostingProject },
  database: useDb ? { provider: dbProvider, name: dbName, provisioning: get(P, "database.provisioning"), preview: get(P, "database.preview"), staging_branch: hasStaging ? get(P, "database.staging_branch") : undefined, local: vars.name_snake } : "none",
  cache: useCache ? { provider: cacheProvider, production: cacheName, nonprod: get(P, "cache.nonprod") === "shared" ? get(P, "cache.nonprod_resource") : undefined, prefix: get(P, "cache.key_prefix") } : "none",
  environments: envs, profile: found.path,
};

if (A.record) {
  fs.mkdirSync(path.dirname(A.record), { recursive: true });
  fs.writeFileSync(A.record, "# .project/project.yaml: what new-project set up (names only, no secrets)\n" + toYaml(record));
}

const confirmList = phases.flatMap((ph) => ph.steps.filter((s) => s.flags.length).map((s) => ({ ...s, phase: ph.id })));
if (fmt === "json") {
  console.log(JSON.stringify({ dry_run: true, profile: found.path, answers: record, resources, phases }, null, 2));
  process.exit(0);
}
const md = fmt === "md";
const out = [];
const h = (s) => out.push(md ? `\n## ${s}\n` : `\n=== ${s}`);
out.push(md ? `# Plan: ${name}` : `PLAN: ${name}   (dry run: nothing below has been executed)`);
out.push(`profile: ${found.path} (${found.source})`);
out.push(`tier ${tier}${client ? ` / client ${client}` : ""} | stack ${stack} | environments ${envs.join(", ")} | licence ${license}`);
out.push(`purpose: ${purpose}`);
h("Resources");
for (const [k, v] of resources) out.push(`  ${md ? "- " : ""}${k.padEnd(15)} ${v}`);
for (const ph of phases) {
  h(`Phase ${ph.id}: ${ph.title}   [gate: ${ph.gate}]`);
  for (const s of ph.steps) {
    const tags = [s.kind === "manual" ? "MANUAL" : s.kind === "skip" ? "SKIP" : null, ...s.flags.map((f) => f.toUpperCase())].filter(Boolean);
    out.push(`${md ? "- " : ""}[${s.id}] ${s.title}${tags.length ? `  {${tags.join(", ")}}` : ""}${s.skill ? `  (${s.skill})` : ""}`);
    const ind = md ? "    " : "      ";
    if (s.check) out.push(`${ind}done-if: ${s.check}`);
    for (const r of s.run) out.push(`${ind}run:     ${r}`);
    for (const v of s.verify) out.push(`${ind}verify:  ${v}`);
    if (s.manual) out.push(`${ind}manual:  ${s.manual}`);
    if (s.undo) out.push(`${ind}undo:    ${s.undo}`);
    if (s.note) out.push(`${ind}note:    ${s.note}`);
  }
}
h("Needs your explicit yes before running");
for (const s of confirmList) out.push(`  ${md ? "- " : ""}[${s.id}] ${s.title}  {${s.flags.join(", ")}}`);
out.push("");
out.push("Billable, public and DNS items are confirmed one by one; every other remote step is confirmed per phase.");
console.log(out.join("\n"));

// ---------- helpers ----------
function toYaml(o, ind = "") {
  let s = "";
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) s += `${ind}${k}: [${v.map((x) => JSON.stringify(x)).join(", ")}]\n`;
    else if (v && typeof v === "object") s += `${ind}${k}:\n${toYaml(v, ind + "  ")}`;
    else s += `${ind}${k}: ${typeof v === "string" ? JSON.stringify(v) : v}\n`;
  }
  return s;
}

function builtinStacks() {
  // {pmx} = package-manager "dlx"; {create} = "<pm> create"; {pm} = package manager; {dir} = folder name.
  return {
    nextjs: { scaffold: "{create} next-app@latest {dir} --ts --eslint --tailwind --app --src-dir --import-alias \"@/*\" --use-{pm} --disable-git --skip-install --yes", framework: "nextjs", verify: "package.json", devDeps: "vitest @playwright/test tsx" },
    "vite-react": { scaffold: "{create} vite@latest {dir} --template react-ts --no-interactive", framework: "vite", verify: "package.json", devDeps: "vitest @playwright/test" },
    astro: { scaffold: "{create} astro@latest {dir} --template minimal --typescript strict --no-install --no-git --yes", framework: "astro", verify: "package.json", devDeps: "vitest @playwright/test" },
    sveltekit: { scaffold: "{pmx} sv create {dir} --template minimal --types ts --no-add-ons --no-install", framework: "sveltekit", verify: "package.json", devDeps: "vitest @playwright/test" },
    nuxt: { scaffold: "{pmx} nuxi@latest init {dir} --packageManager {pm} --no-install --gitInit false", framework: "nuxtjs", verify: "package.json", devDeps: "vitest @playwright/test" },
    hono: { scaffold: "{create} hono@latest {dir} --template vercel --pm {pm}", framework: "hono", verify: "package.json", devDeps: "vitest" },
    fastapi: { scaffold: "uv init --app {dir} && uv add --directory {dir} fastapi uvicorn && uv add --directory {dir} --dev pytest ruff", framework: "fastapi", verify: "pyproject.toml" },
    go: { scaffold: "mkdir {dir} && cd {dir} && go mod init github.com/{owner}/{name}", framework: "", verify: "go.mod", web: false },
    rust: { scaffold: "cargo new {dir} --vcs none", framework: "", verify: "Cargo.toml", web: false },
    library: { scaffold: "mkdir {dir} && cd {dir} && {pm} init", framework: "", verify: "package.json", web: false },
    empty: { scaffold: "mkdir {dir}", framework: "", web: false },
  };
}
