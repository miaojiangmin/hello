#!/usr/bin/env bash
# 部署脚本（架构 10.2）：备份 → 更新代码 → 迁移 → 重启应用 → 健康检查 → 失败回滚
# 用法：./scripts/deploy.sh <git-sha 或镜像 tag>
# 前置：服务器上已存在 /opt/voting 目录、.env 与 docker compose 环境。
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/voting}"
COMPOSE="docker compose"
HEALTH_URL="http://127.0.0.1:3000/api/health"
TARGET="${1:-}"

if [[ -z "${TARGET}" ]]; then
  echo "用法：$0 <git-sha 或镜像 tag>" >&2
  exit 1
fi

cd "${APP_DIR}"
mkdir -p backups

STAMP="$(date +%F_%H%M)"
BACKUP_FILE="backups/${STAMP}.sql.gz"
PREV_TAG="$(docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$(${COMPOSE} images -q app 2>/dev/null | head -n1)" 2>/dev/null || echo "")"

echo "==> 1/5 备份数据库到 ${BACKUP_FILE}"
${COMPOSE} exec -T db pg_dump -U "${POSTGRES_USER:-app}" -d "${POSTGRES_DB:-voting}" | gzip > "${BACKUP_FILE}"
test -s "${BACKUP_FILE}" || { echo "备份失败，中止发布" >&2; exit 1; }

echo "==> 2/5 更新代码到 ${TARGET}"
if [[ -d .git ]]; then
  git fetch --all --tags --prune
  git checkout --force "${TARGET}"
else
  echo "非 git 工作区，跳过代码切换（请自行放入 ${TARGET} 的构建产物）"
fi

echo "==> 3/5 构建镜像并执行迁移"
APP_TAG="${TARGET}" ${COMPOSE} build app
${COMPOSE} run --rm migrate

echo "==> 4/5 重启应用（仅 app 服务）"
${COMPOSE} up -d --no-deps app

echo "==> 5/5 等待健康检查（最多 60s）"
for i in $(seq 1 30); do
  if curl -fsS "${HEALTH_URL}" >/dev/null 2>&1; then
    echo "发布成功：${TARGET}（备份：${BACKUP_FILE}）"
    exit 0
  fi
  sleep 2
done

echo "健康检查失败，开始回滚应用层…" >&2
if [[ -n "${PREV_TAG}" ]]; then
  docker tag "${PREV_TAG}" hello-voting:rollback
  ${COMPOSE} up -d --no-deps app
  echo "已尝试回滚到上一镜像，请检查日志：${COMPOSE} logs -f app" >&2
else
  echo "未找到上一镜像，请人工介入。" >&2
fi
exit 1
