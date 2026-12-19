# Memory Augmentation for ChatGPT Desktop/Codex

## 使用记忆增强 for ChatGPT Desktop/Codex

从 Codex 侧栏打开「记忆」。在两个 Markdown 输入框中分别编辑或预览，点击「保存」或按 Ctrl+S（macOS 用 ⌘S）一次保存两栏和携带量。

- **重要记忆**每次对话优先完整加载，适合助手的称呼、语气、协作习惯等个性化偏好。旧版「必须回应」记录会出现在这里。
- **普通记忆**默认每次自动携带前 15,000 字，超出部分按需读取。旧版普通记录和置顶记录会出现在这里。

在「普通记忆」输入框下方调整自动携带量。字数按 Markdown 原文计算，包括空格、换行和 Markdown 标记。设为 0 时普通记忆全部按需读取。助手可以通过 `read_memory_section` 按位置或关键词读取本地原文。

用 Markdown 二级标题（`## 标题`）分隔独立记忆。移动整条记忆时，请在一次保存中完成剪切和粘贴。同名记录难以区分时，分次编辑并保存。清空输入框并保存会清除相应分组的内容。若编辑期间另一会话修改了记忆，先复制草稿，再重新加载并合并修改。

同一会话中，记忆和携带量保持一致时会复用已加载的内容。会话缓存只记录会话标识和版本的摘要。

## 从市场根目录安装

启动器使用 Node.js 18 或更高版本，记忆服务使用 Python 3.10 或更高版本及其标准库。启动时会检查 Python 和 SQLite。找不到可用的解释器时，插件显示安装提示并取消该次记忆操作。安装 Python 并加入 PATH 后重新打开 Codex。

```sh
codex plugin marketplace add .
codex plugin add codex_memory_augmentation@rrrrrude-plugins-market
```

首次使用时请在 Codex 中审核插件的会话钩子和本地执行权限。数据库默认位于 `$CODEX_HOME/memory/codex_memory/memory.sqlite3`，不会写入项目目录，也不会上传网络。
