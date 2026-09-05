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
#   2. 选择目标产品，拷贝 skills/* 到对应 skills 目录（同名 skill 会被覆盖），拷贝 commands/rpx/* 到对应 commands 目录（/rpx:xxx 命令别名）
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

# ---------- 安装 /rpx:xxx 命令别名（commands/rpx -> 目标产品 commands 目录） ----------
COMMANDS_DIR="$(dirname "$SKILLS_DIR")/commands"
if [ -d "$REPO_ROOT/commands/rpx" ]; then
  echo "[reqsop-skill] 安装命令别名到 ${COMMANDS_DIR}/rpx"
  mkdir -p "${COMMANDS_DIR}"
  rm -rf "${COMMANDS_DIR:?}/rpx"
  cp -R "$REPO_ROOT/commands/rpx" "${COMMANDS_DIR}/rpx"
  echo "[reqsop-skill]   已安装：/rpx:explore /rpx:design /rpx:apply /rpx:resume /rpx:commit"
fi

# ---------- 生成环境配置（交互式填入，回车使用默认值；仅模板内容变化时才备份重置） ----------
mkdir -p "${CONFIG_DIR}"
TEMPLATE_FILE="$REPO_ROOT/reqsop-config.template.md"
HASH_FILE="${CONFIG_FILE}.hash"
TEMPLATE_FINGERPRINT="$(cksum "${TEMPLATE_FILE}" | awk '{print $1"_"$2}')"

# 交互填入环境配置：每项回车使用默认值；默认值优先取自备份配置，否则用内置默认（需先 exec 3</dev/tty）
configure_config() {
  local backup="$1"
  local S=$'\001'   # sed 分隔符用控制字符，避免与值中的 @ / / 冲突
  local d_local="" d_remote="" d_branch="main" d_ws="" d_user="" d_tapd="false" d_wsid="" d_lang="zh-CN"
  if [ -n "${backup}" ] && [ -f "${backup}" ]; then
    d_local="$(grep -m1 '- 本地路径：' "${backup}" | sed 's/^- 本地路径：//' | sed 's/[[:space:]]*$//' || true)"
    d_remote="$(grep -m1 '- 远程地址：' "${backup}" | sed 's/^- 远程地址：//' | sed 's/[[:space:]]*$//' || true)"
    d_branch="$(grep -m1 '- 主分支：' "${backup}" | sed 's/^- 主分支：//' | sed 's/[[:space:]]*$//' || true)"
    d_ws="$(grep -m1 '- 工作区根目录' "${backup}" | sed 's/^- 工作区根目录[^：]*：//' | sed 's/[[:space:]]*$//' || true)"
    d_lang="$(grep -m1 '- 文档语言：' "${backup}" | sed 's/^- 文档语言：//' | sed 's/[[:space:]]*$//' || true)"
    d_wsid="$(grep -m1 '- workspace_id：' "${backup}" | sed 's/^- workspace_id：//' | sed 's/[[:space:]]*$//' || true)"
    if grep -q '- enabled：true' "${backup}"; then d_tapd="true"; fi
  fi
  d_branch=${d_branch:-main}
  d_tapd=${d_tapd:-false}
  d_lang=${d_lang:-zh-CN}
  d_user="$(git config --get user.name 2>/dev/null || true)"
  d_user=${d_user//[@&|]/}
  echo "[reqsop-skill] 环境配置交互填入（直接回车使用 [ ] 内默认值；编码规范默认不配置，可稍后编辑配置文件第 4 节）"
  local v=""
  read -r -u 3 -p "需求文档仓库本地路径 [${d_local:-待填写}]：" v || v=""; d_local=${v:-${d_local}}
  read -r -u 3 -p "需求文档仓库远程地址 [${d_remote:-待填写}]：" v || v=""; d_remote=${v:-${d_remote}}
  read -r -u 3 -p "需求文档仓库主分支 [${d_branch}]：" v || v=""; d_branch=${v:-${d_branch}}
  read -r -u 3 -p "项目工作区根目录 [${d_ws:-待填写}]：" v || v=""; d_ws=${v:-${d_ws}}
  read -r -u 3 -p "分支命名模板中的用户名 {user} [${d_user:-待填写}]：" v || v=""; d_user=${v:-${d_user}}
  read -r -u 3 -p "启用 TAPD（true/false） [${d_tapd}]：" v || v=""; d_tapd=${v:-${d_tapd}}
  if [ "${d_tapd}" = "true" ]; then
    read -r -u 3 -p "TAPD workspace_id [${d_wsid:-待填写}]：" v || v=""; d_wsid=${v:-${d_wsid}}
  fi
  read -r -u 3 -p "文档语言 [${d_lang}]：" v || v=""; d_lang=${v:-${d_lang}}
  # 逐行匹配替换（bash 原生 case，避免 awk 对复杂 UTF-8 字符串的兼容问题）
  while IFS= read -r line; do
    case "$line" in
      '- 本地路径：'*) echo "- 本地路径：${d_local}";;
      '- 远程地址：'*) echo "- 远程地址：${d_remote}";;
      '- 主分支：'*) echo "- 主分支：${d_branch}";;
      '- 工作区根目录'*) echo "- 工作区根目录：${d_ws}";;
      '- 功能分支命名模板：'*) echo "- 功能分支命名模板：{${d_user}}/{feature|hotfix}_{yyyyMMdd}_{需求名}（{user}=${d_user}）";;
      '- 环境分支清单'*) echo "- 环境分支清单：master, pre, dev, test";;
      '- commit 格式：'*) echo "- commit 格式：{type}: {需求名} #{短ID}-{描述}";;
      '- commit type 枚举：'*) echo "- commit type 枚举：feat, fix, chore, log, refactor";;
      '- enabled：'*) echo "- enabled：${d_tapd}";;
      '- workspace_id：'*) echo "- workspace_id：${d_wsid}";;
      '- 文档语言：'*) echo "- 文档语言：${d_lang}";;
      *) echo "$line";;
    esac
  done < "${TEMPLATE_FILE}" > "${CONFIG_FILE}.tmp" && mv "${CONFIG_FILE}.tmp" "${CONFIG_FILE}"
  printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
}

