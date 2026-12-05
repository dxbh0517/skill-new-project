#!/usr/bin/env bash
# setup-log.sh: append-only record of what new-project did in a repo, used to
# resume an interrupted setup and to print an exact teardown list.
#
# Usage:
#   setup-log.sh init     <repo> <name>                       create <repo>/.project/setup-log.md if missing
#   setup-log.sh record   <repo> <step> <status> <what> [undo] append one row (idempotent for "done")
#   setup-log.sh status   <repo> [step]                       last status of every step (or one step)
#   setup-log.sh teardown <repo>                              undo commands of done steps, newest first
#                                                             (prints only; never runs anything)
# status: done | skipped | failed | manual | pending
# Environment: SETUP_LOG_DIR (default .project)
# Never write secret values into <what> or <undo>; names, ids and commands only.
set -euo pipefail

usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; }

dir_name="${SETUP_LOG_DIR:-.project}"
cmd="${1:-}"
[[ -z $cmd || $cmd == -h || $cmd == --help ]] && { usage; exit 0; }
repo="${2:-}"
[[ -n $repo && -d $repo ]] || { echo "setup-log: repo folder '${repo}' not found" >&2; exit 2; }
log="$repo/$dir_name/setup-log.md"

esc() { printf '%s' "$1" | tr '\n' ' ' | sed 's/|/\\|/g'; }

# Print rows as TAB-separated fields: when step status what undo
rows() {
  [[ -f $log ]] || return 0
  awk '
    /^\| [0-9]{4}-/ {
      line = $0
      gsub(/\\\|/, "\001", line)
      n = split(line, f, "|")
      out = ""
      for (i = 2; i <= 6 && i <= n; i++) {
        v = f[i]; gsub(/^ +| +$/, "", v); gsub("\001", "|", v); gsub(/^`|`$/, "", v)
        out = out (i > 2 ? "\t" : "") v
      }
      print out
    }' "$log"
}

case "$cmd" in
  init)
    name="${3:-$(basename "$(cd "$repo" && pwd -P)")}"
    mkdir -p "$repo/$dir_name"
    if [[ -f $log ]]; then echo "setup-log: $log exists (resume: run 'status')"; exit 0; fi
    cat >"$log" <<EOF
# Setup log: $name

Written by the new-project skills, one row per step, newest last. Names, ids
and commands only, never secret values. Resume: \`setup-log.sh status .\`.
Teardown: \`setup-log.sh teardown .\` prints every undo command, newest
first; it runs nothing. Run them yourself, one at a time, after reading them.

| When (UTC) | Step | Status | What | Undo |
| --- | --- | --- | --- | --- |
EOF
    echo "setup-log: created $log" ;;

  record)
    step="${3:-}" status="${4:-}" what="${5:-}" undo="${6:-}"
    [[ -n $step && -n $status && -n $what ]] || { echo "setup-log: record needs <step> <status> <what> [undo]" >&2; exit 2; }
    case "$status" in done|skipped|failed|manual|pending) ;; *) echo "setup-log: bad status $status" >&2; exit 2 ;; esac
    [[ -f $log ]] || { echo "setup-log: run init first" >&2; exit 2; }
    last="$(rows | awk -F'\t' -v s="$step" '$2 == s { st = $3; w = $4 } END { print st "\t" w }')"
    if [[ $status == "done" && ${last%%$'\t'*} == "done" && ${last#*$'\t'} == "$what" ]]; then
      echo "setup-log: $step already recorded as done"; exit 0
    fi
    when="$(date -u +%Y-%m-%dT%H:%MZ)"
    u=""; [[ -n $undo ]] && u="\`$(esc "$undo")\`"
    printf '| %s | %s | %s | %s | %s |\n' "$when" "$(esc "$step")" "$status" "$(esc "$what")" "$u" >>"$log"
    echo "setup-log: $step $status" ;;

  status)
    want="${3:-}"
    rows | awk -F'\t' -v w="$want" '
      { last[$2] = $3; when[$2] = $1; if (!($2 in seen)) { order[++n] = $2; seen[$2] = 1 } }
      END { for (i = 1; i <= n; i++) { s = order[i]; if (w == "" || w == s) printf "%-6s %-8s %s\n", s, last[s], when[s] } }' ;;

  teardown)
    echo "# Teardown for $(basename "$(cd "$repo" && pwd -P)"): newest first. Nothing has been run."
    echo "# Read each line, confirm it targets the right resource, then run it yourself."
    rows | awk -F'\t' '$3 == "done" && $5 != "" { a[++n] = "[" $2 "] " $5 } END { for (i = n; i >= 1; i--) print a[i]; if (!n) print "(nothing to undo)" }' ;;

  *) usage; exit 2 ;;
esac
