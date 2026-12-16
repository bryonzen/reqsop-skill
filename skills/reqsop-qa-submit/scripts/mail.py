#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""reqsop-qa-submit 提测邮件脚本：把提测表格写进阿里邮箱，默认进草稿箱，加 --send 才真发（SMTP）。
纯标准库，无需安装依赖。

用法:
    # 默认：写草稿
    python mail.py --config <reqsop-config.yaml> --html <表格 html> --subject "<主题>"
    # 发送（等价于 /rpx:qa:send）
    python mail.py --config <reqsop-config.yaml> --html <表格 html> --subject "<主题>" --send
    # 试跑，不连邮箱
    python mail.py --config <reqsop-config.yaml> --html <表格 html> --subject "<主题>" --dry-run

配置读取 reqsop-config.yaml 的 qa 段（见仓库 reqsop-config.template.yaml）：
    qa:
      mailTo: "测试部 <ceshi@vzan.com>"
      mailCc: "技术部 <jishu@vzan.com>,产品部 <chanpin@vzan.com>"
      mail:
        imapHost: imap.qiye.aliyun.com
        smtpHost: smtp.qiye.aliyun.com
        user: you@vzan.com
        password: <客户端专用密码/授权码>
        folder: ""
也支持环境变量（优先级低于配置文件）：
    REQSOP_MAIL_USER / REQSOP_MAIL_PASS / REQSOP_MAIL_IMAP_HOST / REQSOP_MAIL_SMTP_HOST /
    REQSOP_MAIL_FOLDER / REQSOP_MAIL_TO / REQSOP_MAIL_CC
    （兼容 ALIYUN_MAIL_USER / ALIYUN_MAIL_PASS / ALIYUN_MAIL_HOST / ALIYUN_MAIL_TO / ALIYUN_MAIL_CC 等）
