#!/usr/bin/env python3
"""
Kindle 杂志图片合并脚本
根据新的命名规则合并图片：
- part1/part2 是当前页
- part3/part4 是当前页+1
按 part 顺序上下拼接，输出到同目录下的 output 文件夹。

用法:
    python3 merge.py              # 合并当前目录所有图片，输出到 ./output
    python3 merge.py /path/to/dir # 合并指定目录所有图片，输出到 /path/to/dir/output
"""

import os
import re
import glob
import sys

def extract_page_info(filename):
    """从文件名提取页码和 part 号"""
    # 文件名格式: page_001_part1_1358x960.jpg
    match = re.search(r'page_(\d+)_part(\d+)', filename)
    if match:
        return int(match.group(1)), int(match.group(2))
    return None, None

def merge_page(page_num, input_dir, output_dir):
    """合并指定页的图片到 output_dir"""
    pattern = os.path.join(input_dir, f"page_{str(page_num).zfill(3)}_part*.jpg")
    files = glob.glob(pattern)

    if not files:
        print(f"找不到 page_{str(page_num).zfill(3)} 的图片")
        return False

    # 按 part 号排序
    files.sort(key=lambda x: extract_page_info(os.path.basename(x))[1] or 0)

    print(f"找到 {len(files)} 张分片: {[os.path.basename(f) for f in files]}")

    from PIL import Image

    images = []
    for f in files:
        try:
            img = Image.open(f)
            images.append(img)
            print(f"  {os.path.basename(f)}: {img.size}")
        except Exception as e:
            print(f"  错误: {f} - {e}")

    if not images:
        return False

    out_name = f"page_{str(page_num).zfill(3)}.png"
    output_path = os.path.join(output_dir, out_name)

    if len(images) == 1:
        # PNG 无损
        images[0].save(output_path, format="PNG")
        print(f"已保存: {output_path}")
        return True

    # 2 张或 4 张：上下拼接（像素直接粘贴，无损）
    widths = [img.width for img in images]
    heights = [img.height for img in images]

    if len(set(widths)) > 1:
        print(f"警告: 图片宽度不一致 {widths}")

    total_height = sum(heights)
    max_width = max(widths)
    canvas = Image.new('RGB', (max_width, total_height), (255, 255, 255))
    y_offset = 0
    for img in images:
        canvas.paste(img, (0, y_offset))
        y_offset += img.height

    canvas.save(output_path, format="PNG")
    print(f"已保存: {output_path} ({os.path.getsize(output_path) / 1024 / 1024:.2f}MB)")
    return True

def main():
    input_dir = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
    output_dir = os.path.join(input_dir, "output")

    if not os.path.isdir(input_dir):
        print(f"错误: 目录不存在: {input_dir}")
        sys.exit(1)

    os.makedirs(output_dir, exist_ok=True)
    print(f"输入目录: {input_dir}")
    print(f"输出目录: {output_dir}\n")

    pattern = os.path.join(input_dir, "page_*_part*.jpg")
    files = glob.glob(pattern)
    page_nums = set()
    for f in files:
        page, _ = extract_page_info(os.path.basename(f))
        if page is not None:
            page_nums.add(page)
    page_nums = sorted(page_nums)

    if not page_nums:
        print("未找到 page_*_part*.jpg 图片")
        sys.exit(1)

    print(f"发现 {len(page_nums)} 页需要合并\n")
    for page in page_nums:
        merge_page(page, input_dir, output_dir)
    print("\n完成.")

if __name__ == "__main__":
    main()
