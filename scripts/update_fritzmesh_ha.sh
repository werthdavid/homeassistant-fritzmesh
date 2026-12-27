#!/usr/bin/env bash
#
# Install or update the FRITZ Mesh integration inside a running Home Assistant
# Docker container. Meant for setups without the Marketplace or HACS.
#
# The latest GitHub release is downloaded with the Python interpreter that
# ships in the Home Assistant image, so the container needs neither curl nor
# unzip. Configuration and entities are kept: only the integration folder
# custom_components/fritzmesh is replaced.
#
# Based on a script contributed by Nils Görs (@weechatter).

set -euo pipefail

REPO="werthdavid/homeassistant-fritzmesh"
CONTAINER="${HA_CONTAINER:-homeassistant}"
CONFIG_DIR="${HA_CONFIG_DIR:-/config}"
RESTART=1

usage() {
    cat <<EOF
Usage: $(basename "$0") [-c container] [-d config_dir] [-n] [-h]

  -c container    Name of the Home Assistant container (default: homeassistant)
  -d config_dir   Config directory inside the container (default: /config)
  -n              Do not restart the container after an install or update
  -h              Show this help

The defaults can also be set with HA_CONTAINER and HA_CONFIG_DIR.
EOF
}

while getopts ":c:d:nh" opt; do
    case "$opt" in
        c) CONTAINER="$OPTARG" ;;
        d) CONFIG_DIR="$OPTARG" ;;
        n) RESTART=0 ;;
        h) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done

# Runs inside the container. Prints one status line as its last line:
#   UP_TO_DATE|<version>   or   INSTALLED|<old version>|<new version>
installer() {
    cat <<'PY'
import io
import json
import os
import shutil
import sys
import urllib.parse
import urllib.request
import zipfile

repo = os.environ["FM_REPO"]
config_dir = os.environ["FM_CONFIG_DIR"]
component = "custom_components/fritzmesh/"

parent = os.path.join(config_dir, "custom_components")
target = os.path.join(parent, "fritzmesh")
staging = os.path.join(parent, ".fritzmesh_new")
backup = os.path.join(parent, ".fritzmesh_old")


def fail(message):
    print(f"Error: {message}", file=sys.stderr)
    sys.exit(1)


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "fritzmesh-updater"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


if not os.path.isdir(config_dir):
    fail(f"config directory {config_dir} not found inside the container")

installed = "not_installed"
try:
    with open(os.path.join(target, "manifest.json")) as handle:
        installed = json.load(handle).get("version", "unknown")
except FileNotFoundError:
    pass
except ValueError:
    installed = "unknown"

release = json.loads(fetch(f"https://api.github.com/repos/{repo}/releases/latest"))
tag = urllib.parse.quote(release["tag_name"], safe="")
archive = fetch(f"https://github.com/{repo}/archive/refs/tags/{tag}.zip")

with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
    # Archive paths look like "<repo>-<tag>/custom_components/fritzmesh/...".
    members = {}
    for info in bundle.infolist():
        if info.is_dir():
            continue
        _, _, path = info.filename.partition("/")
        if path.startswith(component):
            members[path[len(component):]] = info

    if "manifest.json" not in members:
        fail("the release archive does not contain the integration")

    latest = json.loads(bundle.read(members["manifest.json"])).get("version", "unknown")
    if installed == latest:
        print(f"UP_TO_DATE|{installed}")
        sys.exit(0)

    os.makedirs(parent, exist_ok=True)
    shutil.rmtree(staging, ignore_errors=True)
    shutil.rmtree(backup, ignore_errors=True)
    for relative, info in members.items():
        parts = relative.split("/")
        if not relative or "" in parts or ".." in parts:
            fail(f"unexpected path in the release archive: {info.filename}")
        destination = os.path.join(staging, *parts)
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        with bundle.open(info) as source, open(destination, "wb") as output:
            shutil.copyfileobj(source, output)

# Swap the folders only once the new version is completely on disk, and put
# the old one back if the swap fails.
had_previous = os.path.isdir(target)
if had_previous:
    os.rename(target, backup)
try:
    os.rename(staging, target)
except OSError:
    if had_previous:
        os.rename(backup, target)
    raise
shutil.rmtree(backup, ignore_errors=True)

print(f"INSTALLED|{installed}|{latest}")
PY
}

if docker ps >/dev/null 2>&1; then
    DOCKER=(docker)
else
    DOCKER=(sudo docker)
fi

echo "1/3 Checking container '$CONTAINER'..."
if ! "${DOCKER[@]}" ps --format '{{.Names}}' | grep -Fxq -- "$CONTAINER"; then
    echo "Error: container '$CONTAINER' is not running." >&2
    exit 1
fi

echo "2/3 Checking the installed version against the latest release..."
RESULT=$(installer | "${DOCKER[@]}" exec -i \
    -e "FM_REPO=$REPO" -e "FM_CONFIG_DIR=$CONFIG_DIR" \
    "$CONTAINER" python3 -)

IFS='|' read -r STATUS OLD_VERSION NEW_VERSION <<<"$(printf '%s\n' "$RESULT" | tail -n 1)"

case "$STATUS" in
    UP_TO_DATE)
        echo "-> Already up to date (version $OLD_VERSION). Nothing to do."
        exit 0
        ;;
    INSTALLED)
        if [ "$OLD_VERSION" = "not_installed" ]; then
            echo "-> Installed version $NEW_VERSION."
        else
            echo "-> Updated: $OLD_VERSION -> $NEW_VERSION"
        fi
        ;;
    *)
        echo "Error: unexpected answer from the container: $RESULT" >&2
        exit 1
        ;;
esac

if [ "$RESTART" -eq 0 ]; then
    echo "3/3 Restart skipped (-n). Restart Home Assistant to load version $NEW_VERSION."
    exit 0
fi

echo "3/3 Restarting Home Assistant..."
"${DOCKER[@]}" restart "$CONTAINER" >/dev/null
echo "Done. Version $NEW_VERSION is now active."
