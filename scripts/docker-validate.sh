#!/usr/bin/env bash
# 컨테이너로 폴더 하나를 검사한다. 폴더는 읽기 전용으로 붙고 네트워크는 끊는다.
#   scripts/docker-validate.sh <폴더> [--json]
set -euo pipefail
TARGET="$(cd "${1:?사용법: scripts/docker-validate.sh <폴더> [--json]}" && pwd)"
shift
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="${ALPPURI_SDK_IMAGE:-alppuri-sdk:$(cat "$ROOT/VERSION")}"
exec docker run --rm --network none --read-only \
  --user "$(id -u):$(id -g)" --volume "$TARGET:/work:ro" "$IMAGE" /work "$@"
