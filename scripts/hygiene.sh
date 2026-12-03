#!/usr/bin/env bash
# Fails if the repo contains things a public repo never should: absolute home-directory paths,
# email addresses, leftover merge-conflict markers, or invisible/bidirectional Unicode characters
# (the "Trojan Source" trick). The brackets and escapes in the patterns stop them matching this file.
#
# Fails closed: a check passes only when git grep runs and finds nothing (exit 1). If git grep itself
# fails (exit 2 or more, for example a pattern this git or locale can't compile), the check fails
# instead of passing silently.
#
# The text checks use `git grep -I`, which skips files git treats as binary (any NUL byte). So the
# last check fails on any binary file that isn't an allow-listed image or font type: a source file
# with a NUL in it can't hide from the others.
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

# -o prints each address on its own "file:line:address" line, so the allow-list judges each address
# whole (anchored), not the line it sits on.
check 'email addresses' \
  '^[^:]+:[0-9]+:(noreply@[A-Za-z0-9.-]+|[A-Za-z0-9._%+-]+@users\.noreply\.github\.com|[A-Za-z0-9._%+-]+@example\.(com|org)|git@github\.com)$' -- \
  -noIE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -- . \
  ':!LICENSE' ':!package-lock.json' ':!example/package-lock.json'

check 'merge conflict markers' '' -- \
  -nE '^(<{7}|>{7}) ' -- .

check 'invisible or bidirectional Unicode' '' -- \
  -nIP '[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{FEFF}]' -- .

# Tracked files git treats as binary: every file, minus those `git grep -I` reads as text. Empty
# files have no lines to match, so they're left out by size. Both lists use git's own path quoting.
binary_files() {
  local all text rc=0
  all="$(git ls-files)" || return 2
  text="$(git grep -Il '' -- .)" || rc=$?
  [ "$rc" -gt 1 ] && return 2
  comm -23 <(printf '%s\n' "$all" | LC_ALL=C sort) <(printf '%s\n' "$text" | LC_ALL=C sort) |
    while IFS= read -r file; do
      [ -n "$file" ] || continue
      if [ -f "$file" ] && [ ! -s "$file" ]; then continue; fi
      printf '%s\n' "$file"
    done
}

binary_out="$(binary_files)"
binary_rc=$?
if [ "$binary_rc" -ne 0 ]; then
  echo "::error::binary files: listing tracked files failed (exit $binary_rc), so this check proves nothing"
  failed=1
else
  grc=0
  unexpected="$(printf '%s\n' "$binary_out" | grep -vE '^$|\.(png|jpe?g|gif|webp|ico|ttf|otf|woff2?)$')" || grc=$?
  if [ "$grc" -gt 1 ]; then
    echo "::error::binary files: the allow-list pattern failed (grep exit $grc)"
    failed=1
  elif [ -n "$unexpected" ]; then
    echo "::error::Found binary files of an unexpected type (git grep -I would skip them):"
    printf '%s\n' "$unexpected"
    failed=1
  else
    echo "ok: no unexpected binary files"
  fi
fi

exit "$failed"
