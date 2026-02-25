# KindleWebDown

从 Kindle 网页版（read.amazon.co.jp）提取并下载杂志页面的图片，支持单页/双页布局、合并下载与自动批量抓取。

## 功能

- **图片提取**：在 Kindle 云阅读器页面提取当前可见的高清图片（data URL 大图）
- **单页/双页布局**：单页布局一屏 2 张图；双页布局一屏 4 张图（左右各 2 张），脚本会区分当前页与下一页，左右页码与 part 编号独立
- **下载模式**：
  - **原图**：按页与 part 保存为 `page_001_part1_宽x高.jpg`，可用 Python 脚本后续合并
  - **合并**：将同一页多张图上下拼接为一张 PNG 下载
- **自动抓取**：指定起始/结束页与间隔时间，自动翻页并下载；双页布局时一次抓两页并正确翻页 (+2)
- **目录选择**：支持 File System Access API（Chrome/Edge）选择保存目录，无需每次确认

## 环境要求

- 浏览器：Chrome / Edge（推荐，支持选择目录）或其它支持 Tampermonkey 的浏览器
- 扩展：[Tampermonkey](https://www.tampermonkey.net/)
- 使用合并脚本时：Python 3 + Pillow（`pip install Pillow`）

## 安装

1. 安装 Tampermonkey 扩展
2. 打开 [kindle_extractor.user.js](kindle_extractor.user.js)，复制全部内容，在 Tampermonkey 中「添加新脚本」并粘贴保存；或直接点击该脚本文件的「 Raw 」链接由 Tampermonkey 识别安装
3. 访问 https://read.amazon.co.jp/ 并打开一本杂志，页面加载后左侧会出现「Kindle 图片提取器」面板

## 使用

**重要**：请优先在 Kindle 阅读器内设置为 **单页布局** 后再执行提取。双页布局存在页码错误等未知问题，仅在单页不可用时再考虑使用。

- **下载**：选择「下载原图」或「下载合并图」后点击「下载」，或按键盘 **E** 键
- **下一页**：点击「下一页」或手动翻页
- **选择下载目录**：点击「选择下载目录」后选择文件夹（支持时），之后下载将直接写入该目录
- **自动提取**：设置起始页、结束页、间隔（秒），点击「自动提取」；可随时点击「停止」

## 合并原图（merge.py）

若使用「下载原图」并得到多张 `page_XXX_partN_宽x高.jpg`，可用脚本按页合并为一张图：

```bash
# 合并当前目录下所有 page_*_part*.jpg，输出到 ./output
python3 merge.py

# 合并指定目录
python3 merge.py /path/to/images
```

输出为 `output/page_001.png` 等，按 part 顺序上下拼接，无损 PNG。

## 文件说明

| 文件 | 说明 |
|------|------|
| `kindle_extractor.user.js` | 主脚本（推荐），含单页/双页布局、合并模式双页下载、翻页步进等逻辑 |
| `merge.py` | 将按页分 part 的 jpg 合并为单张 PNG |

## 注意事项

- 仅支持 **https://read.amazon.co.jp/**（日本亚马逊 Kindle 云阅读）。若需支持其它域名，可自行修改脚本 `@match` 并测试
- 页码依赖页面上的 “Location X of Y” 文案；若无法读取则通过内容指纹变化推断翻页，双页布局时按 +2 推进
- 请仅对您拥有阅读权限的内容使用，遵守 Amazon 服务条款与当地法律

## 许可证

MIT License. 仅供学习与个人使用。
