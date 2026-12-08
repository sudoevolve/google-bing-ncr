# -*- coding: utf-8 -*-
"""
生成扩展图标：蓝色圆角方块 + 白色地球经纬线 + 右下角绿色锁定点。

执行：python tools/make_icons.py
"""

import os
from PIL import Image, ImageDraw

SIZES = (16, 48, 128)
SS = 8  # 超采样倍数，先画大图再缩小，避免锯齿


def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def draw_icon(px):
    s = px * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 1) 竖向渐变背景（Google 蓝 -> 亮蓝）
    top, bottom = (21, 101, 192), (66, 165, 245)
    for y in range(s):
        t = y / max(s - 1, 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,)
        d.line([(0, y), (s, y)], fill=color)

    # 2) 地球：外圆，线条随尺寸调整
    tiny = px <= 16
    cx = cy = s / 2
    r = s * (0.315 if tiny else 0.295)
    lw = max(int(s * (0.085 if tiny else 0.052)), 2)
    white = (255, 255, 255, 255)

    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=white, width=lw)
    # 赤道（横向贯穿）
    d.line([(cx - r + lw * 0.4, cy), (cx + r - lw * 0.4, cy)], fill=white, width=lw)

    if not tiny:
        # 中央经线（窄椭圆）+ 上下两条纬线：小尺寸下会糊成一团，只有大尺寸才画
        er = r * 0.42
        d.ellipse([cx - er, cy - r, cx + er, cy + r], outline=white, width=lw)
        for k in (0.52, -0.52):
            yy = cy + r * k
            half = (r * r - (r * k) ** 2) ** 0.5
            d.line([(cx - half, yy), (cx + half, yy)], fill=white, width=lw)

    # 3) 右下角绿点：表示"已锁定区域"
    dr = s * 0.155
    dx, dy = s * 0.755, s * 0.755
    d.ellipse([dx - dr - s * 0.022, dy - dr - s * 0.022,
               dx + dr + s * 0.022, dy + dr + s * 0.022], fill=(255, 255, 255, 255))
    d.ellipse([dx - dr, dy - dr, dx + dr, dy + dr], fill=(34, 160, 107, 255))

    # 4) 圆角裁剪 + 缩放到目标尺寸
    img.putalpha(rounded_mask(s, int(s * 0.23)))
    return img.resize((px, px), Image.LANCZOS)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(root, "icons")
    os.makedirs(out_dir, exist_ok=True)

    for px in SIZES:
        path = os.path.join(out_dir, "icon%d.png" % px)
        draw_icon(px).save(path, "PNG")
        print("已生成 %s (%dx%d)" % (path, px, px))


if __name__ == "__main__":
    main()
