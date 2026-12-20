#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST_TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
FAST_MODE=false
ARG_TRIPLE=""

for arg in "$@"; do
  case "${arg}" in
    --fast) FAST_MODE=true ;;
    *) ARG_TRIPLE="${arg}" ;;
  esac
done

TARGET_TRIPLE="${TAURI_ENV_TARGET_TRIPLE:-${ARG_TRIPLE:-${HOST_TRIPLE}}}"

EXT=""
if [[ "${TARGET_TRIPLE}" == *"windows"* ]]; then
  EXT=".exe"
fi

DST_DIR="${ROOT_DIR}/src-tauri/binaries"
DST_BIN="${DST_DIR}/ez-skills-mcp-${TARGET_TRIPLE}${EXT}"

if [[ "${FAST_MODE}" == "true" && -x "${DST_BIN}" ]]; then
  echo "Sidecar already present (fast mode): ${DST_BIN}"
  exit 0
fi

echo "Building ez-skills-mcp sidecar for ${TARGET_TRIPLE}..."
if [[ "${TARGET_TRIPLE}" != "${HOST_TRIPLE}" ]]; then
  cargo build --manifest-path "${ROOT_DIR}/Cargo.toml" --release -p ez-skills-mcp --target "${TARGET_TRIPLE}"
  SRC_BIN="${ROOT_DIR}/target/${TARGET_TRIPLE}/release/ez-skills-mcp${EXT}"
else
  cargo build --manifest-path "${ROOT_DIR}/Cargo.toml" --release -p ez-skills-mcp
  SRC_BIN="${ROOT_DIR}/target/release/ez-skills-mcp${EXT}"
fi

mkdir -p "${DST_DIR}"
cp "${SRC_BIN}" "${DST_BIN}"
chmod +x "${DST_BIN}"
echo "Sidecar ready: ${DST_BIN}"
