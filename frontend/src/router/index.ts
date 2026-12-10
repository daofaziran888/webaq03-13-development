import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import ArchiveBatchesView from '@/views/ArchiveBatchesView.vue'
import ArchiveBatchView from '@/views/ArchiveBatchView.vue'
import ArchiveItemView from '@/views/ArchiveItemView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 记录归档 · 批量接收（静态段优先于 /:moduleKey 动态段）
    { path: '/archive/batches', name: 'archive-batches', component: ArchiveBatchesView },
    { path: '/archive/batch/:batchId', name: 'archive-batch', component: ArchiveBatchView },
    {
      path: '/archive/batch/:batchId/item/:itemKey',
      name: 'archive-item',
      component: ArchiveItemView,
    },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
