# C CallWeave 调试工程

这是独立的 C99 小工程，不依赖芯片 SDK。无需编译、安装编译器或运行程序即可调试调用图。用 VS Code **直接打开 `demo-c` 目录**，不要把上层仓库当作待扫描工程，也不要把扩展源码和示例一起加入多根工作区。

1. 修改扩展后先运行 `Developer: Reload Window`（开发人员：重新加载窗口）。
2. 按 `Ctrl+Shift+P`，运行 `C CallWeave: Init database`，等待完成。
3. 打开 `src/diamond.c`，选中第 4 行的 `a`（不含括号），右键 → `C CallWeave: 查看调用者 (Show Callers)`。和原版一样，从根向外展开可查看调用者，箭头由调用者指向被调用者。测试工程默认将图放在右侧，复用一个标签页。

## 先试这三条路径

1. **向上找来源**：在 `src/routes.c` 选中 `record_event`，右键「查看调用者」，按 `B`。底部是 `record_event`，上面有 `read_sensor`、`validate_temperature`、`notify`。分别点开三者，得到三个 `run_cycle`。点两次相邻节点间的虚线，把它们合为一个。中间分支与上下两个公共节点应在一条直线上。再按 `B` 翻转、`V` 横排，连接关系保持不变。
2. **从入口向下查**：在 `src/main.c` 选中 `main`，右键「查看调用的函数」，按 `V`。点开 `run_cycle`，再展开三条分支，看到三个 `record_event`。点虚线合并，右键选择调用点，应跳到 `routes.c` 第 5、6、7 行。底部面板也可以复测。
3. **只看一路**：`Alt+单击` `run_cycle`，再 `Alt+单击` `read_sensor`，只剩 `main → run_cycle → read_sensor → record_event`。按一次 `Esc` 恢复另两路，再按一次恢复 `main` 的其余分支。检查原有合并仍在。也可右键节点选择「只看此分支」，右键空白处选择「恢复全部分支」。

把 `callweave.direction` 设为 `bottomUp` 并重新查询，即可测试从下往上作为默认布局。还原为 `horizontal` 则与初始工程一致。

## 测试清单

| 位置 / 选中函数 | 操作与预期 |
| --- | --- |
| `src/diamond.c` / `a` | 先只点 `c`，再点 `d` 展开 `main`，`b` 应仍与 `c` 同列。然后点 `b`，两个 `d` 之间出现淡虚线。点虚线只合并这一对；点合并节点旁的短虚线还原。点函数框仍是展开或折叠调用链。 |
| 同上 | 右键合并的 `d`，分别选择 `d → b` / `d → c`，应跳到 `diamond.c` 第 11 / 12 行。点击 `d` 可折叠或展开 `main`。折叠 `b` 不会移除 `c` 仍在使用的 `d`。 |
| 同上 | 按 `V` 或右键画布空白处切换横向和纵向，展开状态保留。设置 `"callweave.direction": "vertical"` 后重新查询，默认从上向下绘图。 |
| `src/long_chain.c` / `chain_end` | 依次点 `stage_01` 到 `stage_12`，末尾是 `main`，共 14 个节点。测试自动适应、滚轮、按键 `+` 和 `-`、拖动和 `0` 复位。 |
| `src/wide.c` / `log_event` | 一次显示 10 个调用者。展开各分支，在任意一对 `fan_out` 之间点虚线，10 个副本只会变成 9 个，其他分支不受影响。合并后的节点仍可再次和相邻节点合并，点短虚线逐次撤销。测试面板宽度变化及纵向展示。 |
| `src/cases.c` / `pulse` | `repeated_call` 有两处调用。合并后右键可以选择第 7、8 行。 |
| `src/cases.c` / `key_event` | 展开 `dispatch_key`，`handle_input` 可跨层合并。 |
| `src/cases.c` / `cycle_a` | 展开 `cycle_b`，递归节点停止展开，不无限延长；不将递归叶节点与祖先合并。 |

## 验证排除规则

修改本目录 `.vscode/settings.json`，每次保存后运行 `C CallWeave: Update database`，再重新查询 `a`。已打开的图不会自动刷新。无需手动清除数据库。

| `**/build` | `third_party/**` | `a` 的直接调用者 |
| --- | --- | --- |
| true | true | `b`、`c` |
| false | true | 再加 `build_probe`、`nested_build_probe` |
| false | false | 再加 `vendor_probe`，共 5 个 |

测试完成后把两项都改回 `true` 并更新。`build/`、`modules/sensor/build/`、`third_party/vendor/` 都放了特意编写的源码，**不是生成垃圾**。如需 CMake 构建，建议使用单独的 `out/` 目录。

## 图内快捷键

先点一下图获得焦点。`V` 切换方向，`+` / `-` 缩放，`0` 居中并回到 100%，`F` 自动适应，`B` 翻转上下方向，`Esc` 先关闭菜单，再逐层撤销聚焦。手动缩放或拖动后保留用户视角；按 `F` 恢复跟随展开。右键图中空白处也可切换方向和调整缩放。
