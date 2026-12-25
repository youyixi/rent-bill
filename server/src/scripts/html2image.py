#!/usr/bin/env python3.11
# -*- coding: utf-8 -*-
"""从 stdin 读取 HTML，先渲染为 PDF 再转 PNG，输出到 stdout。
与 html2pdf.py 共用同一份 HTML 与 WeasyPrint 渲染，视觉一致。
图片版：宽度保持 A4（由 @page A4 portrait 决定），高度按内容自适应——
渲染后裁掉底部多余空白，但保留约一个房间卡片高度的留白（由 HTML 的
data-bottom-pad 指定，默认 105px），避免底部看起来像被截断。
多页 PDF 时输出 ZIP（内含每页 PNG），单页时直接输出 PNG。
"""
import io
import re
import sys
import zipfile
from PIL import Image, ImageChops
from weasyprint import HTML
from pdf2image import convert_from_bytes

PNG_DPI = 150
# 默认底部留白（像素）：约等于一个房间卡片高度，避免底部像被截断
DEFAULT_BOTTOM_PAD_PX = 105


def detect_bottom_pad(html):
    """从 HTML 的 data-bottom-pad 读取建议留白（水电合并更高）。"""
    m = re.search(r'data-bottom-pad="(\d+)"', html or '')
    if not m:
        return DEFAULT_BOTTOM_PAD_PX
    try:
        return max(DEFAULT_BOTTOM_PAD_PX, int(m.group(1)))
    except ValueError:
        return DEFAULT_BOTTOM_PAD_PX


def trim_bottom_blank(img, bottom_pad):
    """去掉图片底部的纯白空白，宽度不变、高度自适应内容，底部保留约一个房间高度的留白。"""
    rgb = img.convert('RGB')
    # 与纯白做差分，得到非白内容的包围盒；差值<=2 视为空白，容忍轻微压缩噪点
    diff = ImageChops.difference(rgb, Image.new('RGB', rgb.size, (255, 255, 255)))
    mask = diff.point(lambda p: 0 if p <= 2 else 255).convert('L')
    bbox = mask.getbbox()
    if not bbox:
        return img
    bottom = bbox[3] + bottom_pad
    if bottom >= img.height:
        return img
    return img.crop((0, 0, img.width, bottom))


def main():
    raw = sys.stdin.buffer.read()
    html = raw.decode('utf-8')
    pdf = HTML(string=html, base_url='.').write_pdf()
    images = convert_from_bytes(pdf, dpi=PNG_DPI)
    if not images:
        raise RuntimeError('图片生成失败：没有可转换的页面')

    bottom_pad = detect_bottom_pad(html)
    images = [trim_bottom_blank(im, bottom_pad) for im in images]

    if len(images) == 1:
        buf = io.BytesIO()
        images[0].save(buf, format='PNG')
        sys.stdout.buffer.write(buf.getvalue())
    else:
        zbuf = io.BytesIO()
        with zipfile.ZipFile(zbuf, 'w', zipfile.ZIP_DEFLATED) as zf:
            for idx, img in enumerate(images, 1):
                ib = io.BytesIO()
                img.save(ib, format='PNG')
                zf.writestr(f'抄表公示-{idx}.png', ib.getvalue())
        sys.stdout.buffer.write(zbuf.getvalue())


if __name__ == '__main__':
    main()
