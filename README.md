# C CallWeave · C 函数调用图

改动一个底层接口之前，先看看哪些模块会用到它。接手一段陌生的代码时，也可以从 `main` 开始，沿着感兴趣的分支读下去。

C CallWeave 在 VS Code 中把跨文件的 C 函数调用画成一张可以逐层展开的图。你可以从任意函数出发，**反查调用来源，或顺着调用往下读**。遇到分叉，暂时只看其中一路；遇到汇合，把重复节点合在一起。需要确认细节时，从图上直接回到发起调用的那一行。

扩展使用 Tree-sitter 在本地分析 `.c` 和 `.h` 文件，无需先编译工程，也不需要联网的 AI 服务或 API Key。

> **项目来源与 AI 开发声明**：本扩展是 [SingleMoonlight/crelation（C Relation 1.0.14）](https://github.com/SingleMoonlight/crelation/tree/c92a3f512c2ff449cc7b4e3a7339da8af2738c7a) 的独立衍生版，并非上游官方更新。用户提出需求、确定交互并提供反馈，AI 编程助手 **OpenAI Codex** 实现了本衍生版的改动，编写测试和文档。此声明不指代原项目和第三方库。

**与上游的区别**：在 C Relation 的 C 代码解析、增量索引和源码跳转基础上，C CallWeave 增加了下游查询、分支聚焦、逐对合并、三种布局、画布缩放和独立的排除规则。当前仓库保留上游 Git 历史和 [MIT 许可](LICENSE)（Copyright © 2025 Moon）。

| 从底层反查调用来源 | 从入口聚焦一条路径 |
| :---: | :---: |
| ![三个调用者汇合到同一入口](images/callers-up.png) | ![从 main 聚焦 d 分支并合并两个 a](images/focused.png) |

## 安装

在 VS Code 桌面版的扩展面板中搜索 `@id:NaiwaStudio.c-callweave`，确认发布者为 **NaiwaStudio**。也可以在终端中运行：

```sh
code --install-extension NaiwaStudio.c-callweave
```

如果拿到的是 `.vsix` 文件，在扩展面板的「…」菜单中选择「从 VSIX 安装」。安装预打包版本不需要单独安装 Node.js 或编译器。

使用过本地测试版的用户，请先禁用或卸载 `callweave-local.c-callweave`，避免命令冲突。正式版使用新的扩展标识，首次使用请重新建立索引。

## 打开第一张调用图

1. 用 VS Code 桌面版打开 C 工程的根文件夹。按 `Ctrl+Shift+P`，运行 **C CallWeave: Init database** 建立索引。
2. 在编辑器中选中函数名，不含括号，右键选择一种查询方式。

   | 想知道什么 | 选择命令 | 第一次显示 |
   | --- | --- | --- |
   | 谁会调用这个函数？ | **查看调用者 (Show Callers)** | 所有直接调用它的函数及调用位置 |
   | 这个函数接下来调用了谁？ | **查看调用的函数 (Show Callees)** | 函数体内的直接调用，按文件和行号排列 |

3. 单击函数框展开下一层，再点一次折叠。右键节点可跳回调用行；有多个位置时，选择对应的函数和行号。

**查询决定看哪些函数，布局决定把它们画在哪里。** 无论从哪一端开始读，实线箭头始终从调用者指向被调用者。图描述的是源码中的调用关系，不代表运行时的执行顺序。

## 从一张图里读出一条路径

假设一个采集周期会读取传感器、检查温度并发出通知，三个步骤都会记录事件：

```text
                  run_cycle
             ┌────────┼────────┐
             ▼        ▼        ▼
           read    validate  notify
             └────────┼────────┘
                      ▼
                 record_event
```

**要改日志接口？** 选中 `record_event`，查看调用者，按 `B` 把它放在底部。逐层向上展开，就能看见哪些步骤写入日志，以及这些步骤由哪个入口触发。

**要排查通知逻辑？** 从 `run_cycle` 查看调用的函数。按住 `Alt` 单击 `notify`，临时隐藏同级的 `read` 和 `validate`。继续展开 `notify`，途中还可以再次聚焦。按 `Esc` 依次恢复，之前点开的分支不用重来。

**多条路径指向同一个函数？** 点击两个副本之间的淡虚线，只合并这一对。重复操作可以让三条路径共用一个节点。右键仍能查看各处调用行，点击节点旁的短虚线即可撤销上一次合并。虚线表示可操作的关系，不代表一次函数调用。

## 画布操作

先单击画布让它获得焦点。也可右键节点选择「只看此分支」，或右键空白处更改方向、缩放及恢复全部分支。

| 操作 | 作用 |
| --- | --- |
| `Alt` + 单击节点 | 只看此分支；再次操作恢复同级分支 |
| `Esc` | 关闭当前菜单；无菜单时撤销最近一次聚焦 |
| `V` | 在横向和纵向布局之间切换 |
| `B` | 从横向进入自下而上布局，或翻转当前纵向布局 |
| 滚轮、`+` / `-` | 缩放 |
| 拖动空白处 | 平移画布 |
| `F` | 让整张图适应当前窗口，后续展开时继续自动调整 |
| `0` | 回到 100% 比例 |

## 让索引只包含关心的代码

下面的工作区设置跳过任意层级的 `build` 目录和工程根目录下的 `third_party`，把新图放在右侧，默认从下往上展开。将需要的选项加入 `.vscode/settings.json` 即可：

```json
{
  "callweave.exclude": {
    "**/build": true,
    "third_party/**": true
  },
  "callweave.direction": "bottomUp",
  "callweave.relationsPosition": "right",
  "callweave.relationsTabMode": "single"
}
```

`callweave.exclude` 独立于 `files.exclude`，不会隐藏资源管理器中的文件。设为 `false` 可停用一条规则。只想临时忽略某条路径时，使用分支聚焦即可，无需修改索引。

保存源码后运行 **C CallWeave: Update database** 并重新查询。通常只处理变化的文件；排除规则改变时会自动重建索引。需要手动全量重扫时，使用 **C CallWeave: Force update database**。

| 设置 | 选项与默认值 |
| --- | --- |
| `callweave.direction` | `horizontal` 横向（默认）、`vertical` 从上往下、`bottomUp` 从下往上 |
| `callweave.relationsPosition` | `default` 主编辑区、`right` 右侧、`bottom` 底部面板 |
| `callweave.relationsTabMode` | `multiple` 分开保留多张图（默认）、`single` 复用标签页。底部面板固定复用 |
| `callweave.autoInitDatabase` | 是否打开工程时自动初始化，默认 `false` |
| `callweave.autoUpdateInterval` | 自动更新间隔，单位为分钟；`0` 表示关闭。修改后重新加载窗口 |
| `callweave.dataSavePath` | 默认使用本扩展的 VS Code 存储目录。自定义时请填写专用绝对路径，重新加载窗口并初始化。不会搬移或删除旧目录 |
| `callweave.logLevel` | 默认 `error`，日志在“输出 → C CallWeave”中查看 |

## 适用范围

- 基于源代码静态分析，不执行程序。宏、函数指针和存在歧义的跨文件同名函数可能产生遗漏或误判。递归路径到重复节点时停止展开。
- 多根工作区只扫描第一个文件夹。单图最多显示 1500 个节点，图太大时可先聚焦或折叠分支。
- 使用原生解析模块，已在 Windows x64 桌面版 VS Code 测试，不支持纯浏览器环境。
- C CallWeave 不自动导入 C Relation 的设置或数据库。旧版 C CallWeave 的 `callweave.showRelations` 快捷键仍对应「查看调用者」；下游查询的命令 ID 是 `callweave.showCallees`。

## 从源码构建与调试

仅开发和打包需要 Node.js 和 npm。本项目使用原生解析模块，已在 Windows x64 和 Node.js 24 上验证。请在终端运行：

```sh
git clone https://github.com/Royee08/C-CallWeave.git
cd C-CallWeave
npm ci
npm test
```

- **调试**：用 VS Code 打开仓库根目录，按 `F5` 启动带有 [示例 C 工程](demo-c/README.md) 的扩展开发宿主，在新窗口按下文操作。
- **打包**：在仓库根目录运行 `npx --yes --package=@vscode/vsce@4.1.1 vsce package`，生成可离线安装的 VSIX。

## License & credits

Independent fork of [SingleMoonlight/crelation](https://github.com/SingleMoonlight/crelation) (C Relation 1.0.14). **Copyright (c) 2025 Moon**. The [original MIT license](https://github.com/SingleMoonlight/crelation/blob/c92a3f512c2ff449cc7b4e3a7339da8af2738c7a/LICENSE) is included in [LICENSE](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled libraries. OpenAI Codex implemented, tested and documented the changes under user direction.

**Quick start:** Run **C CallWeave: Init database**, select a C function name and choose **Show Callers** or **Show Callees**. Alt-click to isolate a branch, click a dashed line to merge duplicate nodes, and press `F` to fit the graph.
