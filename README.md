# tab-organizer

<img src="docs/tab-organizer-t.png" alt="tab-organizer 的渐变小写 t Logo" width="64" height="64">

把 Chrome 新标签页变成标签页和书签整理台。左侧按 Chrome 原生页签分组和网站列出已打开页面，右侧按自建分组和网站整理书签。

需要 **Chrome 130 或更新版本**。源码可直接作为未打包扩展加载，无需安装依赖或构建。

## 让你的 Agent 帮你安装

把下面这段话复制给 Codex、Claude Code 或其他能在你电脑上操作文件的 Agent。

> 请在我的电脑上安装 Chrome 扩展 tab-organizer。把 https://github.com/creole12138/tab-organizer 克隆到一个我可以长期保留的本地目录，确认仓库根目录有 `manifest.json`。如果已经安装过，请先确认 Chrome 当前加载的扩展目录，然后更新原目录，保留现有的书签分组。
>
> 如果你能操作我当前使用的 Chrome，请打开 `chrome://extensions`，开启「开发者模式」，选择「加载已解压的扩展程序」，选中包含 `manifest.json` 的仓库根目录。更新已有扩展时，在扩展卡片上点「重新加载」即可。
>
> 如果你无法操作本机 Chrome 或文件选择器，请把扩展目录的绝对路径和需要我点击的步骤发给我。远程 Agent 可以帮我检查源码；安装需要在运行 Chrome 的那台电脑上操作。最后请打开一个新标签页，确认能看到「已打开的标签页」和「我的书签」。如果 Chrome 询问是否保留新标签页的更改，请提示我选择「保留更改」。

**安装后的新标签页**

![tab-organizer 新标签页，左侧是按 Chrome 分组和网站整理的标签页，右侧是书签分组](docs/new-tab.png)

截图来自实际运行的扩展，使用示例标签页和书签。

<details>
<summary>查看深色模式</summary>

![tab-organizer 深色模式](docs/new-tab-dark.png)

</details>

## 手动安装

1. 在 GitHub 点 **Code → Download ZIP** 并解压，或运行：

   ```sh
   git clone https://github.com/creole12138/tab-organizer.git
   ```

2. 在 Chrome 地址栏输入 `chrome://extensions`，开启右上角的**开发者模式**。
3. 点**加载已解压的扩展程序**，选中包含 `manifest.json` 的文件夹。这个文件夹需要保留在原路径。
4. 按 **⌘T**（macOS）或 **Ctrl+T**（Windows / Linux）打开新标签页。如果 Chrome 提示新标签页已更改，选择**保留更改**。

## 使用

- **切换外观**：两栏上方的「外观」对整个新标签页生效，默认跟随系统。也可以手动选择浅色或深色，选择会保留在当前 Chrome 配置中。
- **找回页面**：点击左栏的页面标题，切换到已经打开它的窗口和标签页。
- **关闭页面**：点页面右侧的「×」关闭一个标签页。完整网址相同的页面会在同一分组下合并显示。点「关闭 N 个重复页面」，可关闭多余副本并保留一个。
- **整理书签**：点「存为书签」，可选择已有分组或新建分组并保存。也可以在右栏分组中点「＋ 添加书签」，手动填网址和可选名称。
- **改名或删除**：点铅笔修改分组名称。点书签分组的「×」删除分组；分组有内容时，Chrome 会要求确认，确认后会连同组内书签一起删除。

书签保存在 Chrome 原生书签的 `tab-organizer` 文件夹中。手动添加网址且未填写名称时，扩展优先使用已知网页标题，也可能请求访问该站点以读取标题。无法取得标题时使用域名。

## 更新和停用

在原来加载的目录中运行 `git pull --ff-only`，或把新版解压后覆盖到同一个目录，然后到 `chrome://extensions` 点击**重新加载**。如需恢复 Chrome 原来的新标签页，在同一页面停用扩展。

Geist 字体随扩展附带，许可见 [SIL Open Font License](fonts/OFL.txt)。
