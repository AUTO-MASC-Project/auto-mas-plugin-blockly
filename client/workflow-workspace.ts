import * as Blockly from 'blockly'
import * as zhHans from 'blockly/msg/zh-hans'
import { ElMessageBox } from 'element-plus'
import 'element-plus/es/components/message-box/style/css'
import type { WorkspaceState } from './blockly-workspace'

/** What the host offers to a workflow: `workflows.sources`. */
export type Port = { key: string; type: string; label: string }
export type WorkflowSources = {
  scripts: { id: string; name: string; adapter: string; requiresAccount: boolean; accounts: { id: string; name: string }[] }[]
  published: { id: string; name: string; versions: number[]; ports?: Record<number, { inputs: Port[]; outputs: Port[] }> }[]
  nodes: { id: string; name: string; category: string; description?: string; fields?: SchemaNode; input?: { label: string }; output?: { label: string }
    inputs?: { key: string; label: string }[]; variants?: { key: string; label: string; options: { value: string; label: string; fields?: SchemaNode }[] } }[]
  triggers: { id: string; name: string; category: string; description?: string }[]
  queues: { id: string; name: string }[]
}
type SchemaNode = { type: string; meta?: Record<string, unknown>; dict?: Record<string, SchemaNode>; list?: SchemaNode[]; value?: unknown }
type PluginField = { key: string; kind: 'string' | 'number' | 'boolean' | 'select'; label: string; default?: string | number | boolean; options?: [string, string][] }
type PluginVariant = { value: string; label: string; fields: PluginField[] }
type PluginState = {
  node: string; name: string; fields: PluginField[]; input?: string; output?: string
  inputs?: { key: string; label: string }[]
  /** The choice on the block, the option picked, and that option's own fields as they were when it was picked. */
  variants?: { key: string; label: string; options: PluginVariant[] }; variant?: string; variantFields?: PluginField[]
}
export type VariableType = 'number' | 'string' | 'boolean' | 'json'
export type WorkflowVariable = { id: string; name: string; type: VariableType }

export const variableTypes: { value: VariableType; label: string }[] = [
  { value: 'number', label: '数字' }, { value: 'string', label: '文本' }, { value: 'boolean', label: '布尔' }, { value: 'json', label: 'JSON' },
]
const typeNames = variableTypes.map(type => type.value)
const emptySources = (): WorkflowSources => ({ scripts: [], published: [], nodes: [], triggers: [], queues: [] })
let sources = emptySources()

const startTypes = ['mas_wf_start_manual', 'mas_wf_start_schedule', 'mas_wf_start_http', 'mas_wf_start_run_finished', 'mas_wf_start_queue_finished',
  'mas_wf_start_idle', 'mas_wf_start_plugin']
const colours = { start: 42, action: 207, flow: 262, time: 176, variable: 330, data: 152, plugin: 20 }

type Options = [string, string][]

/** A dropdown that keeps a value the host no longer offers, so that a workspace survives a disabled plugin or a removed script. */
class LooseDropdown extends Blockly.FieldDropdown {
  constructor(list: (field: LooseDropdown) => Options, validator?: Blockly.FieldDropdownValidator) {
    super(function (this: Blockly.FieldDropdown) {
      const field = this as LooseDropdown
      const options = list(field)
      const current = field.getValue?.()
      if (typeof current === 'string' && current && !options.some(option => option[1] === current)) options.push([`已不可用（${current.slice(0, 12)}）`, current])
      return options.length ? options : [['（无可选项）', '']]
    }, validator)
  }

  /** Any text is kept: what is offered depends on the block and on the plugins that are enabled right now. */
  protected override doClassValidation_(value: string): string | null | undefined
  protected override doClassValidation_(value?: string): string | null
  protected override doClassValidation_(value?: string): string | null | undefined { return typeof value === 'string' ? value : null }

  /** The options were first listed before the field had a block or a value, so they are listed again to find the label. */
  protected override doValueUpdate_(value: string) {
    super.doValueUpdate_(value)
    this.getOptions(false)
    super.doValueUpdate_(value)
  }
}

const mainWorkspace = (block: Blockly.Block | null) => {
  const workspace = block?.workspace as Blockly.WorkspaceSvg | undefined
  return workspace?.targetWorkspace ?? workspace
}

export function listVariables(workspace: Blockly.Workspace | undefined): WorkflowVariable[] {
  return (workspace?.getVariableMap().getAllVariables() ?? []).map(variable => ({
    id: variable.getId(), name: variable.getName(), type: (typeNames.includes(variable.getType() as VariableType) ? variable.getType() : 'json') as VariableType }))
}

