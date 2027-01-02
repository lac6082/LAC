# LAC — 本地大模型语音对话桌面端

LAC 是一个面向 Windows 的本地 AI 对话程序：通过 **Ollama** 运行本地大模型和语音识别模型，也支持接入第三方 OpenAI 兼容 API。程序采用桌面 WebView 界面，聊天记录、设置和知识库索引默认保存在本机。

## 最新功能：可选联网搜索 API、纯 CPU 推理与 P0/P1 体验升级

### 可选联网搜索 API（LangSearch）+ 结果筛选与缓存

LAC 内置的 Bing + 360 联网搜索不需要任何 Key，安装后即可使用。如果觉得内置搜索效果不够好，可以在「设置 → 联网搜索 API」里填入 **LangSearch** 的 API Key：

1. 到 [LangSearch](https://langsearch.com) 注册并获取 API Key（有免费额度）。
2. 打开 LAC 左下角「设置」，找到「联网搜索 API」区域，把 Key 粘贴到 `LangSearch API Key` 输入框，点击保存。
3. 之后开启顶部「联网 开」，搜索会优先调用 LangSearch API，返回更完整的网页正文。
4. **不填 Key 也能用**：Key 留空时使用 LAC 自带的内置联网搜索；如果 API 调用失败或额度用完，也会自动回退到内置搜索，不会因为 API 出错而无法联网。
5. **时间筛选与限定站点**：设置里可选「最近一天 / 一周 / 一月 / 一年」（仅对 LangSearch 生效），以及在「限定站点」填域名（如 `gov.cn`，两家引擎都生效）。
6. **10 分钟缓存**：同一搜索词短时间重复提问会命中缓存，不重复消耗 API 额度。
7. 回答上方的检索资料框会显示本次搜索来源（LangSearch / 内置 Bing + 360）、是否命中缓存、回退原因和筛选条件；不填 Key 或调用失败时一眼能看出走的是哪条路。
8. Key 只保存在本机 `LAC_data\settings.json` 中，不会上传到 GitHub；GitHub 分享版默认不包含任何 Key。

### 纯 CPU 推理

顶部「知识库」右侧新增「纯 CPU 开 / 纯 CPU 关」按钮：

- 点一下变成「纯 CPU 开」后，模型改用 **内存 + CPU** 运行（Ollama 请求带 `num_gpu: 0`），不占用显卡，适合显卡被游戏或其他程序占满、或者没有独立显卡的电脑；速度会比显卡推理慢。
- 右侧「性能监测」面板会同时切换为 CPU 模式：显示 **CPU 利用率**、**内存占用**、**CPU 功耗**、**CPU 风扇 / CPU 温度**，模型列表变为「内存中的模型」，底部趋势图为 CPU 利用率 / CPU 功耗。
- CPU 利用率、内存占用始终可用；CPU 风扇和 CPU 温度需要**以管理员身份运行 LAC**。普通权限下性能面板会显示「以管理员身份重启（读取 CPU 风扇 / 温度 / 功耗）」按钮，点击确认 UAC 后程序自动重启并以管理员身份读取真实传感器值。
- 再点一下「纯 CPU 关」恢复显卡推理，切换时正在运行的模型会重新载入到对应设备。

### 稳定性与对话体验升级（P0/P1）

- **带图 / 长上下文自动保护**：遇到 Ollama `exceed_context_size_error` 等上下文超限错误时，自动扩大 `num_ctx` 重试；仍超限时自动缩短上下文并关闭思考再重试一次。回答上方会出现一条浅蓝色提示说明已自动重试。
- **思考耗尽 / 空回答 / 无首字卡死保护**：只思考不出答案会自动关闭思考重试；长时间没有首字（GPU 120 秒 / CPU 300 秒）会自动缩小上下文快速重试；错误框提供「重试」「缩短上下文重试」「换个模型」按钮。
- **历史对话检索范围可视化**：默认向量检索**只检索当前对话**，不会串到其他历史对话。对话设置（顶部齿轮）新增两个开关：「本轮不检索历史对话知识库」和「允许检索其他历史对话（默认关闭）」。回答上方的知识库检索层会标明范围；知识库命中条目展开后显示文件路径与「第 N 段」。
- **模型管理**：设置里新增「模型管理」区——模型详情和列表显示显存适配提示（显存充足 / 可能不足 / 显存不够，含模型体积和当前可用显存）；「模型体检」检查当前对话模型、语音模型、向量模型是否齐全；「释放已加载对话模型」一键释放显存/内存（保留常驻语音和向量模型）；删除模型需二次确认，当前对话模型、语音模型、向量模型受保护。
- **知识库增量索引与过滤**：重建知识库时只重新读取新增或修改的文件，未变化文件直接复用旧文本块和向量；设置里可选忽略文件夹、单文件大小上限（默认 80 MB）、只读取指定扩展名。内置 OCR（RapidOCR + PyMuPDF）：图片（PNG/JPG 等）和扫描版 PDF 会自动识别文字，状态里会提示未识别/跳过的扫描件数量。
- **联网搜索增强**：10 分钟缓存、时间筛选、限定站点、自动回退原因显示、引擎与缓存状态展示。
- **对话操作增强**：侧边栏顶部可按标题/内容搜索历史对话；对话设置底部可导出 Markdown / TXT；用户消息可「编辑」后重发（替换原消息并重新生成后续回答）；任意一条助手回答都可「重新生成」「继续生成」「摘要本条」；代码块右上角新增「保存」按钮，可另存为对应扩展名文件。

## 下载安装

### 1. 下载文件

进入 **[Releases](https://github.com/lac6082/LAC/releases/tag/v2.5.0)** 下载下面 3 个文件（安装包因内置 OCR 组件体积增大到约 170 MB）：

| 文件 | 说明 |
| --- | --- |
| [LAC-Setup-2.5.0.exe](https://github.com/lac6082/LAC/releases/download/v2.5.0/LAC-Setup-2.5.0.exe) | LAC 主程序安装包，默认安装到 `D:\LACShare` |
| [LAC-Voice-Qwen3-ASR-0.6b.zip](https://github.com/lac6082/LAC/releases/download/v2.5.0/LAC-Voice-Qwen3-ASR-0.6b.zip) | 语音模型 Qwen3-ASR 0.6B（约 924 MB），**必须安装**；解压后文件夹名为 `语音模型_Qwen3-ASR-0.6b` |
| [LAC-Embedding-Qwen3-Embedding-0.6b.zip](https://github.com/lac6082/LAC/releases/download/v2.5.0/LAC-Embedding-Qwen3-Embedding-0.6b.zip) | 向量模型 Qwen3-Embedding 0.6B（约 582 MB），**必须安装**；解压后文件夹名为 `向量模型_Qwen3-Embedding-0.6b` |

> GitHub 仓库源码和 Release 提供的 LAC 分享版**固定使用 Qwen3-ASR 0.6B 语音模型**，不支持切换 1.7B 或其他语音模型；设置里的语音识别模型选项会锁定为 `frozenlab/qwen3-asr:0.6b`。

### 2. 安装 Ollama

先安装 [Ollama 官方 Windows 版](https://ollama.com/download/windows)。装好后右下角任务栏会出现 Ollama 图标。打开 LAC 时如果 Ollama 没有运行，LAC 会自动尝试启动它。

### 3. 安装 LAC 主程序

双击 `LAC-Setup-2.5.0.exe`，按提示安装。安装程序默认把 LAC 安装到 `D:\LACShare`，并创建桌面快捷方式「LAC 分享版」。

### 4. 安装语音模型（Qwen3-ASR 0.6B）

1. 右键右下角任务栏的 Ollama 图标，选择退出 Ollama。
2. 解压 `LAC-Voice-Qwen3-ASR-0.6b.zip`，打开解压后的 `语音模型_Qwen3-ASR-0.6b` 文件夹。
3. 双击文件夹里的 **`安装语音模型.bat`**。
4. 看到「安装完成！」后按任意键关闭窗口。
5. 重新打开 Ollama。

### 5. 安装向量模型（Qwen3-Embedding 0.6B）

1. 再次退出 Ollama。
2. 解压 `LAC-Embedding-Qwen3-Embedding-0.6b.zip`，打开解压后的 `向量模型_Qwen3-Embedding-0.6b` 文件夹。
3. 双击文件夹里的 **`安装向量模型.bat`**。
4. 看到「安装完成！」后按任意键关闭窗口。
5. 重新打开 Ollama。

### 6. 打开 LAC 开始使用

1. 双击桌面上的「LAC 分享版」。
2. 点击左下角「设置」。
3. 在「默认模型」里选择你要使用的对话模型；如果还没有对话模型，可以在设置里导入 GGUF 文件（例如 `Qwen3.5-4B-Q4_K_M.gguf`），或先在 Ollama 中拉取模型。
4. 在「语音输入」中确认语音模型显示为 **Qwen3-ASR 0.6B**。该选项在 GitHub 分享版中固定，不需要也无法切换到其他语音模型。
5. 向量模型 `qwen3-embedding:0.6b` 会自动使用，不需要手动导入。
6. 点击「保存」，回到主界面即可开始聊天、语音输入和使用知识库。

### 模型安装脚本做了什么？

- 语音模型脚本会把 `frozenlab/qwen3-asr:0.6b` 的模型文件复制到 Ollama 模型目录（默认 `%USERPROFILE%\.ollama\models`，如果设置了 `OLLAMA_MODELS` 环境变量则使用该目录）。
- 向量模型脚本会把 `qwen3-embedding:0.6b` 复制到同一目录。
- 两个脚本都不会修改 LAC 程序本身；安装完重启 Ollama 即可。

### 常见问题

- **bat 提示复制失败**：先完全退出 Ollama（包括右下角托盘图标），再重新运行 bat。
- **LAC 设置里看不到模型**：重启 Ollama，再关闭并重新打开 LAC。
- **知识库或历史记忆无法检索**：确认已经运行过 `安装向量模型.bat` 并重启 Ollama。
- **语音输入不可用**：确认已经运行过 `安装语音模型.bat`，且设置中显示 Qwen3-ASR 0.6B 已就绪。
- **想在线拉取模型**：也可以运行 `ollama pull frozenlab/qwen3-asr:0.6b` 和 `ollama pull qwen3-embedding:0.6b`；GitHub 分享版仍只会使用 0.6B 语音模型。

## 从源码运行

```powershell
git clone https://github.com/lac6082/LAC.git
cd LAC

py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

python app.py
```

仓库源码与 Release 安装包使用同一套分享版代码：语音模型固定为 Qwen3-ASR 0.6B，首次运行会在程序目录生成 `LAC_data` 保存设置和聊天数据。运行前仍需按上面的步骤安装 Ollama、语音模型 0.6B 和向量模型 0.6B。

## 主要功能

- **本地对话**：自动连接本机 Ollama；启动 LAC 时若 Ollama 未运行会自动尝试启动。
- **语音输入**：按住空格说话，松开自动转写为文字；也支持点击语音按钮。
- **知识库**：可以把文件夹添加为外部知识库，使用 Qwen3-Embedding 做向量检索。
- **三种记忆模式**（在对话设置中选择）：
  - 纯上下文模式：只使用当前显存中的上下文；
  - 混合模式（默认）：上下文 + 历史对话知识库；
  - 纯历史知识库模式：不使用当前上下文，全部从历史对话知识库检索。
- **固定检索顺序**：历史对话知识库 → 外部知识库 → 联网搜索；每一层都会检索，再交给模型回答。
- **联网搜索**：内置 Bing + 360 双引擎搜索，不需要 Key；也可在设置里填写 LangSearch API Key 提升搜索质量，留空或调用失败自动回退内置搜索。
- **纯 CPU 推理**：顶部「知识库」右侧一键开启，模型改在内存和 CPU 上运行，右侧面板切换为 CPU 利用率 / 内存 / CPU 功耗 / CPU 风扇监测。
- **回答反馈**：回答下方可标记“正确 / 有误”，有误内容不进入历史知识库。
- **第三方 API**：可接入 DeepSeek、通义千问、Kimi、智谱、硅基流动、豆包、OpenAI 等服务；切换到第三方 API 时，知识库、联网搜索、性能面板和回答反馈会自动隐藏，上下文只保存在本地。
- **文件导入**：支持点击文件按钮或直接把文件拖入输入框；导入格式会结合当前模型能力自动判断。
- **界面**：对话右侧短杠导航会根据窗口高度自动显示或隐藏，并在边缘渐隐。

## 系统要求

- Windows 10 / 11 x64
- [Ollama](https://ollama.com/)（建议安装官方桌面版）
- 支持 WebView2 的 Windows 环境
- 建议有独立 NVIDIA 显卡；显存不足时可使用更小的量化模型，也可以开启「纯 CPU 推理」用内存运行（较慢）
- 源码运行需要 Python 3.11 或更高版本（推荐 3.12）

## 打包 Windows 可执行文件

在已激活的虚拟环境中安装 PyInstaller 后执行：

```powershell
pip install pyinstaller==6.22.3
pyinstaller LAC.spec
```

生成的文件位于 `dist\LAC.exe`。`LAC.spec` 使用仓库内相对路径，不依赖作者本机的目录。

## 数据与隐私

- 聊天记录、设置、API 密钥和知识库数据保存在程序目录下的 `LAC_data` 中。
- 本仓库不包含任何用户 API Key、聊天记录或本地模型文件；模型文件只作为 Release 附件单独提供。
- 请在提交 Issue 或截图前自行删除聊天内容中的隐私信息。
- 接入第三方 API 时，请求会发送到你配置的服务商，请阅读对应服务商的隐私政策。

## 项目结构

```text
LAC/
├─ app.py            # 桌面端主程序：Ollama/API 调用、知识库、语音、工作模式
├─ ui/               # 前端界面（HTML / CSS / JS）
├─ assets/           # 图标与 CPU 传感器读取库（LibreHardwareMonitor）
├─ LAC.spec          # PyInstaller 打包配置
├─ requirements.txt  # Python 依赖
└─ LICENSE
```

## 许可证与第三方组件

本项目采用 MIT License，详见 `LICENSE`。

使用或依赖的第三方组件包括：

- **Ollama** — 本地模型运行时
- **Qwen 系列模型** — 对话、向量、语音模型，使用时请遵循对应模型许可证
- **LibreHardwareMonitor** — 用于读取 CPU 温度、风扇和功耗传感器（纯 CPU 模式性能面板）
- **pywebview** — 桌面 WebView 界面
- **PyInstaller** — Windows 可执行文件打包

具体许可证以各项目官方仓库为准；再分发第三方安装包或模型前，请确认并遵守其许可证要求。

## 反馈

欢迎通过 GitHub Issues 反馈问题，提交时请附上：

- Windows 版本和 LAC 版本
- 使用的模型名称和显存大小
- 复现步骤和相关日志（请先删除 API Key 和隐私信息）
