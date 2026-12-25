#!/usr/bin/env python3.11
# -*- coding: utf-8 -*-
"""从 stdin 读取 HTML，输出 PDF 到 stdout（供 Node 端调用）。"""
import sys
from weasyprint import HTML

def main():
    raw = sys.stdin.buffer.read()
    html = raw.decode('utf-8')
    pdf = HTML(string=html, base_url='.').write_pdf()
    sys.stdout.buffer.write(pdf)

if __name__ == '__main__':
    main()
