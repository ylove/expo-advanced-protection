# R8 rules that apps using this module apply to their release builds (consumerProguardFiles).
#
# Every reference to Android 16's android.security.advancedprotection classes lives in
# PlatformProtectionService, which the module only creates after a Build.VERSION.SDK_INT >= 36
# check, so Android 7 to 15 never load those references. Without these rules R8 inlines the
# adapter's methods, and merges its class, into classes that load on every Android version (the
# module itself), which leaves API 36 type references there.
#
# -keep without "allowoptimization" stops R8 inlining these methods into other classes, merging
# these classes, or changing their signatures. R8 still optimizes the code inside them, and
# "allowobfuscation" still lets it shorten their names, so apps lose nothing else.
# CI checks the minified example APK: see scripts/check-api36-isolation.sh.
-keep,allowobfuscation class dev.yitzjordan.advancedprotection.PlatformProtectionService { *; }
-keep,allowobfuscation class dev.yitzjordan.advancedprotection.PlatformProtectionService$* { *; }
