import { createBlocklyProjects, createPublishedNodes } from './shared/blockly.ts'
import { compileWorkflowWorkspace, copyWorkflowWorkspace } from './shared/workflow-compiler.ts'
import { toolbox } from './shared/toolbox.ts'
import type { WorkflowSources } from './shared/workflow-toolbox.ts'
import { database as masDatabase, ui, type Feature, type FeatureRuntime } from '@auto-mas/plugin-sdk/server/features'

/** The part of the host's workflow engine the editor uses. The host validates every program it is handed. */
type WorkflowHost = { read(id: string): Promise<unknown>; save(input: unknown): Promise<unknown> }

const root = '/blockly'

export default function createFeature({ dataDir }: FeatureRuntime): Feature {
  return { id: 'blockly', name: 'Blockly 节点编辑器', description: '编排可复用节点和工作流。节点编译成 Node.js 模块，工作流由宿主解释执行。',
    optionalServices: ['mas.workflow'],
    component: { inject: ['mas.database', 'mas.ui'], apply(ctx) {
      const database = masDatabase(ctx)
      const editor = createBlocklyProjects(database)
      const published = createPublishedNodes(database, dataDir)
      // Both workspaces are a canvas with a toolbar, so they ask for the whole page. A host that does not know the layout ignores it.
      const page = { id: 'blockly', path: root, view: 'builtin:blockly', layout: 'full' as const, title: 'Blockly 节点编辑器', icon: 'blockly', components: [] }
      ui(ctx).scope(ctx, page, {
        'blockly.toolbox': async ({ kind, search }, actor) => {
          if (search !== undefined && typeof search !== 'string') throw new Error('积木搜索词必须是文本')
          if (kind === 'node') return toolbox(kind, search)
          if (kind !== 'workflow') throw new Error('请选择 node 或 workflow 工具箱')
          const sources = ui(ctx).queries.get('workflows.sources')
          if (!sources) throw new Error('工作流工具箱需要启用调度中心')
          return toolbox(kind, search, await sources({}, actor) as WorkflowSources)
        },
        'blockly.projects': () => editor.list(),
        'blockly.project': input => editor.get(input.id),
        'blockly.preview': input => editor.preview(input.workspace),
        'blockly.artifacts': () => published.list(),
      }, {
        'blockly.save': input => editor.save(input),
        'blockly.publish': input => editor.publish(input),
      })
      // The workflow workspace needs the scheduler. Without it the node workspace keeps working on its own.
      ctx.inject(['mas.workflow'], scope => {
        const engine = () => scope.get('mas.workflow') as WorkflowHost
        const registry = ui(scope)
        registry.scope(scope, undefined, {
          'blockly.workflow': input => engine().read(String(input.id ?? '')),
          'blockly.workflow.compile': input => ({ program: compileWorkflowWorkspace(input.workspace) }),
        }, {
          'blockly.workflow.save': input => {
            const workspace = copyWorkflowWorkspace(input.workspace)
            return engine().save({ id: input.id ?? '', revision: input.revision ?? 0, name: input.name, enabled: input.enabled === true,
              options: input.options, program: compileWorkflowWorkspace(workspace), workspace })
          },
        }, { capability: 'workspace.manage' })
        registry.pageRoutes(scope, route => {
          const match = /^\/blockly\/workflows\/([\w-]+)$/u.exec(route)
          if (!match) return undefined
          return { ...page, id: 'blockly-workflow', path: route, nav: false, parent: '/scheduler/workflows',
            title: match[1] === 'new' ? '新建工作流' : '编辑工作流' }
        }, { match: () => ({ capability: 'workspace.manage' }) })
      })
    } },
  }
}

