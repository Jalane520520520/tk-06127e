#!/usr/bin/env bash
# The tools `make -C build check` needs, on a GitHub Linux machine: the JS checking
# tools (build/package-lock.json), ruff, a JDK and the Android platform jar that
# build/patch_helper.py compiles the accessibility helper against. Used by checks.yml
# and, as their `setup` input, by the factory workflows (.github/workflows/factory-*.yml),
# so the agent checks its work exactly the way CI does.
set -euo pipefail
cd "$(dirname "$0")/.."

npm ci --prefix build
pipx install ruff==0.15.17

# GitHub's Ubuntu image ships the Android SDK; make sure the platform jar is there.
sdk="${ANDROID_HOME:-/usr/local/lib/android/sdk}"
if [ ! -f "$sdk/platforms/android-35/android.jar" ]; then
  yes | "$sdk/cmdline-tools/latest/bin/sdkmanager" "platforms;android-35" > /dev/null
fi

# The steps after this one, the agent's among them, see these.
if [ -n "${GITHUB_ENV:-}" ]; then
  {
    echo "ANDROID_SDK=$sdk"
    echo "PYTHONUTF8=1"
  } >> "$GITHUB_ENV"
fi
