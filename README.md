# LAC — 本地大模型语音对话桌面端

LAC 是一个面向 Windows 的本地 AI 对话程序：通过 **Ollama** 运行本地大模型和语音识别模型，也支持接入第三方 OpenAI 兼容 API。程序采用桌面 WebView 界面，聊天记录、设置和知识库索引默认保存在本机。

## 主要功能

- **本地对话**：自动连接本机 Ollama；启动 LAC 时若 Ollama 未运行会自动尝试启动。
- **语音输入**：按住空格说话，松开自动转写为文字；也支持点击语音按钮。
- **知识库**：可以把文件夹添加为外部知识库，使用 Qwen3-Embedding 做向量检索。
- **三种记忆模式**（在对话设置中选择）：
  - 纯上下文模式：只使用当前显存中的上下文；
  - 混合模式（默认）：上下文 + 历史对话知识库；
  - 纯历史知识库模式：不使用当前上下文，全部从历史对话知识库检索。
- **固定检索顺序**：历史对话知识库 → 外部知识库 → 联网搜索；每一层都会检索，再交给模型回答。
- **回答反馈**：回答下方可标记“正确 / 有误”，有误内容不进入历史知识库。
- **第三方 API**：可接入 DeepSeek、通义千问、Kimi、智谱、硅基流动、豆包、OpenAI 等服务；切换到第三方 API 时，知识库、联网搜索、性能面板和回答反馈会自动隐藏，上下文只保存在本地。
- **文件导入**：支持点击文件按钮或直接把文件拖入输入框；导入格式会结合当前模型能力自动判断。
- **界面**：对话右侧短杠导航会根据窗口高度自动显示或隐藏，并在边缘渐隐。

## 系统要求

- Windows 10 / 11 x64
- [Ollama](https://ollama.com/)（建议安装官方桌面版）
- 支持 WebView2 的 Windows 环境
- 建议有独立 NVIDIA 显卡；显存不足时可使用更小的量化模型
- 源码运行需要 Python 3.11 或更高版本（推荐 3.12）

## 快速使用

### 方式一：下载安装包

从本仓库的 **Releases** 下载 `LAC-Setup-*.exe`，按提示安装即可。安装程序默认安装到 `D:\LACShare`，也会创建桌面快捷方式。

### 方式二：从源码运行

```powershell
git clone https://github.com/<你的用户名>/LAC.git
cd LAC

py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

python app.py
```

首次使用前请安装并启动 Ollama，然后拉取需要的模型。

## 模型准备

LAC 的知识库、语音输入和历史记忆依赖以下模型（名称可按实际 Ollama 模型列表选择）：

```powershell
ollama pull qwen3.5:4b
ollama pull qwen3-embedding:0.6b
ollama pull frozenlab/qwen3-asr:0.6b
```

模型文件较大，不建议放进 Git 仓库。可以从以下渠道获取：

- Ollama 官方模型库：<https://ollama.com/library>
- Qwen 模型：Hugging Face / ModelScope 上的 Qwen 官方仓库
- 语音模型：Ollama 模型库中的 `frozenlab/qwen3-asr`

在 LAC 的“设置”中填写 Ollama 地址（默认 `http://127.0.0.1:11434`），然后导入 GGUF 或选择已拉取的模型。

## 打包 Windows 可执行文件

在已激活的虚拟环境中安装 PyInstaller 后执行：

```powershell
pip install pyinstaller==6.22.3
pyinstaller LAC.spec
```

生成的文件位于 `dist\LAC.exe`。`LAC.spec` 使用仓库内相对路径，不依赖作者本机的目录。

## 数据与隐私

- 聊天记录、设置、API 密钥和知识库数据保存在程序目录下的 `LAC_data`（本地安装版）或程序旁边的数据目录中。
- 本仓库不包含任何用户 API Key、聊天记录或本地模型文件。
- 请在提交 Issue 或截图前自行删除聊天内容中的隐私信息。
- 接入第三方 API 时，请求会发送到你配置的服务商，请阅读对应服务商的隐私政策。

## 项目结构

```text
LAC/
├─ app.py            # 桌面端主程序：Ollama/API 调用、知识库、语音、工作模式
├─ ui/               # 前端界面（HTML / CSS / JS）
├─ assets/           # 图标资源
├─ LAC.spec          # PyInstaller 打包配置
├─ requirements.txt  # Python 依赖
└─ LICENSE
```

## 许可证与第三方组件

本项目采用 MIT License，详见 `LICENSE`。

使用或依赖的第三方组件包括：

- **Ollama** — 本地模型运行时
- **Qwen 系列模型** — 对话、向量、语音模型，使用时请遵循对应模型许可证
- **pywebview** — 桌面 WebView 界面
- **PyInstaller** — Windows 可执行文件打包

具体许可证以各项目官方仓库为准；再分发第三方安装包或模型前，请确认并遵守其许可证要求。

## 反馈

欢迎通过 GitHub Issues 反馈问题，提交时请附上：

- Windows 版本和 LAC 版本
- 使用的模型名称和显存大小
- 复现步骤和相关日志（请先删除 API Key 和隐私信息）
