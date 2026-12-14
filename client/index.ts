import NodeEditor from './BlocklyPage.vue'
import WorkflowEditor from './WorkflowEditorPage.vue'
import { createApp, h, shallowRef, type Component } from 'vue'
import ElementPlus from 'element-plus'
import type { Page } from '@auto-mas/plugin-sdk/web/api'

// One view, two workspaces: nodes compile to Node.js modules, workflows are interpreted by the host.
const editorFor = (page: Page): Component => page.path?.startsWith('/blockly/workflows/') ? WorkflowEditor : NodeEditor
const views: Record<string, (page: Page) => Component> = {
  'builtin:blockly': editorFor,
}

type PageContext = { page: Page; refresh: number; changed(): void; navigate(href: string): void }
export function mount(element: HTMLElement, context: PageContext) {
  const state = shallowRef(context)
  if (!views[context.page.view ?? '']) throw new Error('插件客户端不支持当前页面')
  const app = createApp({ render: () => {
    const { page } = state.value
    return h(views[page.view ?? '']?.(page) ?? NodeEditor, { key: page.path, page, refresh: state.value.refresh, onChanged: state.value.changed, onNavigate: state.value.navigate })
  } })
  app.use(ElementPlus)
  const css = document.createElement('link')
  css.rel = 'stylesheet'
  css.href = new URL(/* @vite-ignore */ './style.css', import.meta.url).href
  document.head.append(css)
  app.mount(element)
  return { update(next?: PageContext) { state.value = { ...(next ?? context) } }, dispose() { app.unmount(); css.remove() } }
}
