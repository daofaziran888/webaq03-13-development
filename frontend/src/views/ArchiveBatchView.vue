<template>
  <section class="page archive-batch-page" data-testid="archive-batch-page">
    <RouterLink class="back-link" to="/archive/batches" data-testid="batch-back">← 返回批量接收清单</RouterLink>

    <div v-if="!batch" class="batch-not-found" data-testid="batch-not-found">
      <h2>找不到该接收批次</h2>
      <p>批次可能已被重置。可回到批量接收清单查看现存批次。</p>
      <RouterLink class="btn primary" to="/archive/batches">返回批量接收</RouterLink>
    </div>

    <template v-else>
      <header class="batch-detail-head" data-testid="batch-detail-head">
        <div class="batch-detail-title">
          <h2 data-testid="batch-detail-name">{{ batch.name }}</h2>
          <span class="batch-code">{{ batch.code }}</span>
          <span class="batch-status" :class="allSigned ? 'done' : 'ongoing'" data-testid="batch-detail-status">
            {{ allSigned ? '批次已办结' : '批次进行中 · 可中断恢复' }}
          </span>
        </div>
        <p class="batch-detail-owner" data-testid="batch-detail-owner">
          责任班次：<strong>{{ batch.owner.shift }}</strong> · {{ batch.owner.name }}
          <span class="muted">建批时间 {{ batch.createdAt }}</span>
        </p>
        <p class="batch-detail-summary" data-testid="batch-progress">
          共 {{ batch.items.length }} 项：已签收 {{ signedCount }} · 待办理 {{ pendingCount }} · 材料不齐 {{ missingCount }}
        </p>
        <p class="resume-rule">重开本批次只允许继续未办事项；已受理报告仍可凭实际版本与回执查档。</p>
      </header>

      <div class="batch-items" data-testid="batch-items">
        <article
          v-for="item in batch.items"
          :key="item.key"
          class="batch-item-card"
          :class="itemCardClass(item)"
          :data-testid="`batch-item-${encodeKey(item.key)}`"
          :data-state="phaseOf(item)"
        >
          <header class="item-card-head">
            <div class="item-id-line">
              <span class="item-report-no">{{ item.reportNo }}</span>
              <span class="tag tag-version" :data-testid="`item-version-${encodeKey(item.key)}`">{{ item.versionLabel }}</span>
              <span v-if="item.isCorrection" class="tag tag-correction">独立更正版本</span>
              <span class="item-phase-badge" :class="phaseBadgeClass(item)" :data-testid="`item-phase-${encodeKey(item.key)}`">
                {{ phaseLabelText(item) }}
              </span>
            </div>
            <div class="item-actions-head">
              <RouterLink
                class="btn primary small"
                :to="`/archive/batch/${batch.id}/item/${encodeKey(item.key)}`"
                :data-testid="`batch-reenter-${encodeKey(item.key)}`"
              >
                重新进入
              </RouterLink>
              <RouterLink
                v-if="phaseOf(item) === 'signed'"
                class="btn small"
                :to="`/archive?focus=${item.archiveRowId ?? receiptOf(item)?.archiveRowId}`"
                :data-testid="`batch-locate-${encodeKey(item.key)}`"
              >
                凭实际版本查档
              </RouterLink>
            </div>
          </header>

          <p v-if="item.isCorrection" class="item-relation" :data-testid="`item-relation-${encodeKey(item.key)}`">
            {{ item.relation }}
          </p>

          <!-- 责任边界 / 当次可领取范围，逐条呈现 -->
          <div class="item-scope" :class="`scope-box-${scopeOf(item).status}`" :data-testid="`item-scope-${encodeKey(item.key)}`">
            <template v-if="scopeOf(item).status === 'signed-other'">
              <p class="scope-title">已由另一班接收 · 责任边界明确</p>
              <p>{{ scopeOf(item).detail }}</p>
              <div v-if="scopeOf(item).ownerReceipt" class="receipt-inline" :data-testid="`other-receipt-${encodeKey(item.key)}`">
                <span>回执编号：<strong :data-testid="`other-receipt-no-${encodeKey(item.key)}`">{{ scopeOf(item).ownerReceipt!.receiptNo }}</strong></span>
                <span>签收时间：{{ scopeOf(item).ownerReceipt!.receivedAt }}</span>
                <span>实际版本：{{ scopeOf(item).ownerReceipt!.acceptedVersion }}</span>
                <RouterLink
                  v-if="scopeOf(item).ownerBatch"
                  class="link"
                  :to="`/archive/batch/${scopeOf(item).ownerBatch!.id}`"
                  :data-testid="`goto-owner-batch-${encodeKey(item.key)}`"
                >
                  按所示批次找到负责班次：{{ scopeOf(item).ownerBatch!.name }}（{{ scopeOf(item).ownerBatch!.owner.shift }}）→
                </RouterLink>
              </div>
            </template>

            <template v-else-if="scopeOf(item).status === 'signed-mine'">
              <p class="scope-title">本批次已签收</p>
              <p>{{ scopeOf(item).detail }}</p>
              <div v-if="receiptOf(item)" class="receipt-inline" :data-testid="`my-receipt-${encodeKey(item.key)}`">
                <span>回执编号：<strong>{{ receiptOf(item)!.receiptNo }}</strong></span>
                <span>负责班次：{{ receiptOf(item)!.operator.shift }} · {{ receiptOf(item)!.operator.name }}</span>
                <span>签收时间：{{ receiptOf(item)!.receivedAt }}</span>
                <RouterLink class="link" :to="`/archive/batch/${batch.id}/item/${encodeKey(item.key)}`">查看接收凭据 →</RouterLink>
              </div>
            </template>

            <template v-else-if="scopeOf(item).status === 'pending-other'">
              <p class="scope-title">仍由另一批待收</p>
              <p>{{ scopeOf(item).detail }}</p>
              <ul class="competing-list">
                <li v-for="other in scopeOf(item).competingBatches" :key="other.id">
                  <RouterLink class="link" :to="`/archive/batch/${other.id}`">
                    批次「{{ other.name }}」 · 负责班次 {{ other.owner.shift }}（{{ other.owner.name }}）→
                  </RouterLink>
                </li>
              </ul>
            </template>

            <template v-else-if="scopeOf(item).status === 'missing'">
              <p class="scope-title">尚待办理 · 材料不齐</p>
              <p>{{ scopeOf(item).detail }}</p>
            </template>

            <template v-else>
              <p class="scope-title">自己可收</p>
              <p>{{ scopeOf(item).detail }}</p>
            </template>
          </div>

          <footer class="item-card-foot">
            <span class="muted">条目键 {{ item.key }}</span>
            <RouterLink
              class="link"
              :to="`/archive/batch/${batch.id}/item/${encodeKey(item.key)}`"
              :data-testid="`batch-open-item-${encodeKey(item.key)}`"
            >
              {{ phaseOf(item) === 'signed' ? '查看接收凭据' : '续办该件' }}
            </RouterLink>
          </footer>
        </article>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { useArchiveReceive } from '@/composables/useArchiveReceive'
