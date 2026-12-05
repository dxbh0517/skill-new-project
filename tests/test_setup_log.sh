#!/usr/bin/env bash
# setup-log.sh: init, idempotent record, status, teardown order.
set -uo pipefail
# shellcheck source=tests/lib.sh
. "$(dirname "$0")/lib.sh"
S="$ROOT/skills/new-project/scripts/setup-log.sh"
mkdir -p "$TMP/r"
check "init" bash "$S" init "$TMP/r" demo
check "init again is a no-op" bash "$S" init "$TMP/r" demo
bash "$S" record "$TMP/r" G1 "done" "repo o/demo" "gh repo delete o/demo --yes" >/dev/null
bash "$S" record "$TMP/r" G1 "done" "repo o/demo" "gh repo delete o/demo --yes" >/dev/null
check "duplicate done recorded once" test "$(grep -c '| G1 |' "$TMP/r/.project/setup-log.md")" -eq 1
bash "$S" record "$TMP/r" V1 "done" "project demo | with pipe" "vercel project remove demo" >/dev/null
bash "$S" record "$TMP/r" D2 manual "dashboard switch" >/dev/null
check_not "bad status rejected" bash "$S" record "$TMP/r" X1 maybe "x"
st="$(bash "$S" status "$TMP/r")"
if grep -q '^D2 *manual' <<<"$st"; then ok "status shows last state"; else bad "status shows last state"; fi
td="$(bash "$S" teardown "$TMP/r" | grep '^\[')"
first="$(head -1 <<<"$td")"
if [[ $first == "[V1] vercel project remove demo" ]]; then ok "teardown newest first"; else bad "teardown newest first: $first"; fi
if grep -q 'D2' <<<"$td"; then bad "manual steps have no undo"; else ok "manual steps have no undo"; fi
if grep -qF 'demo \| with pipe' "$TMP/r/.project/setup-log.md"; then ok "pipes escaped"; else bad "pipes escaped"; fi
finish
