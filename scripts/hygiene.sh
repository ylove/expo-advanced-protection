#!/usr/bin/env bash
# Fails if the repo contains things a public repo never should: absolute home-directory paths,
# email addresses, leftover merge-conflict markers, or invisible/bidirectional Unicode characters
# (the "Trojan Source" trick). The brackets and escapes in the patterns stop them matching this file.
#
# Fails closed: a check passes only when git grep runs and finds nothing (exit 1). If git grep itself
# fails (exit 2 or more, for example a pattern this git or locale can't compile), the check fails
# instead of passing silently.
#
# Run it from the repository root: `npm run hygiene`.
set -uo pipefail

# PCRE's \x{...} code points need a UTF-8 locale. CI's runners have C.UTF-8; override if yours doesn't.
export LC_ALL="${HYGIENE_LOCALE:-C.UTF-8}"

failed=0

# check NAME ALLOW -- GIT_GREP_ARGS...
#   NAME: what the check looks for. ALLOW: an extended regex of matches to ignore ('' for none).
check() {
  local name=$1 allow=$2
  shift 3
  local out rc=0
  out="$(git grep "$@")" || rc=$?
  if [ "$rc" -gt 1 ]; then
    echo "::error::$name: git grep failed (exit $rc), so this check proves nothing"
    failed=1
    return
  fi
  if [ "$rc" -eq 0 ] && [ -n "$allow" ]; then
    local grc=0
    out="$(printf '%s\n' "$out" | grep -vE "$allow")" || grc=$?
    if [ "$grc" -gt 1 ]; then
      echo "::error::$name: the allow-list pattern failed (grep exit $grc)"
      failed=1
      return
    fi
  fi
  if [ -n "$out" ]; then
    echo "::error::Found $name:"
    printf '%s\n' "$out"
    failed=1
  else
    echo "ok: no $name"
  fi
}

check 'absolute user paths' '' -- \
  -nIE '/U[s]ers/[A-Za-z]|/h[o]me/[a-z][a-z0-9_-]+/|C:\\U[s]ers\\' -- . ':!LICENSE'

check 'email addresses' 'noreply@|@users\.noreply\.github\.com|example\.(com|org)|git@github\.com' -- \
  -nIE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -- . \
  ':!LICENSE' ':!package-lock.json' ':!example/package-lock.json'

check 'merge conflict markers' '' -- \
  -nE '^(<{7}|>{7}) ' -- .

check 'invisible or bidirectional Unicode' '' -- \
  -nIP '[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{FEFF}]' -- .

exit "$failed"
