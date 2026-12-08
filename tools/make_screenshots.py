#!/usr/bin/env python3
"""生成商店素材：1280x800 截图 + 440x280 宣传图。

截图里的弹窗是用 headless Chrome 对真实 popup.html 渲染的，不是画出来的假界面。
流程：渲染弹窗 -> 裁掉底部空白 -> 缩放到目标尺寸 -> 合成到规范画布。

用法：
    python tools/make_screenshots.py
产出：
    dist/screenshots/01-ui-1280x800.png
    dist/screenshots/02-how-it-works-1280x800.png
    dist/screenshots/promo-440x280.png
"""

import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
SHOT_DIR = DIST / "screenshots"
TMP = DIST / "_shot"

CHROME = Path(r"C:/Program Files/Google/Chrome/Application/chrome.exe")
FONT_DIR = Path(r"C:/Windows/Fonts")

# 品牌色，与 popup.css 一致
BLUE = (26, 115, 232)
BLUE_DARK = (21, 88, 192)
INK = (22, 35, 58)
INK_SUB = (90, 107, 133)
LINE = (223, 230, 240)
WHITE = (255, 255, 255)


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / name), size)


def text_w(draw, s, f) -> int:
    box = draw.textbbox((0, 0), s, font=f)
    return box[2] - box[0]


# ---------------------------------------------------------------------------
# 1. 用真实 popup.html 渲染弹窗
# ---------------------------------------------------------------------------

def render_popup() -> Image.Image:
    if not CHROME.exists():
        raise SystemExit(f"找不到 Chrome：{CHROME}")

    TMP.mkdir(parents=True, exist_ok=True)

    # 弹窗依赖 chrome.* API，注入最小 mock 让它按默认设置渲染
    mock = (
        "<style>*{transition:none!important;animation:none!important}</style>"
        "<script>window.chrome={"
        "storage:{sync:{get:(d)=>Promise.resolve(Object.assign({},d)),set:()=>Promise.resolve()}},"
        "tabs:{create:()=>{}}};</script>"
    )
    html = (ROOT / "popup.html").read_text(encoding="utf-8")
    html = (
        html.replace('href="popup.css"', 'href="../extension/popup.css"')
        .replace('src="icons/icon48.png"', 'src="../extension/icons/icon48.png"')
        .replace('<script src="popup.js"></script>', mock + '<script src="../extension/popup.js"></script>')
    )
    harness = TMP / "popup-mock.html"
    harness.write_text(html, encoding="utf-8")

    shot = TMP / "popup@2x.png"
    cmd = [
        str(CHROME),
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=2",
        "--window-size=340,620",
        f"--screenshot={shot}",
        harness.as_uri(),
    ]
    subprocess.run(cmd, check=True, capture_output=True)

    img = Image.open(shot).convert("RGB")
    w, h = img.size
    px = img.load()

    # 弹窗高度由内容决定，底部会留白，这里裁到最后一个有内容的像素行
    def row_has_content(y: int) -> bool:
        for x in range(0, w, 3):
            if px[x, y] != WHITE:
                return True
        return False

    bottom = h - 1
    while bottom > 0 and not row_has_content(bottom):
        bottom -= 1
    return img.crop((0, 0, w, bottom + 1))


def rounded(img: Image.Image, radius: int) -> Image.Image:
    """把矩形图切成圆角，用于卡片外观"""
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, img.size[0] - 1, img.size[1] - 1], radius, fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def paste_with_shadow(canvas: Image.Image, card: Image.Image, pos) -> None:
    """贴卡片 + 一层柔和投影，让它在画布上有浮起来的感觉"""
    x, y = pos
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sh = Image.new("RGBA", card.size, (23, 43, 77, 70))
    mask = card.split()[-1]
    shadow.paste(sh, (x, y + 10), mask)
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    canvas.alpha_composite(shadow)
    canvas.alpha_composite(card, (x, y))