const variableOptions = (none: string) => (field: LooseDropdown): Options =>
  [[none, ''], ...listVariables(mainWorkspace(field.getSourceBlock())).map((variable): [string, string] => [variable.name, variable.id])]

const newVariable = '__mas_new_variable__'
/**
 * Where a block stores what it produced. Besides the declared variables it offers to make one on the spot:
 * a name is all it asks for, and the variable is JSON, which holds whatever the block produces.
 */
class StoreDropdown extends LooseDropdown {
  constructor(none: string) { super(field => [...variableOptions(none)(field), ['新建变量…', newVariable]]) }

  protected override doClassValidation_(value: string): string | null | undefined
  protected override doClassValidation_(value?: string): string | null
  protected override doClassValidation_(value?: string): string | null | undefined {
    if (value !== newVariable) return typeof value === 'string' ? value : null
    // The choice itself is never kept. The dialog opens after the menu has closed, and picks the new variable when it is confirmed.
    setTimeout(() => void this.create())
    return null
  }

  private async create() {
    const workspace = mainWorkspace(this.getSourceBlock())
    if (!workspace) return
    let name: string
    try {
      const answer = await ElMessageBox.prompt('存进一个新的 JSON 变量，之后可以在「变量」侧栏里改初值或删除。', '新建变量', {
        confirmButtonText: '新建', cancelButtonText: '取消', inputPlaceholder: '变量名称',
        inputValidator: text => !text?.trim() ? '请填写变量名称' : text.trim().length > 64 ? '名称最多 64 个字' : true,
      }) as { value: string }
      name = answer.value.trim()
    } catch { return }
    if (!this.getSourceBlock() || this.getSourceBlock()!.isDisposed()) return
    const existing = workspace.getVariableMap().getAllVariables().find(variable => variable.getName() === name)
    this.setValue((existing ?? workspace.getVariableMap().createVariable(name, 'json')).getId())
  }
}
const scriptOptions = (any?: string) => (): Options => [...(any ? [[any, ''] as [string, string]] : []), ...sources.scripts.map((script): [string, string] => [script.name, script.id])]
const accountOptions = (field: LooseDropdown): Options => {
  const script = sources.scripts.find(item => item.id === field.getSourceBlock()?.getFieldValue('SCRIPT'))
  return script?.accounts.length ? script.accounts.map((account): [string, string] => [account.name, account.id]) : [['无需账号', '']]
}
const nodeOptions = (): Options => sources.published.flatMap(node => [...node.versions].reverse().map((version): [string, string] => [`${node.name} v${version}`, `${node.id}@${version}`]))
const eventOptions = (): Options => [['托管运行结束', 'run-finished'], ['队列结束', 'queue-finished'], ['调度空闲', 'scheduler-idle'],
  ...sources.triggers.map((trigger): [string, string] => [trigger.name, `plugin:${trigger.id}`])]
const portsOf = (code: string) => {
  const [id, version] = code.split('@')
  return sources.published.find(node => node.id === id)?.ports?.[Number(version)]
}

function pluginFields(schema: SchemaNode | undefined): PluginField[] {
  return Object.entries(schema?.dict ?? {}).flatMap(([key, node]): PluginField[] => {
    const label = typeof node.meta?.description === 'string' ? node.meta.description : key
    const preset = node.meta?.default as PluginField['default']
    if (node.type === 'string' || node.type === 'number' || node.type === 'boolean') return [{ key, kind: node.type, label, default: preset }]
    const choices = node.type === 'union' ? (node.list ?? []).filter(item => item.type === 'const' && ['string', 'number'].includes(typeof item.value)) : []
    if (!choices.length) return []
    return [{ key, kind: 'select', label, default: preset, options: choices.map((item): [string, string] => [
      typeof item.meta?.description === 'string' ? item.meta.description : String(item.value), String(item.value)]) }]
  })
}