"""

import argparse
import imaplib
import os
import re
import smtplib
import ssl
import sys
import time
from email.message import EmailMessage
from email.utils import formataddr, formatdate, getaddresses, make_msgid

IMAP_HOSTS = ("imap.qiye.aliyun.com", "imap.aliyun.com")
SMTP_BY_IMAP = {
    "imap.qiye.aliyun.com": "smtp.qiye.aliyun.com",
    "imap.aliyun.com": "smtp.aliyun.com",
}


def _env(*names, default=""):
    for n in names:
        v = os.environ.get(n)
        if v:
            return v
    return default


def _strip_val(v):
    v = (v or "").strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
        v = v[1:-1]
    return v.strip()


def _is_unset(v):
    if v is None:
        return True
    s = str(v).strip()
    return s == "" or (s.startswith("<") and s.endswith(">"))


def parse_qa_config(path):
    """解析 reqsop-config.yaml 的 qa 段（只实现本脚本需要的简单 YAML 子集）。"""
    out = {"mail": {}, "defaults": {}}
    if not path or not os.path.exists(path):
        return out
    in_qa = False
    section = None
    with open(path, "r", encoding="utf-8-sig") as fh:
        for raw in fh:
            line = raw.rstrip("\r\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            indent = len(line) - len(line.lstrip(" "))
            content = line.strip()
            if indent == 0:
                in_qa = content.startswith("qa:")
                section = None
                continue
            if not in_qa or ":" not in content:
                continue
            key, val = content.split(":", 1)
            key = key.strip()
            val = _strip_val(val)
            if indent <= 2 and not val:
                section = key
                continue
            if indent <= 2:
                out[key] = val
                section = None
            elif section in ("mail", "defaults"):
                out[section][key] = val
    return out


def load_config(path, require_creds=True):
    cfg = {
        "imap_host": _env("REQSOP_MAIL_IMAP_HOST", "ALIYUN_MAIL_HOST", default=""),
        "imap_port": int(_env("REQSOP_MAIL_IMAP_PORT", "ALIYUN_MAIL_PORT", default="993")),
        "smtp_host": _env("REQSOP_MAIL_SMTP_HOST", "ALIYUN_MAIL_SMTP_HOST", default=""),
        "smtp_port": int(_env("REQSOP_MAIL_SMTP_PORT", "ALIYUN_MAIL_SMTP_PORT", default="465")),
        "user": _env("REQSOP_MAIL_USER", "ALIYUN_MAIL_USER", default=""),
        "password": _env("REQSOP_MAIL_PASS", "ALIYUN_MAIL_PASS", default=""),
        "folder": _env("REQSOP_MAIL_FOLDER", "ALIYUN_MAIL_FOLDER", default=""),
        "to": _env("REQSOP_MAIL_TO", "ALIYUN_MAIL_TO", default=""),
        "cc": _env("REQSOP_MAIL_CC", "ALIYUN_MAIL_CC", default=""),
    }
    qa = parse_qa_config(path)
    mail = qa.get("mail", {})
    mapping = {
        "imap_host": mail.get("imapHost"),
        "imap_port": mail.get("imapPort"),
        "smtp_host": mail.get("smtpHost"),
        "smtp_port": mail.get("smtpPort"),
        "user": mail.get("user"),
        "password": mail.get("password"),
        "folder": mail.get("folder"),
        "to": qa.get("mailTo"),
        "cc": qa.get("mailCc"),
    }
    for k, v in mapping.items():
        if _is_unset(v):
            continue
        cfg[k] = int(v) if k in ("imap_port", "smtp_port") else str(v).strip()
    if require_creds and (not cfg["user"] or not cfg["password"]):
        sys.exit(
            "缺少邮箱凭据。请在 reqsop-config.yaml 的 qa.mail 下配置 user / password 后重试（当前读取：%s）。\n"
            "  password 用邮箱「客户端专用密码 / 授权码」，不是登录密码；并确认已开启 IMAP/SMTP。" % (path or "未指定配置")
        )
    return cfg


def read_table(path):
    with open(path, "r", encoding="utf-8") as fh:
        raw = fh.read()
    m = re.search(r"(?is)<table.*?</table>", raw)
    if not m:
        sys.exit("未在 %s 中找到 <table>，请确认传入的是提测表格 HTML。" % path)
    return m.group(0)


def to_plain(table_html):
    table_html = re.sub(r">\s+<", "><", table_html)
    text = re.sub(r"(?is)<br\s*/?>", " / ", table_html)
    text = re.sub(r"(?is)</td>", " | ", text)
    text = re.sub(r"(?is)</tr>", "\n", text)
    text = re.sub(r"(?s)<[^>]+>", "", text)
    text = (
        text.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
    )
    lines = []
    for ln in text.splitlines():
        ln = re.sub(r"[ \t]+", " ", ln).strip(" |").strip()
        if ln:
            lines.append(ln)
    return "\n".join(lines)


def normalize_addrs(raw, label):
    if not raw or not raw.strip():
        return ""
    pairs = getaddresses([raw])
    if not pairs:
        sys.exit("%s 解析失败：%r" % (label, raw))
    out = []
    for name, addr in pairs:
        if not addr or "@" not in addr:
            sys.exit(
                "%s 里「%s」不是合法邮箱地址。请写成 测试部 <qa@yourdomain.com> 或直接用 qa@yourdomain.com。"
                % (label, (name or addr or raw).strip())
            )
        out.append(formataddr((name, addr), charset="utf-8") if name else addr)
    return ", ".join(out)


def build_message(cfg, subject, table_html, to_addr, cc_addr=""):
    msg = EmailMessage()
    msg["From"] = cfg["user"]
    to_raw = normalize_addrs(to_addr, "收件人")
    cc_raw = normalize_addrs(cc_addr, "抄送")
    if to_raw:
        msg["To"] = to_raw
    if cc_raw:
        msg["Cc"] = cc_raw
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid()
    msg.set_content(to_plain(table_html))
    body = (
        '<!doctype html><html><head><meta charset="utf-8"></head>'
        '<body style="margin:0;padding:0;">' + table_html + "</body></html>"
    )
    msg.add_alternative(body, subtype="html")
    return msg


def pick_drafts_folder(conn, preferred):
    if preferred:
        return preferred
    typ, data = conn.list()
    if typ != "OK":
        return "Drafts"
    fallback = None
    for item in data:
        if isinstance(item, bytes):
            item = item.decode("utf-8", "replace")
        if "\\Drafts" in item:
            quoted = re.findall(r'"([^"]*)"', item)
            if quoted:
                return quoted[-1]
    for item in data:
        if isinstance(item, bytes):
            item = item.decode("utf-8", "replace")
        quoted = re.findall(r'"([^"]*)"', item)
        if quoted and quoted[-1] in ("Drafts", "&g0l6P3ux-", "\u8349\u7a3f\u7bb1"):
            fallback = quoted[-1]
            break
    return fallback or "Drafts"


def imap_hosts(cfg):
    return [cfg["imap_host"]] if cfg["imap_host"] else list(IMAP_HOSTS)


def save_draft(cfg, msg, subject):
    last_err = None
    for host in imap_hosts(cfg):
        try:
            ctx = ssl.create_default_context()
            conn = imaplib.IMAP4_SSL(host, int(cfg["imap_port"]), ssl_context=ctx)
            conn.login(cfg["user"], cfg["password"])
            folder = pick_drafts_folder(conn, cfg.get("folder", ""))
            typ, resp = conn.append(
                '"%s"' % folder,
                "\\Draft",
                imaplib.Time2Internaldate(time.time()),
                msg.as_bytes(),
            )
            conn.logout()
            if typ != "OK":
                raise RuntimeError("APPEND 失败: %s %s" % (typ, resp))
            print("OK 已写入草稿箱: %s / %s (host=%s, %d bytes)" % (folder, subject, host, len(msg.as_bytes())))
            return True
        except imaplib.IMAP4.error as exc:
            text = str(exc)
            if "AUTH" in text.upper() or "LOGIN" in text.upper():
                sys.exit(
                    "登录失败（%s）：请确认已开启 IMAP、且使用「客户端安全密码/授权码」而不是登录密码。\n原始错误: %s"
                    % (host, text)
                )
            last_err = exc
        except Exception as exc:  # noqa: BLE001 - 换下一个 host 继续试
            last_err = exc
    sys.exit("写入草稿失败：%s" % last_err)


def send_mail(cfg, msg):
    hosts = []
    if cfg.get("smtp_host"):
        hosts.append(cfg["smtp_host"])
    else:
        for h in imap_hosts(cfg):
            mapped = SMTP_BY_IMAP.get(h)
            if mapped and mapped not in hosts:
                hosts.append(mapped)
        if not hosts:
            hosts.append("smtp.qiye.aliyun.com")
    last_err = None
    for host in hosts:
        try:
            ctx = ssl.create_default_context()
            with smtplib.SMTP_SSL(host, int(cfg.get("smtp_port") or 465), context=ctx, timeout=30) as s:
                s.login(cfg["user"], cfg["password"])
                s.send_message(msg)
            print(
                "OK 已发送: %s (smtp=%s, to=%s, cc=%s)"
                % (msg["Subject"], host, msg.get("To", ""), msg.get("Cc", "") or "-")
            )
            return True
        except smtplib.SMTPAuthenticationError as exc:
            sys.exit(
                "SMTP 登录失败（%s）：请确认已开启 SMTP、且使用「客户端安全密码/授权码」。\n原始错误: %s" % (host, exc)
            )
        except Exception as exc:  # noqa: BLE001 - 换下一个 host 继续试
            last_err = exc
    sys.exit("发送失败：%s" % last_err)


def main():
    default_config = os.environ.get("REQSOP_CONFIG") or os.path.join(
        os.path.expanduser("~"), ".reqsop", "reqsop-config.yaml"
    )
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", required=True, help="渲染好的提测表格 HTML")
    ap.add_argument("--subject", required=True, help="邮件主题")
    ap.add_argument("--to", default="", help="收件人（逗号分隔；留空用配置 qa.mailTo）")
    ap.add_argument("--cc", default="", help="抄送（逗号分隔；留空用配置 qa.mailCc）")
    ap.add_argument("--send", action="store_true", help="真发出去（SMTP）；不加则只写草稿")
    ap.add_argument("--config", default=default_config, help="reqsop-config.yaml 路径")
    ap.add_argument("--dry-run", action="store_true", help="只打印将要写入的邮件，不连接邮箱")
    args = ap.parse_args()

    cfg = load_config(args.config, require_creds=not args.dry_run)
    table_html = read_table(args.html)
    msg = build_message(
        cfg,
        args.subject,
        table_html,
        args.to or cfg.get("to", ""),
        args.cc or cfg.get("cc", ""),
    )

    if args.dry_run:
        mode = "SEND" if args.send else "DRAFT"
        print(
            "DRY-RUN mode=%s to=%s cc=%s\n%s"
            % (mode, msg.get("To", "-"), msg.get("Cc", "-"), msg.as_string()[:800])
        )
        return

    if args.send:
        if not msg.get("To"):
            sys.exit("发送模式下必须有收件人：请在 reqsop-config 的 qa.mailTo 填写，或用 --to 指定。")
        send_mail(cfg, msg)
    else:
        save_draft(cfg, msg, args.subject)


if __name__ == "__main__":
    main()
