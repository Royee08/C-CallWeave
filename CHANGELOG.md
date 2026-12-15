# C CallWeave 更新记录

## 1.0.0 — 首个公开版本

由 **NaiwaStudio** 发布，扩展标识为 `NaiwaStudio.c-callweave`。

- 从选中的 C 函数出发，逐层查看调用者或被调用函数，直接跳转到调用位置。
- 按住 `Alt` 单击节点，暂时隐藏同级分支。按 `Esc` 逐层恢复，或从右键菜单一次恢复全部分支。
- 点击淡虚线逐对合并或拆分重复节点。公共节点保留各条路径的调用位置，短分支按实际层级对齐。
- 在横向、从上往下和从下往上三种布局之间切换。支持滚轮缩放、拖动平移和 `F` 适应窗口。
- 通过 `callweave.exclude` 跳过生成代码、第三方库或指定文件，独立维护本地索引。

本项目基于 [SingleMoonlight/crelation](https://github.com/SingleMoonlight/crelation) 的 C Relation 1.0.14（MIT）。由用户提出需求并确认交互，OpenAI Codex 实现本衍生版的改动、测试和文档。此前的 0.x 版本为内部测试版。