const slot = (name: string) => ({ type: 'input_value', name })
const choice = (name: string, options: Options) => ({ type: 'field_dropdown', name, options })
// Lookups over JSON data. A missing key gives an empty value instead of failing the thread.
const jsonBlocks: [type: string, message: string, args: object[], tooltip: string][] = [
  ['mas_wf_json_get', '从 %1 取键 %2 没有时用 %3', [slot('VALUE'), slot('KEY'), slot('DEFAULT')], '键不存在时返回「没有时用」的值，不接则返回空。列表可以用下标（从 0 数）当键。'],
  ['mas_wf_json_test', '%1 %2 %3', [slot('VALUE'), choice('OP', [['有键', 'has'], ['包含值', 'contains']]), slot('ARG')], '「包含值」对文本判断子串，对列表和对象判断是否有相等的值。'],
  ['mas_wf_json_info', '%1 的 %2', [slot('VALUE'), choice('OP', [['键列表', 'keys'], ['值列表', 'values'], ['长度', 'length'], ['第一项', 'first'], ['最后一项', 'last']])], '读取对象或列表的概况。'],
  ['mas_wf_json_at', '列表 %1 的第 %2 项', [slot('VALUE'), slot('INDEX')], '从 1 数起，负数从末尾数。超出范围时返回空。'],
  ['mas_wf_json_find', '在列表 %1 中 %2 键 %3 等于 %4', [slot('VALUE'), choice('OP', [['找第一项', 'find'], ['筛选全部', 'filter']]), slot('KEY'), slot('EQUALS')], '在对象列表里按某个键的值查找。找不到时返回空或空列表。'],
  ['mas_wf_json_pluck', '列表 %1 每一项的键 %2', [slot('VALUE'), slot('KEY')], '取出列表里每个对象的同一个键，得到新列表。'],
  ['mas_wf_json_search', '在 %1 中深度查找键 %2', [slot('VALUE'), slot('KEY')], '不管嵌套多深，找出所有叫这个名字的键，返回它们的值的列表。'],
  ['mas_wf_json_merge', '合并 %1 和 %2', [slot('A'), slot('B')], '合并两个对象（后者覆盖同名键）或连接两个列表。'],
  ['mas_wf_json_omit', '从 %1 删除键 %2', [slot('VALUE'), slot('KEY')], '返回去掉这个键之后的对象。'],
  ['mas_wf_json_text', '%1 %2', [choice('OP', [['解析 JSON 文本', 'parse'], ['转成 JSON 文本', 'stringify']]), slot('VALUE')], '在 JSON 文本和数据之间转换。'],
  ['mas_wf_json_join', '用 %1 连接列表 %2', [slot('SEPARATOR'), slot('VALUE')], '把列表的每一项拼成一段文本。'],
]

type Shaped = Blockly.Block & { state_?: PluginState; ports_?: Port[]; shape_?(): void; variant_?(value: string): void }

const pluginState = (node: WorkflowSources['nodes'][number]): PluginState => {
  const options = node.variants?.options.map(option => ({ value: option.value, label: option.label, fields: pluginFields(option.fields) }))
  return { node: node.id, name: node.name, fields: pluginFields(node.fields), input: node.input?.label, output: node.output?.label, inputs: node.inputs,
    ...(node.variants && options ? { variants: { key: node.variants.key, label: node.variants.label, options }, variant: options[0]?.value ?? '', variantFields: options[0]?.fields ?? [] } : {}) }
}
/** The options the host offers now. A block falls back to what it saved when its plugin is disabled. */
const liveVariants = (state: PluginState): PluginVariant[] => {
  const node = sources.nodes.find(item => item.id === state.node)
  return node?.variants ? pluginState(node).variants!.options : state.variants?.options ?? []
}
const fieldRow = (row: Blockly.Input, field: PluginField, name: string) => {
  row.appendField(field.label)
  if (field.kind === 'boolean') row.appendField(new Blockly.FieldCheckbox(field.default === true ? 'TRUE' : 'FALSE'), name)
  else if (field.kind === 'number') row.appendField(new Blockly.FieldNumber(typeof field.default === 'number' ? field.default : 0), name)
  else if (field.kind === 'select') row.appendField(new LooseDropdown(() => [...(field.options ?? [])]), name)
  else row.appendField(new Blockly.FieldTextInput(typeof field.default === 'string' ? field.default : ''), name)
}

