#!/usr/bin/env python3
"""读取公开（游客可读）腾讯文档在线表格的单元格文本。

用法: python fetch-docs-qq.py "<docs.qq.com/sheet/URL>"

原理：模拟浏览器的真实链路——先 GET 页面获取游客 Cookie，再从 HTML preload 中
取出 dop-api/opendoc 地址，带同一会话 Cookie + Referer 请求，解 JSONP 与
base64/zlib 压缩的单元格块，输出标题、工作表清单与可读单元格文本。

退出码: 0=成功；2=确实需要登录或权限不足；1=其他错误。
"""

import base64
import json
import re
import sys
import urllib.error
import urllib.request
import http.cookiejar
import zlib

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
CJK = re.compile(r"[\u4e00-\u9fff]")
HEX = re.compile(r"^[0-9A-Fa-f]{6,8}[\W_]*$")
FONT = re.compile(r"YaHei|SimSun|SimHei|Tahoma|Times New Roman|Calibri|Arial|"
                  r"MoolBoran|Plantagenet|Estrangelo|Microsoft|新細明體|宋体", re.I)
TOKEN = re.compile(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffefA-Za-z0-9"
                   r"\s\(\)（）\[\]【】<>《》、，。；：:！!？?\-_/×*+=%&.'\"#@]{2,}")


def fetch(opener, url, referer=None):
    headers = {"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9"}
    if referer:
        headers["Referer"] = referer
    req = urllib.request.Request(url, headers=headers)
    with opener.open(req, timeout=30) as resp:
        return resp.status, resp.read().decode("utf-8", "replace")


def decode_chunk(value):
    """把 base64(+zlib) 的 workbook / related_sheet 解为原始字节。"""
    if not isinstance(value, str) or len(value) < 20:
        return b""
    try:
        raw = base64.b64decode(value)
        if raw[:1] in (b"x", b"X") or raw[:2] in (b"\x78\x9c", b"\x78\x01", b"\x78\xda"):
            try:
                raw = zlib.decompress(raw)
            except zlib.error:
                pass
        return raw
    except Exception:
        return b""


def extract_texts(raw):
    """从解压后的二进制块中按出现顺序提取人类可读文本。"""
    text = raw.decode("utf-8", "ignore")
    out = []
    for m in TOKEN.finditer(text):
        s = m.group(0).strip()
        if len(s) < 2 or HEX.match(s) or FONT.search(s):
            continue
        has_cjk = bool(CJK.search(s))
        # 无中文的碎片基本是字体/色值/语言码等样式表噪声，只保留技术字段名/英文短语
        if not has_cjk and not (len(s) >= 4 and re.search(r"[_\- ]", s)
                                and not re.match(r"^[0-9A-Fa-f]{6}", s)):
            continue
        # 去掉 protobuf 字段边界粘在文本首尾的孤立字节
        s = re.sub(r"^(?:[\x00-\x1f\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]+"
                   r"|[\dA-Za-z]{1,2}(?=[\u4e00-\u9fff]))", "", s)
        s = re.sub(r"(?<=[\u4e00-\u9fff])(?:[\x00-\x1f\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]+"
                   r"|[\dA-Za-z]{1,2})$", "", s)
        s = re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f]+", " ", s)).strip()
        if len(s) < 2 or not re.search(r"[\u4e00-\u9fffA-Za-z0-9]", s):
            continue
        if not out or out[-1] != s:
            out.append(s)
    return out


def walk(node, texts):
    """递归收集所有 base64/zlib 压缩块中的文本。"""
    if isinstance(node, dict):
        for k, v in node.items():
            if k in ("workbook", "related_sheet", "text", "delta") and isinstance(v, str):
                texts.extend(extract_texts(decode_chunk(v)))
            else:
                walk(v, texts)
    elif isinstance(node, list):
        for item in node:
            walk(item, texts)


def main():
    if len(sys.argv) < 2 or "docs.qq.com" not in sys.argv[1]:
        print("用法: python fetch-docs-qq.py \"<docs.qq.com/sheet/URL>\"", file=sys.stderr)
        return 1
    page_url = sys.argv[1]
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

    try:
        status, html = fetch(opener, page_url)
    except urllib.error.HTTPError as e:
        print(f"PAGE_HTTP_ERROR {e.code}", file=sys.stderr)
        return 2 if e.code in (401, 403) else 1
    except Exception as e:
        print(f"PAGE_ERROR {e}", file=sys.stderr)
        return 1

    title = re.search(r"<title>(.*?)</title>", html, re.S)
    title = title.group(1).strip() if title else ""
    tabs = re.search(r'id="footerDomStr"[^>]*>(.*?)</div>', html, re.S)
    sheet_names = []
    if tabs:
        try:
            sheet_names = [x.get("name") for x in json.loads(tabs.group(1))]
        except Exception:
            pass

    m = re.search(r'//docs\.qq\.com/dop-api/opendoc\?[^"\'<>]+', html)
    if not m:
        print("OPENDOC_URL_NOT_FOUND（页面结构可能已变化，改用浏览器渲染抓取）", file=sys.stderr)
        return 1
    api = "https:" + m.group(0).replace("&amp;", "&")

    try:
        code, body = fetch(opener, api, referer=page_url)
    except urllib.error.HTTPError as e:
        print(f"NEED_LOGIN_OR_DENIED: opendoc returned HTTP {e.code}", file=sys.stderr)
        return 2

    # 解 JSONP: clientVarsCallback({...});
    payload = re.sub(r"^\s*[A-Za-z_$][\w$]*\s*\(", "", body.strip())
    payload = re.sub(r"\)\s*;?\s*$", "", payload)
    try:
        data = json.loads(payload)
    except Exception as e:
        print(f"JSONP_PARSE_FAILED: {e}", file=sys.stderr)
        return 1

    cv = data.get("clientVars", {}) or {}
    if code == 200 and (cv.get("isLogin") is False and "collab_client_vars" not in cv):
        print("NEED_LOGIN: opendoc 未返回表格数据", file=sys.stderr)
        return 2

    body_data = data.get("bodyData", {}) or {}
    print(f"# {title or body_data.get('initialTitle', '')}")
    if body_data.get("lastSaveTimestamp"):
        print(f"最后保存: {body_data['lastSaveTimestamp']}")
    if sheet_names:
        print("工作表: " + " | ".join(sheet_names))

    texts = []
    iat = (cv.get("collab_client_vars", {}) or {}).get("initialAttributedText", {}) or {}
    walk(iat.get("text", []), texts)
    if not texts:
        walk(data, texts)

    if not texts:
        print("NO_CELLS_EXTRACTED（可能确需登录或单元格块格式已变化，改用浏览器渲染抓取）",
              file=sys.stderr)
        return 2

    print(f"\n## 单元格文本（共 {len(texts)} 段）\n")
    for s in texts:
        print(s)
    return 0


if __name__ == "__main__":
    sys.exit(main())
