<template>
  <section class="report-receipt-panel cross-panel" data-testid="report-receipt-panel">
    <header class="cross-panel-head">
      <h3>归档回执核对（报告签发侧）</h3>
      <div class="cross-actions">
        <button class="btn" type="button" data-testid="report-receipt-refresh" @click="refreshAll">重新核对回执</button>
      </div>
    </header>
    <p class="receipt-panel-desc">
      报告员可在此核对每个版本（含同编号更正件）真正到达归档侧的回执；回执按实际受理版本登记，班次交接期间持续有效。
    </p>

    <div class="receipt-check-list" data-testid="report-receipt-list">
      <article
        v-for="receipt in receipts"
        :key="receipt.versionKey + receipt.receiptNo"
        class="receipt-check-card"
        :data-testid="`report-receipt-${encodeKey(receipt.versionKey)}`"
      >
        <header class="receipt-check-head">
          <span class="receipt-report-no">{{ receipt.reportNo }}</span>
          <span class="tag tag-version">{{ receipt.versionLabel }}</span>
          <span v-if="receipt.isCorrection" class="tag tag-correction">更正版本</span>
          <span class="receipt-valid-badge" data-testid="report-receipt-valid">✓ 回执有效</span>
          <span class="receipt-kind" :class="receipt.kind">{{ receipt.kind === 'reconciled' ? '归档对账补登' : '批量接收出具' }}</span>
        </header>
        <dl class="receipt-check-grid">
          <div><dt>回执编号</dt><dd data-testid="report-receipt-no">{{ receipt.receiptNo }}</dd></div>
          <div><dt>实际收到版本</dt><dd>{{ receipt.acceptedVersion }}</dd></div>
          <div><dt>受理批次</dt><dd>{{ receipt.batchName || '原归档补登' }}</dd></div>
          <div><dt>负责班次 / 经办人</dt><dd>{{ receipt.operator.shift }} · {{ receipt.operator.name }}</dd></div>
          <div><dt>签收时间</dt><dd>{{ receipt.receivedAt }}</dd></div>
          <div><dt>归档档案行</dt><dd>#{{ receipt.archiveRowId }}</dd></div>
        </dl>
        <p v-if="receipt.isCorrection" class="receipt-relation">{{ receipt.relation }}</p>
        <RouterLink class="link" :to="`/archive?focus=${receipt.archiveRowId}`" data-testid="report-receipt-locate">
          到归档簿凭实际版本查档 →
        </RouterLink>
      </article>

      <article v-for="missing in missingVersions" :key="`missing-${missing.key}`" class="receipt-check-card receipt-missing-card" :data-testid="`report-receipt-missing-${encodeKey(missing.key)}`">
        <header class="receipt-check-head">
          <span class="receipt-report-no">{{ missing.reportNo }}</span>
          <span class="tag tag-version">{{ missing.version }}</span>
          <span class="receipt-pending-badge">尚未核对到归档回执</span>
        </header>
        <p class="muted">该已签发版本暂未在归档侧查到有效回执；若材料已到档，请档案员在「记录归档 → 批量接收」中受理或执行回执对账。</p>
      </article>

      <p v-if="!receipts.length && !missingVersions.length" class="empty-state">暂无已签发报告，签发报告后可在此核对归档回执。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { useArchiveReceive } from '@/composables/useArchiveReceive'
import { listEntries } from '@/api/local-service'
import { encodeKey, parseVersion, versionKey } from '@/domain/archive-receive'
import { reconcile } from '@/data/archive-receive-store'

const { state, refresh } = useArchiveReceive(false)

function refreshAll() {
  reconcile()
  refresh()
}

// 挂载即对账：REP-2 这类「已真正归档但回执没送到页面」会在此补出有效回执
refreshAll()

const receipts = computed(() =>
  state.value.receipts.slice().sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1)),
)

const issuedVersions = computed(() => {
  const rows = listEntries('report').items.filter((row) => String(row.status) === '已确认' && String(row['报告编号'] ?? '').trim())
  const map = new Map<string, { key: string; reportNo: string; version: string }>()
  for (const row of rows) {
    const reportNo = String(row['报告编号'] ?? '').trim()
    const version = parseVersion(row['生效版本'] ?? row['版本'] ?? row['版本号'])
    const key = versionKey(reportNo, version)
    if (!map.has(key)) map.set(key, { key, reportNo, version })
  }
  return [...map.values()]
})

const missingVersions = computed(() =>
  issuedVersions.value.filter((version) => !state.value.receipts.some((receipt) => receipt.versionKey === version.key)),
)
</script>

<style scoped>
.receipt-panel-desc { font-size: 12.5px; color: var(--muted); margin: 0 0 12px; line-height: 1.6; }
.receipt-check-list { display: flex; flex-direction: column; gap: 12px; }
.receipt-check-card { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; background: #fff; }
.receipt-missing-card { background: #fafafa; border-style: dashed; }
.receipt-check-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.receipt-report-no { font-size: 16px; font-weight: 700; }
.tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.7; }
.tag-version { background: #e6ede7; color: #344e40; }
.tag-correction { background: #fdf0e2; color: #9a5b12; border: 1px solid #ecc98f; }
.receipt-valid-badge { margin-left: auto; font-size: 12.5px; font-weight: 700; color: #166534; background: #e7f4ec; border-radius: 999px; padding: 2px 10px; }
.receipt-pending-badge { margin-left: auto; font-size: 12.5px; font-weight: 700; color: #9a5b12; background: #fdf0e2; border-radius: 999px; padding: 2px 10px; }
.receipt-kind { font-size: 11.5px; color: var(--muted); }
.receipt-kind.reconciled { color: #1d4ed8; }
.receipt-check-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 6px 18px; margin: 10px 0 6px; }
.receipt-check-grid dt { font-size: 12px; color: var(--muted); }
.receipt-check-grid dd { margin: 1px 0 0; font-size: 13px; font-weight: 600; word-break: break-all; }
.receipt-relation { font-size: 12.5px; line-height: 1.6; color: #50665e; background: #f6f8f5; border-radius: 8px; padding: 8px 10px; }
.muted { color: var(--muted); font-size: 12.5px; }
</style>
