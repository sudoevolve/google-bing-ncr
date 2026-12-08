# -*- coding: utf-8 -*-
"""
构建脚本（单一数据源）

用途：
  1. 维护 Google 各国域名的唯一清单
  2. 生成 domains.js（供 background.js 在运行时拼正则）
  3. 生成 manifest.json（host_permissions 必须静态声明，不能运行时追加）

改完域名后执行：
  python tools/build.py
"""

import json
import os

# ---------------- Google 各国/地区域名后缀（google.<cc>） ----------------

APAC = [
    "com.hk", "com.tw", "com.cn", "cn", "com.sg", "com.my", "com.ph", "com.vn",
    "co.th", "com.pk", "com.bd", "com.np", "com.lk", "co.jp", "co.kr", "co.in",
    "co.id", "com.au", "co.nz", "com.mm", "com.kh",
]

EUROPE = [
    "co.uk", "de", "fr", "es", "it", "nl", "be", "at", "ch", "se", "no", "dk",
    "fi", "pl", "cz", "sk", "hu", "ro", "bg", "hr", "si", "rs", "gr", "pt",
    "ie", "is", "lt", "lv", "ee", "lu", "ru", "com.ua", "by", "com.tr", "com.cy",
]

MEA = [
    "ae", "com.sa", "com.eg", "co.za", "co.ke", "com.ng", "com.gh", "co.ma",
    "com.qa", "com.kw", "com.bh", "com.om", "com.jo", "com.lb", "com.iq",
]

AMERICAS = [
    "ca", "com.mx", "com.br", "com.ar", "com.co", "com.pe", "com.ve", "com.cl",
    "com.ec", "com.uy", "com.py", "com.bo", "com.do", "com.gt", "com.sv",
    "com.hn", "com.ni", "com.pa", "com.cr",
]

GOOGLE_CC = APAC + EUROPE + MEA + AMERICAS

# 去重并保序
seen = set()
GOOGLE_CC = [c for c in GOOGLE_CC if not (c in seen or seen.add(c))]

HOST_PERMISSIONS = (
    ["*://*.google.com/*"]  # 用于写入 /ncr 标记
    + ["*://*.google.%s/*" % cc for cc in GOOGLE_CC]
    + ["*://*.bing.com/*"]
)

MANIFEST = {
    "manifest_version": 3,
    "name": "无国界搜索 · Google / Bing 防区域跳转",
    # 图标下方的窄空间用短名；Edge 校验器限制 12 字符，超了会报
    # short_name has exceeded the maximum length of 12
    "short_name": "无国界搜索",
    "version": "1.0.0",
    "description": (
        "阻止 Google 跳转到本地域名（等效 ncr）、阻止 Bing 跳转到 cn.bing.com，"
        "始终停留在 google.com 与国际版 bing.com。"
    ),
    "minimum_chrome_version": "101",
    "permissions": ["declarativeNetRequest", "cookies", "storage"],
    "host_permissions": HOST_PERMISSIONS,
    "background": {"service_worker": "background.js"},
    "action": {
        "default_title": "无国界搜索",
        "default_popup": "popup.html",
        "default_icon": {
            "16": "icons/icon16.png",
            "48": "icons/icon48.png",
            "128": "icons/icon128.png",
        },
    },
    "icons": {
        "16": "icons/icon16.png",
        "48": "icons/icon48.png",
        "128": "icons/icon128.png",
    },
}

DOMAINS_JS = """/* 本文件由 tools/build.py 自动生成，请勿手工修改。
 * 修改方式：编辑 tools/build.py 中的域名清单，然后运行
 *   python tools/build.py
 */

// Google 各国/地区域名后缀，例如 "com.hk" 对应 google.com.hk
const GOOGLE_CC = %s;

// 需要重定向的 Bing 中国站主机
const BING_CN_HOST = "cn.bing.com";
// 重定向目标主机
const BING_GLOBAL_HOST = "www.bing.com";
"""


# 商店（Chrome / Edge）对 manifest 文本字段的硬性上限，单位是字符数。
# 这些限制只在提交时由商店校验器检查，本地不校验就会像 short_name 那样，
# 打完包上传才被打回来。所以在这里前置拦截。
FIELD_LIMITS = {
    "name": 45,
    "short_name": 12,
    "description": 132,
}


def validate_manifest(manifest: dict) -> None:
    """在写盘前校验字段长度，避免产物被商店校验器拒绝。"""
    problems = []
    for key, limit in FIELD_LIMITS.items():
        value = manifest.get(key, "")
        if len(value) > limit:
            problems.append(
                "  %s 长度 %d，超过上限 %d：%s" % (key, len(value), limit, value)
            )
    if problems:
        raise SystemExit("manifest 字段长度不合规：\n" + "\n".join(problems))


def main() -> None:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

    # 0) 先校验，不合规就不产出任何文件
    validate_manifest(MANIFEST)

    # 1) domains.js
    js_lines = json.dumps(GOOGLE_CC, ensure_ascii=False, indent=2)
    js_path = os.path.join(root, "domains.js")
    with open(js_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(DOMAINS_JS % js_lines)

    # 2) manifest.json
    mf_path = os.path.join(root, "manifest.json")
    with open(mf_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(MANIFEST, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print("已生成：")
    print("  %s  （%d 个域名后缀）" % (js_path, len(GOOGLE_CC)))
    print("  %s  （%d 条 host_permissions）" % (mf_path, len(HOST_PERMISSIONS)))


if __name__ == "__main__":
    main()
