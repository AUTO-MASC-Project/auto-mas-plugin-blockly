# @auto-mas/auto-mas-plugin-blockly

用 Blockly 编排可在工作流中复用的任务节点。

## 通过工具箱查询组装工作区

管理员可通过 WebUI 查询 `blockly.toolbox` 读取画布使用的分类、积木模板和可编译的 `example`。传入 `{ "kind": "node" }` 查看节点积木，或传入 `{ "kind": "workflow", "search": "等待" }` 搜索工作流积木。工作流需要启用调度中心，查询时实时读取 `workflows.sources`。省略 `search` 可列出全部分类。

- 从 `categories[].blocks[]` 选取 `template`，复制时分配唯一的积木 ID。条目的 `fields` 和 `inputs` 是填写提示。语句插槽列在 `statementInputs` 中，`terminal` 为真时不能再接下一条语句。
- 值插槽的 `inputChecks[插槽名]` 和所接积木的 `outputChecks` 都存在时，两组类型须有交集。缺少一侧表示该侧不限制类型。条件分支的后续插槽沿用 `IF0` 和 `DO0` 的规则。
- 选择插件节点时按 `template.extraState.node` 区分同类型积木。可搜索渠道名称获得该选项对应的模板，使用前核对 `fields.VARIANT`、`extraState.variant` 和选项字段。已发布节点按版本列出，端口与该版本绑定。
- 节点用 `blockly.preview` 检查，保存到 `blockly.save` 后可用 `blockly.publish` 发布。工作流用 `blockly.workflow.compile` 检查，再用 `blockly.workflow.save` 保存画布并由宿主校验。编辑已有记录先查询 `blockly.project` 或 `blockly.workflow`，保留原有设置并提交当前 `revision`。

## 本地开发

在本仓运行 `corepack yarn install --immutable`、`corepack yarn typecheck` 和 `corepack yarn build`。将本仓作为 `blockly` 的官方开发工作区登记到 MASC，即可在「插件配置 → 加载插件」中使用。前端资源变更后重新构建。

源码取自 [AUTO-MAS-Cordis-Workflows](https://github.com/AUTO-MAS-Project/AUTO-MAS-Cordis-Workflows/tree/464ef190904139bf7ca18b72536ad4055e45f1c2/plugins/blockly)，本仓独立维护。