import { listEntries } from '@/api/local-service'
import {
  type BatchItem,
  type ItemPhase,
  type ScopeInfo,
  encodeKey,
  itemPhase,
  phaseLabel,
  resolveReportMaterial,
  scopeForVersion,
} from '@/domain/archive-receive'
import { reconcile } from '@/data/archive-receive-store'

const route = useRoute()
const batchId = String(route.params.batchId ?? '')
const { state, refresh } = useArchiveReceive(false)

// 进入批次即做一次回执对账：覆盖「已真正归档但回执没送到页面」的 REP-2 类情形
reconcile(batchId)
refresh()

const batch = computed(() => state.value.batches.find((candidate) => candidate.id === batchId))
const reportRows = computed(() => listEntries('report').items)
const archiveRows = computed(() => listEntries('archive').items)

function receiptOf(item: BatchItem) {
  return state.value.receipts.find((receipt) => receipt.versionKey === item.key)
}

function materialOf(item: BatchItem): { valid: boolean; reason: string } {
  if (item.source === 'report') {
    return resolveReportMaterial(item.reportNo, item.version, reportRows.value)
  }
  const row = archiveRows.value.find((r) => Number(r.id) === Number(item.archiveRowId))
  return row ? { valid: true, reason: '' } : { valid: false, reason: '归档簿中找不到对应在办材料' }
}

function phaseOf(item: BatchItem): ItemPhase {
  return itemPhase(item, state.value, reportRows.value, archiveRows.value)
}

function scopeOf(item: BatchItem): ScopeInfo {
  return scopeForVersion(item.key, state.value, materialOf(item), batchId)
}

function phaseLabelText(item: BatchItem): string {
  const phase = phaseOf(item)
  const scope = scopeOf(item)
  // 跨批次责任优先：本批次条目对应的版本已被其它班签收时，明确显示「他班已收」
  if (scope.status === 'signed-other') return '他班已收'
  if (phase === 'signed') return '已签收'
  if (phase === 'material-missing') return '尚待办理（材料不齐）'
  if (scope.status === 'pending-other') return '待办理·他批同件'
  return phaseLabel(phase, scope)
}

