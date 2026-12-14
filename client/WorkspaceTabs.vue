<script setup lang="ts">
import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { CirclePlus } from '@element-plus/icons-vue'
import { query } from '@auto-mas/plugin-sdk/web/api'

type Workflow = { id: string; name: string; enabled: boolean; editable?: boolean }

/** Switches between the two workspaces and lists the saved workflows, so that either editor leads to the other. */
const props = defineProps<{ active: 'node' | 'workflow'; currentId?: string; refresh: number }>()
const available = ref(false)
const workflows = shallowRef<Workflow[]>([])
const lifetime = new AbortController()
onScopeDispose(() => lifetime.abort())

async function load() {
  try {
    // The scheduler owns workflows. Without it only the node workspace exists.
    const editor = await query('workflows.editor', undefined, lifetime.signal) as { available: boolean }
    const rows = editor.available ? await query('workflows.list', undefined, lifetime.signal) as Workflow[] : []
    if (lifetime.signal.aborted) return
    available.value = editor.available
    workflows.value = rows.filter(row => row.editable !== false)
  } catch {
    if (!lifetime.signal.aborted) available.value = false
  }
}
onMounted(load)
watch(() => props.refresh, load)
const href = (id: string) => `/blockly/workflows/${encodeURIComponent(id)}`
</script>

<template>
  <nav class="blockly-tabs blockly-panel" aria-label="工作区">
    <div class="blockly-tab-list">
      <a href="/blockly" class="blockly-tab" :aria-current="props.active === 'node' ? 'page' : undefined">
        <strong>节点工作区</strong>
        <span>编写计算节点，编译成 Node.js</span>
      </a>
      <a v-if="available" href="/blockly/workflows/new" class="blockly-tab" :aria-current="props.active === 'workflow' ? 'page' : undefined">
        <strong>工作流工作区</strong>
        <span>编排托管、节点、等待和触发</span>
      </a>
      <span v-else class="blockly-tab" aria-disabled="true" title="启用调度中心后可用">
        <strong>工作流工作区</strong>
        <span>需要启用调度中心</span>
      </span>
    </div>
    <div v-if="available" class="blockly-tab-workflows">
      <span class="blockly-tab-label">工作流</span>
      <a v-for="item in workflows" :key="item.id" :href="href(item.id)" class="blockly-chip"
        :aria-current="props.active === 'workflow' && item.id === props.currentId ? 'page' : undefined">{{ item.name }}</a>
      <el-button tag="a" href="/blockly/workflows/new" size="small" type="primary" plain :icon="CirclePlus">新建工作流</el-button>
      <a href="/scheduler/workflows" class="blockly-tab-more">运行与历史</a>
    </div>
  </nav>
</template>
