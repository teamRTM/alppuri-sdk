#!/usr/bin/env bash
# SDK 컨테이너 이미지를 만든다. 이미지 이름은 첫 인자로 바꿀 수 있다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
IMAGE="${1:-alppuri-sdk:$(cat VERSION)}"
docker build --tag "$IMAGE" .
echo "만든 이미지: $IMAGE"