function defineBlocks() {
  if (Blockly.Blocks.mas_wf_end) return
  const label = { type: 'field_input', name: 'LABEL', text: '' }
  const start = (type: string, message: string, args: object[], tooltip: string) => ({
    type, message0: `${message} 名称 %${args.length + 1}`, args0: [...args, label], nextStatement: null, style: 'mas_start_blocks', tooltip: `${tooltip} 开始积木只能放在一串积木的顶部，每个开始积木是一个线程。` })
  const days = ['日', '一', '二', '三', '四', '五', '六']
  const statement = (type: string, message: string, args: object[], colour: number, tooltip: string, extra: object = {}) => ({
    type, message0: message, args0: args, previousStatement: null, nextStatement: null, colour, tooltip, ...extra })
  Blockly.common.defineBlocksWithJsonArray([
    start('mas_wf_start_manual', '当手动启动', [], '在工作流列表点「运行」时开始。'),
    start('mas_wf_start_schedule', `当到达时刻 %1 ${days.map((day, index) => `${day}%${index + 2}`).join(' ')}`, [
      { type: 'field_input', name: 'TIMES', text: '08:00' },
      ...days.map((_, index) => ({ type: 'field_checkbox', name: `D${index}`, checked: false })),
    ], '多个时刻用逗号分隔。不勾选星期表示每天。'),
    start('mas_wf_start_http', '当收到 HTTP 请求 %1', [{ type: 'field_input', name: 'NAME', text: 'hook' }],
      '启用后向 /api/workflows/v1/hooks/<工作流 ID>/<名称> 发送带宿主令牌的 POST，请求体可用「触发载荷」读取。'),
    start('mas_wf_start_idle', '当调度空闲', [], '所有队列和任务都结束时开始。'),
    statement('mas_wf_end', '结束工作流', [], colours.flow, '立即结束整个工作流，其余线程被停止。一个工作流最多放一个。', { nextStatement: undefined }),
    statement('mas_wf_log', '写日志 %1', [{ type: 'input_value', name: 'VALUE' }], colours.data, '写入线程日志。'),
    statement('mas_wf_fail', '主动失败 %1', [{ type: 'input_value', name: 'VALUE' }], 11, '让当前线程以这条消息失败，可被「尝试」接住。'),
    statement('mas_wf_var_set', '设置 %1 为 %2', [
      { type: 'field_variable', name: 'VAR', variable: '变量', variableTypes: typeNames, defaultType: 'json' }, { type: 'input_value', name: 'VALUE' },
    ], colours.variable, '给已声明的变量赋值，类型不符时这条语句失败。'),
    { type: 'mas_wf_var_get', message0: '%1', args0: [{ type: 'field_variable', name: 'VAR', variable: '变量', variableTypes: typeNames, defaultType: 'json' }],
      output: null, colour: colours.variable, tooltip: '读取变量当前的值。' },
    statement('mas_wf_for_each', '遍历列表 %1 每一项存入 %2 %3 执行 %4', [
      { type: 'input_value', name: 'LIST' }, { type: 'field_variable', name: 'VAR', variable: '当前项', variableTypes: typeNames, defaultType: 'json' },
      { type: 'input_dummy' }, { type: 'input_statement', name: 'DO' },
    ], colours.flow, '依次取出列表的每一项。'),
    statement('mas_wf_wait', '等待 %1 %2 %3', [
      { type: 'input_value', name: 'AMOUNT', check: 'Number' },
      { type: 'field_dropdown', name: 'UNIT', options: [['分钟', 'minutes'], ['秒', 'seconds'], ['小时', 'hours']] },
      { type: 'field_dropdown', name: 'FROM', options: [['从到达此积木起', 'arrival'], ['从本次运行开始起', 'run-start']] },
    ], colours.time, '等待可以跨越后端重启。唤醒时刻在停机期间已经过去时，按「运行设置」里的过期处理方式办。', { inputsInline: true }),
    // Saved by earlier versions. Kept so that those workspaces still open and compile.
    statement('mas_wf_wait_seconds', '等待 %1 秒 %2', [
      { type: 'input_value', name: 'SECONDS', check: 'Number' },
      { type: 'field_dropdown', name: 'FROM', options: [['从到达此积木起', 'arrival'], ['从本次运行开始起', 'run-start']] },
    ], colours.time, '等待可以跨越后端重启。', { inputsInline: true }),
    statement('mas_wf_wait_until', '等到 %1', [{ type: 'input_value', name: 'AT' }],
      colours.time, '填「时:分」表示下一次到达该时刻，也可以填 ISO 时间。', { inputsInline: true }),
    { type: 'mas_wf_now', message0: '当前时间', output: 'String', colour: colours.time, tooltip: 'ISO 格式的当前时间。' },
    { type: 'mas_wf_time_window', message0: '现在处于 %1 到 %2 之间', args0: [
      { type: 'field_input', name: 'FROM', text: '08:00' }, { type: 'field_input', name: 'TO', text: '20:00' },
    ], output: 'Boolean', colour: colours.time, tooltip: '按本机时间判断，可以跨过午夜。' },
    { type: 'mas_wf_payload', message0: '触发载荷', output: null, colour: colours.data, tooltip: '启动这个线程的事件带来的数据，例如 HTTP 请求体或刚结束的托管运行。' },
    ...jsonBlocks.map(([type, message, args, tooltip]) => ({ type, message0: message, args0: args, output: null, colour: colours.data, tooltip, inputsInline: true })),
  ])

  const tail = (block: Blockly.Block, output: string | undefined, field = 'OUTPUT') => {
    const row = block.appendDummyInput('TAIL')
    if (output !== undefined) row.appendField(output).appendField(new StoreDropdown('不保存'), field)
  }

  Blockly.Blocks.mas_wf_start_run_finished = { init(this: Blockly.Block) {
    this.appendDummyInput().appendField('当托管').appendField(new LooseDropdown(scriptOptions('任意托管')), 'SCRIPT').appendField('运行结束 结果')
      .appendField(new Blockly.FieldDropdown([['任意', ''], ['成功', 'success'], ['失败', 'error']]), 'STATUS').appendField('名称').appendField(new Blockly.FieldTextInput(''), 'LABEL')
    this.setNextStatement(true)
    this.setStyle('mas_start_blocks')
    this.setTooltip('这个工作流自己的脚本步骤不会触发它。')
  } }
  Blockly.Blocks.mas_wf_start_queue_finished = { init(this: Blockly.Block) {
    this.appendDummyInput().appendField('当队列').appendField(new LooseDropdown(() => [['任意队列', ''], ...sources.queues.map((queue): [string, string] => [queue.name, queue.id])]), 'QUEUE')
      .appendField('结束 名称').appendField(new Blockly.FieldTextInput(''), 'LABEL')
    this.setNextStatement(true)
    this.setStyle('mas_start_blocks')
  } }
  Blockly.Blocks.mas_wf_start_plugin = { init(this: Blockly.Block) {
    this.appendDummyInput().appendField('当').appendField(new LooseDropdown(() => sources.triggers.map((trigger): [string, string] => [trigger.name, trigger.id])), 'TRIGGER')
      .appendField('名称').appendField(new Blockly.FieldTextInput(''), 'LABEL')
    this.setNextStatement(true)
    this.setStyle('mas_start_blocks')
    this.setTooltip('由其他插件贡献的触发器。')
  } }
  Blockly.Blocks.mas_wf_run_script = { init(this: Blockly.Block) {
    const block = this
    this.appendValueInput('INPUT').appendField('运行托管').appendField(new LooseDropdown(scriptOptions(), function (value) {
      // The account list belongs to the chosen script.
      const script = sources.scripts.find(item => item.id === value)
      const account = block.getField('ACCOUNT')
      if (script && account && !script.accounts.some(item => item.id === account.getValue())) account.setValue(script.accounts[0]?.id ?? '')
      return value
    }), 'SCRIPT').appendField('账号').appendField(new LooseDropdown(accountOptions), 'ACCOUNT').appendField('输入')
    tail(this, '结果存入', 'RESULT')
    const first = sources.scripts.find(item => item.id === this.getFieldValue('SCRIPT'))?.accounts[0]
    if (first) this.setFieldValue(first.id, 'ACCOUNT')
    this.setPreviousStatement(true)
    this.setNextStatement(true)
    this.setColour(colours.action)
    this.setTooltip('经 Runner 运行托管。无论成功还是失败，这一步都算完成，线程继续往下走：成败、日志和专项适配上报的数据都在结果里，用「运行结果」积木读取。脚本、目录或设备被占用时会一直等到空闲。JSON 输入只对 Node.js 节点托管有效。')
  } }
  Blockly.Blocks.mas_wf_script_result = { init(this: Blockly.Block) {
    // The variable is picked on the block itself, the same way「结果存入」picks it, so reading a result takes one block.
    this.appendDummyInput().appendField('运行结果').appendField(new LooseDropdown(variableOptions('选择变量')), 'VAR').appendField('的')
      .appendField(new Blockly.FieldDropdown([['是否成功', 'success'], ['状态', 'status'], ['摘要', 'summary'], ['错误', 'error'], ['输出', 'output'], ['日志', 'logs'],
        ['字段', 'fields'], ['明细', 'sections'], ['完成情况', 'outcome'], ['运行 ID', 'runId'], ['耗时秒', 'seconds']]), 'PART')
    const first = listVariables(mainWorkspace(this)).find(variable => variable.type === 'json')
    if (first) this.setFieldValue(first.id, 'VAR')
    this.setOutput(true)
    this.setColour(colours.action)
    this.setTooltip('读取「运行托管」存进变量的结果。「明细」是专项适配上报的分组数据（如掉落），「字段」是它上报的键值。适配没有上报的部分为空。')
  } }
  Blockly.Blocks.mas_wf_call_node = {
    init(this: Shaped) {
      const block = this
      this.ports_ = []
      this.appendDummyInput('HEAD').appendField('调用节点').appendField(new LooseDropdown(nodeOptions, function (value) {
        // Rebuild the sockets only when the host knows the node, so a workspace survives a disabled plugin.
        const ports = typeof value === 'string' ? portsOf(value) : undefined
        if (ports && JSON.stringify(ports.inputs) !== JSON.stringify(block.ports_)) {
          block.ports_ = ports.inputs
          block.shape_!()
        }
        return value
      }), 'NODE')
      tail(this, '输出存入')
      this.shape_!()
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(colours.action)
      this.setTooltip('调用已发布的 Blockly 节点的指定版本。节点声明了输入字段时，每个字段一个插槽。')
    },
    shape_(this: Shaped) {
      for (const input of [...this.inputList]) if (input.name === 'INPUT' || input.name.startsWith('IN_')) this.removeInput(input.name)
      const ports = this.ports_ ?? []
      if (ports.length) ports.forEach((port, index) => { this.appendValueInput(`IN_${index}`).appendField(port.label || port.key) })
      else this.appendValueInput('INPUT').appendField('输入')
      this.moveInputBefore('TAIL', null)
    },
    saveExtraState(this: Shaped) {
      const [node, version] = String(this.getFieldValue('NODE') ?? '').split('@')
      return { node, version: Number(version) || 0, inputs: this.ports_ ?? [] }
    },
    loadExtraState(this: Shaped, state: { inputs?: Port[] }) {
      this.ports_ = Array.isArray(state.inputs) ? state.inputs : []
      this.shape_!()
    },
  }
  Blockly.Blocks.mas_wf_node_output = { init(this: Blockly.Block) {
    this.appendValueInput('VALUE').appendField('从')
    this.appendDummyInput().appendField('读取节点输出字段').appendField(new LooseDropdown(() => {
      const keys = new Map<string, string>()
      for (const node of sources.published) for (const ports of Object.values(node.ports ?? {})) for (const port of ports.outputs) keys.set(port.key, `${port.label}（${node.name}）`)
      return [...keys].map(([key, text]): [string, string] => [text, key])
    }), 'FIELD')
    this.setInputsInline(true)
    this.setOutput(true)
    this.setColour(colours.action)
    this.setTooltip('从存有节点输出的变量里取一个已声明的输出字段。')
  } }
  Blockly.Blocks.mas_wf_plugin = {
    init(this: Shaped) {
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(colours.plugin)
    },
    saveExtraState(this: Shaped) { return this.state_ },
    loadExtraState(this: Shaped, state: PluginState) {
      if (this.state_) return
      const block = this
      this.state_ = { ...state }
      const head = state.input ? this.appendValueInput('INPUT') : this.appendDummyInput('HEAD')
      head.appendField(state.name || state.node)
      if (state.variants) {
        head.appendField(state.variants.label).appendField(new LooseDropdown(() => liveVariants(block.state_!).map((option): [string, string] => [option.label, option.value]),
          function (value) {
            if (typeof value === 'string') block.variant_!(value)
            return value
          }), 'VARIANT')
      }
      for (const field of state.fields ?? []) fieldRow(this.appendDummyInput(), field, `F_${field.key}`)
      if (state.input) head.appendField(state.input)
      for (const socket of state.inputs ?? []) this.appendValueInput(`IN_${socket.key}`).appendField(socket.label)
      if (state.output) tail(this, `${state.output}存入`)
      if (state.variants) {
        const chosen = state.variant ?? liveVariants(state)[0]?.value ?? ''
        this.state_.variant = undefined
        this.variant_!(chosen)
        if (chosen) this.setFieldValue(chosen, 'VARIANT')
      }
      this.setTooltip(`由插件贡献的节点 ${state.node}。在宿主进程内执行，返回即成功，抛错即失败。`)
    },
    /** Shows the fields that belong to the chosen option, for example the recipient of one notification channel. */
    variant_(this: Shaped, value: string) {
      const state = this.state_
      if (!state?.variants || state.variant === value && this.getInput('VROW_0')) return
      const live = liveVariants(state).find(option => option.value === value)
      // An option the host no longer offers keeps the fields it was saved with.
      const fields = live?.fields ?? (state.variant === value || state.variant === undefined ? state.variantFields ?? [] : [])
      for (const input of [...this.inputList]) if (input.name.startsWith('VROW_')) this.removeInput(input.name)
      state.variant = value
      state.variantFields = fields
      const anchor = this.inputList.find(input => input.name.startsWith('IN_') || input.name === 'TAIL')?.name ?? null
      fields.forEach((field, index) => {
        fieldRow(this.appendDummyInput(`VROW_${index}`), field, `V_${field.key}`)
        if (anchor) this.moveInputBefore(`VROW_${index}`, anchor)
      })
    },
  }
  Blockly.Blocks.mas_wf_try = { init(this: Blockly.Block) {
    this.appendStatementInput('TRY').appendField('尝试')
    this.appendStatementInput('CATCH').appendField('失败时 错误信息存入').appendField(new StoreDropdown('不保存'), 'ERRVAR')
    this.setPreviousStatement(true)
    this.setNextStatement(true)
    this.setColour(colours.flow)
    this.setTooltip('主体里的积木失败时转入失败分支，线程继续执行。')
  } }
  Blockly.Blocks.mas_wf_wait_event = { init(this: Blockly.Block) {
    this.appendDummyInput().appendField('等待事件').appendField(new LooseDropdown(eventOptions), 'EVENT').appendField('最长')
      .appendField(new Blockly.FieldNumber(0, 0), 'MINUTES').appendField('分钟 超时')
      .appendField(new Blockly.FieldDropdown([['继续', 'continue'], ['按失败处理', 'fail']]), 'ONTIMEOUT')
    this.appendDummyInput().appendField('事件数据存入').appendField(new StoreDropdown('不保存'), 'OUTPUT')
    this.setPreviousStatement(true)
    this.setNextStatement(true)
    this.setColour(colours.time)
    this.setTooltip('最长时限填 0 表示一直等。停机期间错过的事件不补发，需要兜底时请设一个时限。')
  } }
}

