"""
mitmproxy addon — 从微信小程序登录流量中自动提取 OpenId。

用法：
  mitmweb --listen-port 8888 --web-port 8889 -s openid-capture-addon.py

输出：
  tools/mitm/captured-openids.jsonl（每行一条 JSON 记录）

安全说明：
  - 只记录候选 OpenId 和必要元数据
  - 不记录完整请求/响应体
  - 抓取完成后请关闭 mitmweb 并移除系统代理
"""

import json
import os
import re
import time
from pathlib import Path
from urllib.parse import urlparse, parse_qs, urlencode, urlunparse

from mitmproxy import http, ctx

# 输出文件：优先读取环境变量 CSUFT_OPENID_CAPTURE_FILE
_output_path = os.environ.get("CSUFT_OPENID_CAPTURE_FILE")
if _output_path:
    OUTPUT_FILE = Path(_output_path)
    # 确保父目录存在
    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
else:
    OUTPUT_FILE = Path(__file__).with_name("captured-openids.jsonl")

# 匹配关键词（URL 路径或完整 URL）
URL_KEYWORDS = [
    "openid",
    "openId",
    "getOpenidByJsCode",
    "getOpenId",
    "wxlogin",
    "simp.csuft.edu.cn",
]

# OpenId 提取正则（按优先级）
OPENID_PATTERNS = [
    # JSON: "openid": "xxx" 或 "openId": "xxx"
    re.compile(r'''["']openid["']\s*:\s*["']([a-zA-Z0-9_-]{20,64})["']''', re.IGNORECASE),
    # URL query: openid=xxx 或 openId=xxx
    re.compile(r'[?&](?:openid|openId)=([a-zA-Z0-9_-]{20,64})(?:&|#|$)', re.IGNORECASE),
    # data=xxx 中疑似 OpenId 的长 base62 字符串
    re.compile(r'''["']data["']\s*:\s*["']([a-zA-Z0-9_-]{20,64})["']''', re.IGNORECASE),
]


def extract_openid(text: str) -> tuple[str | None, str | None]:
    """从文本中提取 OpenId。返回 (candidate, matched_pattern)。"""
    if not text:
        return None, None
    for pattern in OPENID_PATTERNS:
        match = pattern.search(text)
        if match:
            return match.group(1), pattern.pattern[:40]
    return None, None


def sanitize_url(url: str) -> str:
    """脱敏 URL：将 query string 中敏感参数值替换为 REDACTED。"""
    SENSITIVE_KEYS = {"openid", "openId", "token", "code", "session", "key", "secret", "sign", "password"}

    try:
        parsed = urlparse(url)
        if not parsed.query:
            return url if len(url) <= 200 else url[:200] + "..."

        params = parse_qs(parsed.query, keep_blank_values=True)
        redacted_params = {}
        for k, v in params.items():
            if k.lower() in {s.lower() for s in SENSITIVE_KEYS}:
                redacted_params[k] = ["REDACTED"]
            else:
                redacted_params[k] = v

        new_query = urlencode(redacted_params, doseq=True)
        clean = urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, new_query, parsed.fragment))

        if len(clean) <= 200:
            return clean
        return clean[:200] + "..."
    except Exception:
        # If URL parsing fails, fallback to simple truncation
        if len(url) <= 200:
            return url
        return url[:200] + "..."


def write_candidate(timestamp: str, source: str, url: str,
                    candidate_openid: str, matched_field: str):
    """追加一条候选记录到 jsonl 文件。"""
    record = {
        "timestamp": timestamp,
        "source": source,
        "url": sanitize_url(url),
        "candidateOpenId": candidate_openid,
        "matchedField": matched_field[:80],
    }
    try:
        with open(OUTPUT_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
    except OSError as e:
        ctx.log.error(f"Failed to write captured-openids.jsonl: {e}")


def matches_keyword(url: str) -> bool:
    """检查 URL 是否包含抓取关键词。"""
    url_lower = url.lower()
    return any(kw.lower() in url_lower for kw in URL_KEYWORDS)


class OpenIdCaptureAddon:
    """mitmproxy addon：拦截流量并提取 OpenId。"""

    def request(self, flow: http.HTTPFlow) -> None:
        url = flow.request.pretty_url

        if not matches_keyword(url):
            return

        ctx.log.info(f"[openid-addon] matched request: {sanitize_url(url)}")

        timestamp = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime())

        # 从 URL / query 提取
        candidate, pattern = extract_openid(url)
        if candidate:
            ctx.log.info(f"[openid-addon] Found OpenId in URL: {candidate[:10]}...")
            write_candidate(timestamp, "request_url", url, candidate, pattern or "")
            return

        # 从 request body 提取
        if flow.request.content:
            try:
                body = flow.request.content.decode("utf-8", errors="replace")
                candidate, pattern = extract_openid(body)
                if candidate:
                    ctx.log.info(f"[openid-addon] Found OpenId in request body: {candidate[:10]}...")
                    write_candidate(timestamp, "request_body", url, candidate, pattern or "")
            except Exception:
                pass

    def response(self, flow: http.HTTPFlow) -> None:
        url = flow.request.pretty_url

        if not matches_keyword(url):
            return

        ctx.log.info(f"[openid-addon] matched response: {sanitize_url(url)}")

        timestamp = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime())

        # 从 response body 提取
        if flow.response and flow.response.content:
            try:
                body = flow.response.content.decode("utf-8", errors="replace")
                candidate, pattern = extract_openid(body)
                if candidate:
                    ctx.log.info(f"[openid-addon] Found OpenId in response: {candidate[:10]}...")
                    write_candidate(timestamp, "response_body", url, candidate, pattern or "")
            except Exception:
                pass


addons = [OpenIdCaptureAddon()]
