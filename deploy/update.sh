#!/usr/bin/env bash
# 서버에서 새 코드로 바꿀 때 (deploy/README.md 7단계). EC2 안에서 ~/Mafia 에서 실행한다
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
pnpm install --frozen-lockfile
VITE_SERVER_URL=https://biwha.kr pnpm --filter @mafia/web build
sudo systemctl restart mafia
sudo systemctl reload caddy
echo "업데이트 완료: https://biwha.kr"