const block = (type: string, extra: object = {}) => ({ kind: 'block' as const, type, ...extra })
const number = (value: number) => ({ shadow: { type: 'math_number', fields: { NUM: value } } })
const textShadow = (value: string) => ({ shadow: { type: 'text', fields: { TEXT: value } } })

function toolbox() {
  const plugins = new Map<string, object[]>()
  for (const node of sources.nodes) {
    const shadows = Object.fromEntries((node.inputs ?? []).map(socket => [`IN_${socket.key}`, textShadow('')]))
    plugins.set(node.category, [...(plugins.get(node.category) ?? []), block('mas_wf_plugin', { extraState: pluginState(node), inputs: shadows })])
  }
  const category = (name: string, colour: string, contents: object[]) => ({ kind: 'category' as const, name, colour, contents })
  return { kind: 'categoryToolbox' as const, contents: [
    category('开始', '#a5803b', [...startTypes.filter(type => type !== 'mas_wf_start_plugin' || sources.triggers.length).map(type => block(type))]),
    category('托管与节点', '#386b91', [block('mas_wf_run_script'), block('mas_wf_script_result'), ...(sources.published.length ? [block('mas_wf_call_node'), block('mas_wf_node_output')] : [])]),
    category('流程', '#705b9c', [block('controls_if'), block('controls_repeat_ext', { inputs: { TIMES: number(3) } }), block('mas_wf_for_each'),
      block('controls_whileUntil'), block('mas_wf_try'), block('mas_wf_fail', { inputs: { VALUE: textShadow('出错了') } }), block('mas_wf_end')]),
    category('时间', '#3c8a7c', [block('mas_wf_wait', { inputs: { AMOUNT: number(5) } }), block('mas_wf_wait_until', { inputs: { AT: textShadow('08:00') } }),
      block('mas_wf_wait_event'), block('mas_wf_now'), block('mas_wf_time_window')]),
    { kind: 'category' as const, name: '变量', colour: '#a04b78', custom: 'MAS_WF_VARIABLES' },
    category('运算与文本', '#5b67a5', ['math_arithmetic', 'logic_compare', 'logic_operation', 'logic_negate', 'text_join'].map(type => block(type))),
    category('数据', '#527d70', [block('mas_wf_payload'), block('mas_wf_log', { inputs: { VALUE: textShadow('') } }),
      ...['text', 'math_number', 'logic_boolean', 'logic_null', 'mas_json', 'lists_create_with'].map(type => block(type))]),
    category('JSON', '#527d70', [
      block('mas_wf_json_get', { inputs: { KEY: textShadow('键') } }), block('mas_path'), block('mas_object'),
      block('mas_wf_json_test', { inputs: { ARG: textShadow('键') } }), block('mas_wf_json_info'),
      block('mas_wf_json_at', { inputs: { INDEX: number(1) } }),
      block('mas_wf_json_find', { inputs: { KEY: textShadow('键'), EQUALS: textShadow('') } }),
      block('mas_wf_json_pluck', { inputs: { KEY: textShadow('键') } }), block('mas_wf_json_search', { inputs: { KEY: textShadow('键') } }),
      block('mas_wf_json_merge'), block('mas_wf_json_omit', { inputs: { KEY: textShadow('键') } }),
      block('mas_wf_json_text'), block('mas_wf_json_join', { inputs: { SEPARATOR: textShadow('，') } }),
    ]),
    ...[...plugins].map(([name, contents]) => category(name, '#b0643c', contents)),
  ] }
}

