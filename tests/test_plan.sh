#!/usr/bin/env bash
# plan.mjs: ordered, flagged, idempotent plan from a profile; prints only.
set -uo pipefail
# shellcheck source=tests/lib.sh
. "$(dirname "$0")/lib.sh"
PLAN="$ROOT/skills/new-project/scripts/plan.mjs"
P="$ROOT/tests/fixtures/profile.example.yaml"

out="$(node "$PLAN" --profile "$P" --name acme-notes --tier product --stack nextjs --db --cache --auth better-auth --purpose "Notes")"
has() { grep -qF -- "$1" <<<"$out"; }
check "plan prints dry-run header" has "dry run"
for id in P1 P4 L2 L5 L10 L13 G1 G2 G4 V1 V4 D1 C1 H3 R2 R4; do check "plan has step $id" has "[$id]"; done
check "billable items flagged" has "BILLABLE"
check "staging custom env or alias for product tier" has "[V7]"
check "free private repo skips rulesets" has "Branch protection: skipped"
sed '127s/provisioning: direct/provisioning: marketplace/' "$P" > "$TMP/mkt.yaml"
mkt="$(node "$PLAN" --profile "$TMP/mkt.yaml" --name acme-notes --tier product --stack nextjs --db --purpose x)"
if grep -qF -- "-e production -e preview" <<<"$mkt"; then ok "marketplace DB connects production+preview only"; else bad "marketplace DB connects production+preview only"; fi
check "every remote step needs confirmation list" has "Needs your explicit yes"
order="$(grep -oE '^\[[A-Z][0-9]+\]' <<<"$out" | tr -d '[]' | tr '\n' ' ')"
case "$order" in *L13*G1*V1*D1*H3*R4*) ok "phases in order (local, git, host, data, gate, record)" ;; *) bad "phases in order: $order" ;; esac

oss="$(node "$PLAN" --profile "$P" --name tiny-lib --tier oss --stack library --purpose "x")"
if grep -qF -- "--public" <<<"$oss"; then ok "oss tier is public"; else bad "oss tier is public"; fi
if grep -qF -- "PUBLIC" <<<"$oss"; then ok "public flagged"; else bad "public flagged"; fi
if grep -qF "[G6] Ruleset" <<<"$oss"; then ok "public repo gets ruleset"; else bad "public repo gets ruleset"; fi
if grep -qF "[D1]" <<<"$oss"; then bad "library has no database by default"; else ok "library has no database by default"; fi

check_not "bad name rejected" node "$PLAN" --profile "$P" --name "Bad Name"
check_not "client tier needs --client" node "$PLAN" --profile "$P" --name site --tier client
check_not "reserved name rejected" node "$PLAN" --profile "$P" --name infra
check "client tier with client" node "$PLAN" --profile "$P" --name site --tier client --client bakery

node "$PLAN" --profile "$P" --name acme-notes --format json > "$TMP/plan.json"
check "json output parses" node -e "JSON.parse(require('fs').readFileSync('$TMP/plan.json','utf8')).phases.length > 3 || process.exit(1)"
node "$PLAN" --profile "$P" --name acme-notes --db --record "$TMP/rec/project.yaml" >/dev/null
check "record file written" test -s "$TMP/rec/project.yaml"
check "record has the database name" grep -q 'name: "acme-notes"' "$TMP/rec/project.yaml"
finish
