<script setup lang="ts">
import { onMounted, onScopeDispose, ref, watch } from 'vue'
import { query } from '@auto-mas/plugin-sdk/web/api'

/** The two workspaces of this plugin, as a small switch in the toolbar of either one. */
const props = defineProps<{ active: 'node' | 'workflow'; refresh: number }>()
const available = ref(false)
const lifetime = new AbortController()
onScopeDispose(() => lifetime.abort())

async function load() {
  try {
    // The scheduler owns workflows. Without it only the node workspace exists.
    const editor = await query('workflows.editor', undefined, lifetime.signal) as { available: boolean }
    if (!lifetime.signal.aborted) available.value = editor.available
  } catch {
    if (!lifetime.signal.aborted) available.value = false
  }
}
onMounted(load)
watch(() => props.refresh, load)
</script>

<template>
  <nav class="blockly-switch" aria-label="工作区">
    <span v-if="props.active === 'node'" aria-current="page">节点</span>
    <a v-else href="/blockly" title="节点工作区：编写计算节点，编译成 Node.js">节点</a>
    <span v-if="props.active === 'workflow'" aria-current="page">工作流</span>
    <a v-else-if="available" href="/blockly/workflows/new" title="工作流工作区：编排托管、节点、等待和触发">工作流</a>
    <span v-else aria-disabled="true" title="启用调度中心后可用">工作流</span>
  </nav>
</template>