function themeColors() {
  const style = getComputedStyle(document.documentElement)
  const token = (key: string, fallback: string) => style.getPropertyValue(`--mas-${key}`).trim() || fallback
  return {
    workspaceBackgroundColour: token('background', '#f4f6fb'), toolboxBackgroundColour: token('surface', '#ffffff'),
    toolboxForegroundColour: token('text', '#17233c'), flyoutBackgroundColour: token('surface', '#ffffff'),
    flyoutForegroundColour: token('text', '#17233c'), scrollbarColour: token('muted', '#5e6c84'),
    insertionMarkerColour: token('focus', '#7885fc'), cursorColour: token('focus', '#7885fc'),
  }
}

const orphanWarning = '没有接在开始积木下面，不会执行。'

/** `defineNodeBlocks` registers the data blocks shared with the node workspace. */
export function createWorkflowWorkspace(host: HTMLElement, defineNodeBlocks: () => void, onChange: () => void) {
  Blockly.setLocale(Object.fromEntries(Object.entries(zhHans).filter((entry): entry is [string, string] => typeof entry[1] === 'string')))
  defineNodeBlocks()
  defineBlocks()
  let palette = themeColors()
  const theme = () => Blockly.Theme.defineTheme('masc-workflow', { name: 'masc-workflow', base: Blockly.Themes.Classic, componentStyles: palette,
    blockStyles: { mas_start_blocks: { colourPrimary: '#a5803b', colourSecondary: '#c4a56a', colourTertiary: '#7d6029', hat: 'cap' } } })
  const workspace = Blockly.inject(host, {
    toolbox: toolbox(), theme: theme(),
    media: import.meta.url.includes('/api/ui/v1/views/') ? new URL(/* @vite-ignore */ 'media/', import.meta.url).href : '/blockly-media/',
    sounds: false, trashcan: true, maxBlocks: 300,
    zoom: { controls: false, wheel: false, pinch: true, minScale: 0.4, maxScale: 1.6, startScale: 0.85 },
    move: { scrollbars: true, drag: true, wheel: true },
    grid: { spacing: 24, length: 2, colour: palette.scrollbarColour, snap: false },
  })
  workspace.registerToolboxCategoryCallback('MAS_WF_VARIABLES', () => {
    const variables = listVariables(workspace)
    if (!variables.length) return [{ kind: 'label', text: '先在「变量」面板里新建变量' }]
    return variables.flatMap(variable => [
      block('mas_wf_var_set', { fields: { VAR: { id: variable.id } } }), block('mas_wf_var_get', { fields: { VAR: { id: variable.id } } }),
    ])
  })
  const flagged = new Set<string>()
  const markOrphans = () => {
    const orphans = new Set(workspace.getTopBlocks(false).filter(item => !startTypes.includes(item.type) && !item.isInsertionMarker()).map(item => item.id))
    for (const id of [...flagged]) {
      if (orphans.has(id)) continue
      workspace.getBlockById(id)?.setWarningText(null)
      flagged.delete(id)
    }
    for (const id of orphans) {
      if (flagged.has(id)) continue
      workspace.getBlockById(id)?.setWarningText(orphanWarning)
      flagged.add(id)
    }
  }
  const change: Parameters<Blockly.WorkspaceSvg['addChangeListener']>[0] = event => {
    if (event.isUiEvent || workspace.isDragging()) return
    markOrphans()
    onChange()
  }
  workspace.addChangeListener(change)
  const resized = new ResizeObserver(() => Blockly.svgResize(workspace))
  resized.observe(host)
  const appearance = new MutationObserver(() => {
    const next = themeColors()
    if (JSON.stringify(palette) === JSON.stringify(next)) return
    palette = next
    workspace.setTheme(theme())
  })
  appearance.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-mas-mode'] })
  const variables = () => workspace.getVariableMap()
  return {
    state: () => Blockly.serialization.workspaces.save(workspace) as WorkspaceState,
    size: () => workspace.getAllBlocks(false).length,
    orphans: () => flagged.size,
    threads: () => workspace.getTopBlocks(false).filter(item => startTypes.includes(item.type)).length,
    zoom: (direction: number) => workspace.zoomCenter(direction),
    fit: () => workspace.zoomToFit(),
    setSources(next: WorkflowSources) {
      sources = { ...emptySources(), ...next }
      workspace.updateToolbox(toolbox())
    },
    variables: () => listVariables(workspace),
    createVariable(name: string, type: VariableType) {
      if (variables().getAllVariables().some(variable => variable.getName() === name)) throw new Error(`变量「${name}」已存在`)
      return variables().createVariable(name, type).getId()
    },
    removeVariable(id: string) {
      const variable = variables().getVariableById(id)
      if (variable) variables().deleteVariable(variable)
    },
    load(state: WorkspaceState, recordUndo = false) {
      Blockly.serialization.workspaces.load(state, workspace, { recordUndo })
      if (!recordUndo) workspace.clearUndo()
      markOrphans()
      workspace.scrollCenter()
    },
    dispose() {
      appearance.disconnect()
      resized.disconnect()
      workspace.removeChangeListener(change)
      workspace.dispose()
      sources = emptySources()
    },
  }
}