if [ -f "${CONFIG_FILE}" ]; then
  STORED_FINGERPRINT=""
  if [ -f "${HASH_FILE}" ]; then
    STORED_FINGERPRINT="$(cat "${HASH_FILE}" 2>/dev/null || true)"
  fi
  if [ "${STORED_FINGERPRINT}" = "${TEMPLATE_FINGERPRINT}" ]; then
    echo "[reqsop-skill] 环境配置已存在且模板未变化：${CONFIG_FILE}（保留用户配置）"
  elif [ -z "${STORED_FINGERPRINT}" ]; then
    printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
    echo "[reqsop-skill] 保留现有配置：${CONFIG_FILE}（已建立模板基线，之后的模板更新才会触发交互与备份）"
  else
    BACKUP="${CONFIG_FILE}.bak$(date +%Y%m%d%H%M%S)"
    mv "${CONFIG_FILE}" "${BACKUP}"
    if exec 3</dev/tty; then
      configure_config "${BACKUP}"
      exec 3<&-
      echo "[reqsop-skill] 已安装新配置并完成交互填入（原配置备份：${BACKUP}，实际值可从备份参考）"
    else
      cp "${TEMPLATE_FILE}" "${CONFIG_FILE}"
      printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
      echo "[reqsop-skill] 非交互环境：已安装新配置模板，原配置备份于 ${BACKUP}（实际值请手动迁移）"
    fi
  fi
else
  if exec 3</dev/tty; then
    configure_config ""
    exec 3<&-
    echo "[reqsop-skill] 环境配置已生成：${CONFIG_FILE}（[待填写] 项可随时编辑补全）"
  else
    cp "${TEMPLATE_FILE}" "${CONFIG_FILE}"
    printf '%s\n' "${TEMPLATE_FINGERPRINT}" > "${HASH_FILE}"
    echo "[reqsop-skill] 非交互环境：已生成环境配置模板 ${CONFIG_FILE}，请编辑填写。"
  fi
fi

# ---------- 清理临时目录 ----------
if [ -n "${TMP_DIR:-}" ] && [ -d "${TMP_DIR:-}" ]; then
  rm -rf "$TMP_DIR"
fi

echo "[reqsop-skill] 安装完成。"