def gradient_bg(size, top, bottom) -> Image.Image:
    w, h = size
    img = Image.new("RGB", (1, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(h - 1, 1)
        d.point((0, y), tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return img.resize(size).convert("RGBA")


def soft_blob(canvas: Image.Image, center, radius, color) -> None:
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse(
        [center[0] - radius, center[1] - radius, center[0] + radius, center[1] + radius],
        fill=color,
    )
    canvas.alpha_composite(layer.filter(ImageFilter.GaussianBlur(radius // 2)))


def pill(canvas: Image.Image, box, radius: int, color) -> None:
    """半透明胶囊。

    注意：ImageDraw 直接往 RGBA 画布上画半透明色不会与背景混合，
    只会覆盖像素的 alpha，最后转 RGB 时就变成一块实色。
    必须先画在独立图层上再 alpha_composite。
    """
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle(box, radius, fill=color)
    canvas.alpha_composite(layer)


# ---------------------------------------------------------------------------
# 2. 主截图：弹窗 + 卖点
# ---------------------------------------------------------------------------

def shot_ui(popup: Image.Image) -> Image.Image:
    W, H = 1280, 800
    cv = gradient_bg((W, H), (240, 246, 255), (250, 252, 255))
    soft_blob(cv, (1080, 120), 300, (26, 115, 232, 26))
    soft_blob(cv, (180, 700), 260, (26, 115, 232, 18))

    d = ImageDraw.Draw(cv)
    x = 92

    # 标签胶囊
    f_chip = font("msyh.ttc", 22)
    label = "Chrome / Edge 扩展"
    cw = text_w(d, label, f_chip) + 34
    pill(cv, [x, 168, x + cw, 168 + 44], 22, (26, 115, 232, 28))
    d.text((x + 17, 168 + 9), label, font=f_chip, fill=BLUE)

    # 主标题
    f_h1 = font("msyhbd.ttc", 66)
    d.text((x, 236), "无国界搜索", font=f_h1, fill=INK)

    # 副标题（两行）
    f_sub = font("msyh.ttc", 28)
    d.text((x, 336), "Google 永远停在 google.com", font=f_sub, fill=INK_SUB)
    d.text((x, 382), "Bing 永远停在国际版 www.bing.com", font=f_sub, fill=INK_SUB)

    # 三个卖点
    f_bul = font("msyh.ttc", 24)
    bullets = [
        "90 个国家/地区域名，全部弹回国际站",
        "保留子域与查询参数，不破坏原页面",
        "规则在内核层拦截，不刷新、不闪烁",
    ]
    y = 470
    for b in bullets:
        d.ellipse([x, y + 8, x + 20, y + 28], fill=(34, 160, 107))
        d.line([(x + 5, y + 18), (x + 9, y + 23), (x + 15, y + 13)], fill=WHITE, width=3)
        d.text((x + 34, y), b, font=f_bul, fill=(70, 86, 110))
        y += 46

    # 右侧弹窗
    target_w = 452
    scale = target_w / popup.size[0]
    card = rounded(popup.resize((target_w, int(popup.size[1] * scale)), Image.LANCZOS), 26)
    card = card.resize(card.size, Image.LANCZOS)

    # 加一圈描边，避免白底弹窗融进浅色画布
    border = Image.new("RGBA", (card.size[0] + 2, card.size[1] + 2), LINE + (255,))
    border.paste(card, (1, 1), card)
    border = rounded(border.convert("RGB"), 27)

    paste_with_shadow(cv, border, ((W - border.size[0]) // 2 + 210, (H - border.size[1]) // 2))
    return cv.convert("RGB")


# ---------------------------------------------------------------------------
# 3. 第二张：工作原理
# ---------------------------------------------------------------------------

def shot_how_it_works() -> Image.Image:
    W, H = 1280, 800
    cv = gradient_bg((W, H), (250, 252, 255), (238, 244, 253))
    soft_blob(cv, (200, 140), 260, (26, 115, 232, 20))
    soft_blob(cv, (1120, 700), 280, (26, 115, 232, 20))

    d = ImageDraw.Draw(cv)
    f_h1 = font("msyhbd.ttc", 46)
    f_body = font("msyh.ttc", 24)
    f_mono = font("consola.ttf", 25)
    f_mono_dst = font("consola.ttf", 24)
    f_mono_s = font("consola.ttf", 22)
    f_tag = font("msyh.ttc", 20)

    d.text((90, 80), "工作原理", font=f_h1, fill=INK)
    d.text((90, 148), "浏览器内核层直接改写请求，页面加载前就完成替换", font=f_body, fill=INK_SUB)

    rows = [
        ("Google", "www.google.com.hk/search?q=rust", "www.google.com/search?q=rust"),
        ("Bing", "cn.bing.com/search?q=rust", "www.bing.com/search?q=rust"),
    ]

    y = 240
    for tag, src, dst in rows:
        # 行标签
        pill(cv, [90, y + 16, 90 + 92, y + 16 + 40], 20, (26, 115, 232, 30))
        d.text((90 + 18, y + 23), tag, font=f_tag, fill=BLUE)

        # 原地址框
        bw = 415
        d.rounded_rectangle([210, y, 210 + bw, y + 72], 14, fill=WHITE, outline=LINE, width=2)
        d.text((232, y + 22), src, font=f_mono_s, fill=(120, 132, 150))

        # 箭头
        ax = 210 + bw + 26
        d.line([(ax, y + 36), (ax + 76, y + 36)], fill=BLUE, width=4)
        d.polygon([(ax + 76, y + 26), (ax + 96, y + 36), (ax + 76, y + 46)], fill=BLUE)
        d.text((ax + 4, y + 48), "重定向", font=font("msyh.ttc", 17), fill=BLUE_DARK)

        # 目标地址框
        tx = ax + 112
        tw = 430
        d.rounded_rectangle([tx, y, tx + tw, y + 72], 14, fill=(240, 248, 255), outline=(26, 115, 232), width=2)
        d.text((tx + 22, y + 22), dst, font=f_mono_dst, fill=(20, 60, 130))

        y += 132

    # 底部说明
    d.line([(90, 560), (1190, 560)], fill=LINE, width=2)
    f_note = font("msyh.ttc", 22)
    notes = [
        "规则由 declarativeNetRequest 下发，共 90 个地区域名，按 6 个一组拆分成多条",
        "只作用于顶层导航（main_frame），不影响页面内的子资源请求",
        "关闭开关即撤销规则，不需要重启浏览器",
    ]
    ny = 596
    for n in notes:
        d.ellipse([90, ny + 9, 90 + 10, ny + 19], fill=BLUE)
        d.text((116, ny), n, font=f_note, fill=(88, 104, 128))
        ny += 46

    return cv.convert("RGB")


# ---------------------------------------------------------------------------
# 4. 宣传图 440x280
# ---------------------------------------------------------------------------

def promo_tile() -> Image.Image:
    W, H = 440, 280
    cv = gradient_bg((W, H), (26, 115, 232), (21, 88, 192))
    soft_blob(cv, (400, 30), 160, (255, 255, 255, 34))
    soft_blob(cv, (40, 270), 150, (255, 255, 255, 22))

    d = ImageDraw.Draw(cv)
    # 图标自带浅色渐变底，直接压在深蓝上边界会糊，垫一层半透明白做过渡
    pill(cv, [30, 34, 30 + 92, 34 + 92], 24, (255, 255, 255, 46))

    icon = Image.open(ROOT / "icons" / "icon128.png").convert("RGBA").resize((72, 72), Image.LANCZOS)
    cv.alpha_composite(icon, (40, 44))

    d.text((134, 46), "无国界搜索", font=font("msyhbd.ttc", 34), fill=WHITE)
    d.text((135, 92), "No Country Redirect", font=font("segoeui.ttf", 19), fill=(214, 231, 255))

    d.text((38, 152), "Google → google.com", font=font("segoeui.ttf", 22), fill=WHITE)
    d.text((38, 186), "Bing → www.bing.com", font=font("segoeui.ttf", 22), fill=WHITE)
    d.text((38, 226), "阻断按国家自动跳转", font=font("msyh.ttc", 19), fill=(206, 226, 252))

    return cv.convert("RGB")


def main() -> int:
    SHOT_DIR.mkdir(parents=True, exist_ok=True)

    popup = render_popup()
    print(f"弹窗渲染完成：{popup.size[0]}x{popup.size[1]} (2x)")

    jobs = [
        ("01-ui-1280x800.png", shot_ui(popup)),
        ("02-how-it-works-1280x800.png", shot_how_it_works()),
        ("promo-440x280.png", promo_tile()),
    ]
    for name, img in jobs:
        out = SHOT_DIR / name
        img.save(out, "PNG", optimize=True)
        print(f"  {name:<32} {img.size[0]}x{img.size[1]}  {out.stat().st_size // 1024} KB")

    # 中间产物不留
    for f in TMP.glob("*"):
        f.unlink()
    TMP.rmdir()
    return 0


if __name__ == "__main__":
    sys.exit(main())