const signedCount = computed(() => (batch.value ? batch.value.items.filter((item) => phaseOf(item) === 'signed').length : 0))
const pendingCount = computed(() =>
  batch.value ? batch.value.items.filter((item) => phaseOf(item) === 'pending').length : 0,
)
const missingCount = computed(() =>
  batch.value ? batch.value.items.filter((item) => phaseOf(item) === 'material-missing').length : 0,
)
const allSigned = computed(() => Boolean(batch.value && batch.value.items.length > 0 && signedCount.value === batch.value.items.length))

function itemCardClass(item: BatchItem): string {
  const phase = phaseOf(item)
  if (phase === 'signed') {
    const receipt = receiptOf(item)
    return receipt && receipt.batchId !== batchId ? 'card-other' : 'card-signed'
  }
  if (phase === 'material-missing') return 'card-missing'
  const scope = scopeOf(item)
  if (scope.status === 'pending-other') return 'card-competing'
  return 'card-pending'
}

function phaseBadgeClass(item: BatchItem): string {
  return `phase-badge phase-${phaseOf(item)}`
}
</script>

<style scoped>
.back-link { display: inline-block; margin-bottom: 12px; font-size: 13px; color: var(--brand); text-decoration: none; }
.batch-not-found { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 40px 20px; text-align: center; }
.batch-detail-head { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; }
.batch-detail-title { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.batch-detail-title h2 { margin: 0; font-size: 26px; }
.batch-code { font-family: "IBM Plex Mono", monospace; font-size: 12px; color: var(--muted); }
.batch-status { font-size: 12px; padding: 2px 10px; border-radius: 999px; }
.batch-status.ongoing { background: #fdf0e2; color: #9a5b12; }
.batch-status.done { background: #e7f4ec; color: #166534; }
.batch-detail-owner { margin: 8px 0 4px; font-size: 14px; }
.batch-detail-summary { margin: 4px 0; font-weight: 600; font-size: 14px; }
.resume-rule { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
.batch-items { display: flex; flex-direction: column; gap: 14px; }
.batch-item-card { background: #fff; border: 1px solid var(--border); border-left-width: 5px; border-radius: 12px; padding: 14px 16px; }
.card-pending { border-left-color: #1f6feb; }
.card-competing { border-left-color: #b7791f; }
.card-missing { border-left-color: #b42318; background: #fffafa; }
.card-signed { border-left-color: #16a34a; }
.card-other { border-left-color: #b42318; }
.item-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.item-actions-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.item-actions-head .btn { white-space: nowrap; }
.item-id-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.item-report-no { font-size: 17px; font-weight: 700; }
.tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.7; }
.tag-version { background: #e6ede7; color: #344e40; }
.tag-correction { background: #fdf0e2; color: #9a5b12; border: 1px solid #ecc98f; }
.phase-badge { font-size: 12px; padding: 2px 10px; border-radius: 999px; font-weight: 600; }
.phase-pending { background: #e8f0fe; color: #1d4ed8; }
.phase-signed { background: #e7f4ec; color: #166534; }
.phase-material-missing { background: #fde8e6; color: #b42318; }
.item-relation { margin: 8px 0; font-size: 12.5px; line-height: 1.6; color: #50665e; background: #f6f8f5; border-radius: 8px; padding: 8px 10px; }
.item-scope { border-radius: 8px; padding: 10px 12px; margin: 8px 0; font-size: 13px; line-height: 1.6; border: 1px solid transparent; }
.item-scope p { margin: 2px 0; }
.scope-box-claimable { background: #f0f7ff; border-color: #cfe0fb; }
.scope-box-pending-other { background: #fdf6ec; border-color: #f0dcc0; }
.scope-box-signed-mine { background: #eef6ff; border-color: #cfe0fb; }
.scope-box-signed-other { background: #fdeeee; border-color: #f3c9c4; }
.scope-box-missing { background: #fdeeee; border-color: #f3c9c4; }
.scope-title { font-weight: 700; }
.scope-box-signed-other .scope-title { color: #b42318; }
.scope-box-missing .scope-title { color: #b42318; }
.scope-box-pending-other .scope-title { color: #9a5b12; }
.scope-box-claimable .scope-title { color: #1d4ed8; }
.scope-box-signed-mine .scope-title { color: #1d4ed8; }
.receipt-inline { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(0,0,0,0.12); font-size: 12.5px; }
.competing-list { margin: 4px 0 0; padding-left: 18px; }
.item-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
.muted { color: var(--muted); font-size: 12px; }
.btn.small { min-height: 36px; padding: 4px 14px; font-size: 13px; }
@media (max-width: 480px) {
  .batch-item-card { padding: 12px; }
  .item-actions-head .btn { width: 100%; }
}
</style>
