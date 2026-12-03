#!/usr/bin/env bash
# Checks a built (and usually R8-minified) APK: only PlatformProtectionService, its nested classes
# and R8's API outlines may reference Android 16's android.security.advancedprotection classes.
#
# R8 may also add an empty copy (an "API stub") of a framework interface that a program class
# implements, such as AdvancedProtectionManager$Callback, so that class still verifies on older
# Android. A stub has no code, and Android 16+ always loads the framework's own class first (class
# loading asks the boot class path before the app). So a class *in* the framework package is
# accepted only if it contains no code.
#
# Any other class that does would load those references on Android 7 to 15. The module's design
# keeps them in one class that older Android never loads; this checks that the build kept it so.
#
# Usage: scripts/check-api36-isolation.sh <app.apk> <mapping.txt>
#   mapping.txt is R8's name mapping (app/build/outputs/mapping/release/mapping.txt). Pass an empty
#   file for an APK built without R8. Needs dexdump from the Android SDK build-tools ($ANDROID_HOME).
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <app.apk> <mapping.txt>" >&2
  exit 2
fi
apk=$1
mapping=$2

dexdump="$(find "${ANDROID_HOME:?ANDROID_HOME must point at the Android SDK}/build-tools" -name dexdump -type f | sort -V | tail -n 1)"
if [ -z "$dexdump" ]; then
  echo "dexdump not found under $ANDROID_HOME/build-tools" >&2
  exit 2
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
unzip -q "$apk" 'classes*.dex' -d "$work"

# Every class (by its name in the APK) with any reference to the API 36 package, and whether that
# class contains any code (a method with instructions): "name<TAB>1" or "name<TAB>0".
: > "$work/referencing"
found_dex=0
for dex in "$work"/classes*.dex; do
  [ -f "$dex" ] || continue
  found_dex=1
  "$dexdump" -d "$dex" > "$work/dump.txt"
  LC_ALL=C awk '
    /^  Class descriptor  : / { cls = $4; gsub(/\x27/, "", cls) }
    /Landroid\/security\/advancedprotection\// { if (cls != "") refs[cls] = 1 }
    /^      insns size    : / { if (cls != "" && $4 + 0 > 0) code[cls] = 1 }
    END { for (c in refs) print c "\t" ((c in code) ? 1 : 0) }
  ' "$work/dump.txt" >> "$work/referencing"
done
if [ "$found_dex" -eq 0 ]; then
  echo "No classes*.dex in $apk" >&2
  exit 2
fi
sort -u -o "$work/referencing" "$work/referencing"

# R8 writes one line per class: "original.Name -> obfuscated.Name:". Map APK names back.
# (FILENAME, not the NR == FNR idiom: that misreads the second file when the mapping is empty.)
LC_ALL=C awk -v mapping="$mapping" '
  FILENAME == mapping {
    if ($0 !~ /^[ #]/ && $2 == "->") { obf = $3; sub(/:$/, "", obf); original[obf] = $1 }
    next
  }
  {
    split($0, field, "\t")
    name = field[1]; sub(/^L/, "", name); sub(/;$/, "", name); gsub(/\//, ".", name)
    print name "\t" ((name in original) ? original[name] : name) "\t" field[2]
  }
' "$mapping" "$work/referencing" > "$work/resolved"

if [ ! -s "$work/resolved" ]; then
  echo "FAIL: no class in $apk references android.security.advancedprotection." >&2
  echo "The check can't pass vacuously: the module's adapter should be in the APK." >&2
  exit 1
fi

adapter='dev.yitzjordan.advancedprotection.PlatformProtectionService'
LC_ALL=C awk -F '\t' -v adapter="$adapter" '
  {
    stub = (index($2, "android.security.advancedprotection.") == 1)
    ok = ($2 == adapter || index($2, adapter "$") == 1 || index($2, "$$ExternalSyntheticApiModelOutline") > 0 \
      || (stub && $3 == 0))
    note = (stub ? (($3 == 0) ? " [R8 API stub, no code]" : " [framework class WITH CODE]") : "")
    printf "%s  %s (in the APK: %s)%s\n", (ok ? "ok  " : "FAIL"), $2, $1, note
    if (!ok) bad++
  }
  END {
    if (bad) {
      printf "\n%d class(es) outside PlatformProtectionService reference android.security.advancedprotection.\n", bad
      print "They load on Android 7 to 15. Check android/consumer-rules.pro and that the app applies it."
      exit 1
    }
    print "\nOnly PlatformProtectionService (with R8 outlines of it, and code-less API stubs) reference android.security.advancedprotection."
  }
' "$work/resolved"
