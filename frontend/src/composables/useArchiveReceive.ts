import { onBeforeUnmount, ref } from 'vue'

import { getReceiveState, subscribeReceive, reconcile } from '@/data/archive-receive-store'
import type { ReceiveState } from '@/domain/archive-receive'

/** 批次状态的响应式入口：本页动作与其它页面写入都会触发刷新 */
export function useArchiveReceive(autoReconcile = false) {
  const state = ref<ReceiveState>(getReceiveState())

  function refresh() {
    state.value = getReceiveState()
  }

  const unsubscribe = subscribeReceive(refresh)
  onBeforeUnmount(unsubscribe)

  if (autoReconcile) {
    reconcile()
    refresh()
  }

  return { state, refresh }
}
