#!/usr/bin/env bash
# reqsop-skill 安装脚本（macOS / Linux）
#
# 用法一（网络安装）：
#   curl -fsSL <仓库RAW地址>/install/install.sh | bash
# 用法二（本地仓库执行）：
#   git clone <仓库地址> && cd reqsop-skill && bash install/install.sh
#
# 可选环境变量：
#   REQSOP_TARGET  安装目标产品：codebuddy / claude / 自定义目录绝对路径（缺省时交互选择）
#
# 行为：
#   1. 定位仓库（网络执行时自动 clone 到临时目录）
#   2. 选择目标产品，拷贝 skills/* 到对应 skills 目录（同名 skill 会被覆盖）
#   3. 首次安装时在目标产品配置目录的 reqsop/ 子目录生成 reqsop-config.md；重装时仅当模板内容变化（指纹 hash 对比）才备份重置（*.bak+时间戳），否则保留用户配置；卸载：bash install/uninstall.sh [-purge]
set -euo pipefail

REPO_SSH="${REQSOP_REPO_URL:-ssh://git@git-vz.flycat.tech:222/skills/reqsop-skill.git}"
REPO_HTTPS="${REQSOP_REPO_URL:-https://git-vz.flycat.tech/skills/reqsop-skill.git}"

# ---------- 定位仓库根目录 ----------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd)"
REPO_ROOT=""

if [ -f "$SCRIPT_DIR/../reqsop-config.template.md" ]; then
  # 本地仓库内执行
  REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
else
  # curl|bash 网络执行：clone 到临时目录
  TMP_DIR="$(mktemp -d)"
  echo "[reqsop-skill] 网络安装：clone 仓库到 $TMP_DIR"
  git clone --depth 1 "$REPO_SSH" "$TMP_DIR/reqsop-skill" 2>/dev/null \
    || git clone --depth 1 "$REPO_HTTPS" "$TMP_DIR/reqsop-skill" \
    || { echo "[reqsop-skill] 错误：仓库 clone 失败，请检查网络/权限"; exit 1; }
  REPO_ROOT="$TMP_DIR/reqsop-skill"
fi

# ---------- 选择安装目标产品 ----------
TARGET="${REQSOP_TARGET:-}"
if [ -n "$TARGET" ]; then
  # 别名解析：codebuddy / claude，其他值视为自定义目录
  case "$TARGET" in
    codebuddy) TARGET="$HOME/.codebuddy/skills" ;;
    claude) TARGET="$HOME/.claude/skills" ;;
  esac
fi
if [ -z "$TARGET" ]; then
  # 交互输入统一走 /dev/tty：curl|bash 时 stdin 被脚本自身占用，直接 read 会吞掉脚本文本
  if exec 3</dev/tty; then
    echo "[reqsop-skill] 请选择安装目标产品："
    echo "  1) CodeBuddy Code（~/.codebuddy/skills）"
    echo "  2) Claude Code（~/.claude/skills）"
    echo "  3) 自定义目录"
    read -r -u 3 -p "输入序号 [默认 1]：" choice || choice=1
    case "$choice" in
      1) TARGET="$HOME/.codebuddy/skills" ;;
      2) TARGET="$HOME/.claude/skills" ;;
      3) read -r -u 3 -p "输入 skills 安装目录（绝对路径）：" custom || custom=""
         [ -n "$custom" ] || { echo "[reqsop-skill] 错误：目录不能为空"; exec 3<&-; exit 1; }
         TARGET="$custom" ;;
      *) TARGET="$HOME/.codebuddy/skills" ;;
    esac
    exec 3<&-
  else
    echo "[reqsop-skill] 未检测到可交互终端，默认安装到 CodeBuddy（可用 XX_TARGET 环境变量指定其他目标）。"
    TARGET="$HOME/.codebuddy/skills"
  fi
fi
SKILLS_DIR="$TARGET"
CONFIG_DIR="$(dirname "$SKILLS_DIR")/reqsop"
CONFIG_FILE="${CONFIG_DIR}/reqsop-config.md"

# ---------- 安装 skills ----------
echo "[reqsop-skill] 安装 skills 到 ${SKILLS_DIR}"
mkdir -p "${SKILLS_DIR}"
for skill_dir in "$REPO_ROOT"/skills/*/; do
  skill_name="$(basename "$skill_dir")"
  rm -rf "${SKILLS_DIR:?}/$skill_name"
  cp -R "$skill_dir" "${SKILLS_DIR}/$skill_name"
  echo "[reqsop-skill]   已安装：${skill_name}"
done

# ---------- 生成环境配置（仅模板内容变化时才备份重置） ----------
mkdir -p "${CONFIG_DIR}"
TEMPLATE_FILE="$REPO_ROOT/reqsop-config.template.md"
HASH_FILE="${CONFIG_FILE}.hash"
TEMPLATE_FINGERPRINT="$(cksum "${TEMPLATE_FILE}" | awk '{print $1"_"$2}')"
if [ -f "${CONFIG_FILE}" ]; then
  STORED_FINGERPRINT=""
  [ -f "${HASH_FILE}" ] && STORED_FINGERPRINT="$(cat "${HASH_FILE}" 2>/dev/null || true)"
  if [ "${STORED_FINGERPRINT}" = "${TEMPLATE_FINGERPRINT}" ]; then
    echo "[reqsop-skill] 环境配置已存在且模板未变化：${CONFIG_FILE}（保留用户配置）"
  elif [ -z "${STORED_FINGERPRINT}" ]; then
    printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
    echo "[reqsop-skill] 保留现有配置：${CONFIG_FILE}（已建立模板基线，之后的模板更新才会触发备份重置）"
  else
    BACKUP="${CONFIG_FILE}.bak$(date +%Y%m%d%H%M%S)"
    mv "${CONFIG_FILE}" "${BACKUP}"
    cp "${TEMPLATE_FILE}" "${CONFIG_FILE}"
    printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
    echo "[reqsop-skill] 检测到配置模板已更新，原配置已备份为：${BACKUP}"
    echo "[reqsop-skill] 已安装新配置模板：${CONFIG_FILE}（请将备份中的实际值迁移到新配置）"
  fi
else
  cp "${TEMPLATE_FILE}" "${CONFIG_FILE}"
  printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
  echo "[reqsop-skill] 已生成环境配置模板：${CONFIG_FILE}"
  echo "[reqsop-skill] >>> 请编辑该文件填写实际配置，未配置前相关 skill 不会执行（如套件有此约定）。"
fi

# ---------- 清理临时目录 ----------
if [ -n "${TMP_DIR:-}" ] && [ -d "${TMP_DIR:-}" ]; then
  rm -rf "$TMP_DIR"
fi

echo "[reqsop-skill] 安装完成。"
