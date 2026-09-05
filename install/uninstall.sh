#!/usr/bin/env bash
# reqsop-skill 卸载脚本（macOS / Linux）
#
# 用法：
#   bash uninstall.sh            # 仅移除 skills（保留配置目录）
#   bash uninstall.sh -purge     # 移除 skills 并删除配置目录（含全部配置与数据）
#
# 可选环境变量：
#   REQSOP_TARGET  卸载目标产品：codebuddy / claude / 自定义目录绝对路径（缺省时交互选择）
set -euo pipefail

REPO_SSH="${REQSOP_REPO_URL:-ssh://git@git-vz.flycat.tech:222/skills/reqsop-skill.git}"
REPO_HTTPS="${REQSOP_REPO_URL:-https://git-vz.flycat.tech/skills/reqsop-skill.git}"
PURGE=0
[ "${1:-}" = "-purge" ] && PURGE=1

# ---------- 定位仓库根目录（仅用于读取套件 skill 名单） ----------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd)"
REPO_ROOT=""

if [ -d "$SCRIPT_DIR/../skills" ]; then
  REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
else
  TMP_DIR="$(mktemp -d)"
  echo "[reqsop-skill] 网络卸载：clone 仓库到 $TMP_DIR"
  git clone --depth 1 "$REPO_SSH" "$TMP_DIR/reqsop-skill" 2>/dev/null \
    || git clone --depth 1 "$REPO_HTTPS" "$TMP_DIR/reqsop-skill" \
    || { echo "[reqsop-skill] 错误：仓库 clone 失败，请检查网络/权限"; exit 1; }
  REPO_ROOT="$TMP_DIR/reqsop-skill"
fi

# ---------- 选择卸载目标产品 ----------
TARGET="${REQSOP_TARGET:-}"
if [ -n "$TARGET" ]; then
  case "$TARGET" in
    codebuddy) TARGET="$HOME/.codebuddy/skills" ;;
    claude) TARGET="$HOME/.claude/skills" ;;
  esac
fi
if [ -z "$TARGET" ]; then
  if exec 3</dev/tty; then
    echo "[reqsop-skill] 请选择卸载目标产品："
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
    echo "[reqsop-skill] 未检测到可交互终端，默认卸载 CodeBuddy 下的安装。"
    TARGET="$HOME/.codebuddy/skills"
  fi
fi

# ---------- 仅移除套件自带的 skill（以仓库 skills/ 名单为准，不误删其他） ----------
echo "[reqsop-skill] 从 ${TARGET} 移除套件 skills"
for skill_dir in "$REPO_ROOT"/skills/*/; do
  skill_name="$(basename "$skill_dir")"
  if [ -e "${TARGET:?}/$skill_name" ]; then
    rm -rf "${TARGET:?}/$skill_name"
    echo "[reqsop-skill]   已移除：${skill_name}"
  else
    echo "[reqsop-skill]   跳过（未安装）：${skill_name}"
  fi
done

# ---------- 移除 /rpx:xxx 命令别名（rpx 命名空间为套件专属） ----------
COMMANDS_DIR="$(dirname "$TARGET")/commands"
if [ -e "${COMMANDS_DIR:?}/rpx" ]; then
  rm -rf "${COMMANDS_DIR:?}/rpx"
  echo "[reqsop-skill] 已移除命令别名：${COMMANDS_DIR}/rpx"
fi

# ---------- 配置目录 ----------
CONFIG_DIR="$(dirname "$TARGET")/reqsop"
if [ "$PURGE" = "1" ]; then
  rm -rf "${CONFIG_DIR}"
  echo "[reqsop-skill] 配置目录已删除：${CONFIG_DIR}"
else
  echo "[reqsop-skill] 配置目录已保留：${CONFIG_DIR}（含配置与数据；如需彻底卸载：bash uninstall.sh -purge）"
fi

# ---------- 清理临时目录 ----------
if [ -n "${TMP_DIR:-}" ] && [ -d "${TMP_DIR:-}" ]; then
  rm -rf "$TMP_DIR"
fi

echo "[reqsop-skill] 卸载完成。"
