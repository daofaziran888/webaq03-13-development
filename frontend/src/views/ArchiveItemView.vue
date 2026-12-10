<template>
  <section class="page archive-item-page" data-testid="archive-item-page">
    <RouterLink class="back-link" :to="`/archive/batch/${batchId}`" data-testid="item-back">← 返回批次「{{ batch?.name ?? '' }}」</RouterLink>

    <div v-if="!batch || !item" class="batch-not-found" data-testid="item-not-found">
      <h2>找不到该批次条目</h2>
      <RouterLink class="btn primary" to="/archive/batches">返回批量接收清单</RouterLink>
    </div>

    <template v-else>
      <!-- 顶部办理卡：提交确认控件位于页首不远处，390×844 下顶边远小于 1080px -->
      <header class="item-action-card" data-testid="item-action-card">
        <div class="item-action-title">
          <h2 data-testid="item-title">{{ item.reportNo }} {{ item.versionLabel }}</h2>
          <div class="item-title-tags">
            <span class="tag tag-version">{{ item.versionLabel }}</span>
            <span v-if="item.isCorrection" class="tag tag-correction">同编号独立更正版本</span>
            <span class="tag tag-batch">{{ batch.name }} · {{ batch.owner.shift }}</span>
          </div>
        </div>
        <div class="item-action-buttons">
          <button
            class="btn primary submit-confirm-btn"
            type="button"
            data-testid="archive-item-submit"
            :disabled="submitting"
            @click="handleSubmit"
          >
            {{ submitting ? '提交中…' : '提交确认' }}
          </button>
          <RouterLink class="btn" :to="`/archive/batch/${batchId}`">返回批次</RouterLink>
        </div>
      </header>

      <!-- 裁决结果：回执 / 责任边界 / 材料不齐 -->
      <div
        v-if="verdict"
        class="verdict-panel"
        :class="`verdict-${verdict.code}`"
        data-testid="submit-verdict"
      >
        <template v-if="verdict.code === 'received' || verdict.code === 'already-mine'">
          <h3 data-testid="receipt-title">归档回执已出具</h3>
          <div class="receipt-card" data-testid="receipt-card">
            <dl class="receipt-grid">
              <div><dt>回执编号</dt><dd data-testid="receipt-no">{{ verdict.receipt.receiptNo }}</dd></div>
              <div><dt>实际受理版本</dt><dd data-testid="receipt-version">{{ verdict.receipt.acceptedVersion }}</dd></div>
              <div><dt>接收批次</dt><dd data-testid="receipt-batch">{{ verdict.receipt.batchName }}（{{ verdict.receipt.batchId }}）</dd></div>
              <div><dt>负责班次 / 经办人</dt><dd data-testid="receipt-operator">{{ verdict.receipt.operator.shift }} · {{ verdict.receipt.operator.name }}</dd></div>
              <div><dt>签收时间</dt><dd data-testid="receipt-time">{{ verdict.receipt.receivedAt }}</dd></div>
              <div><dt>归档档案行</dt><dd>#{{ verdict.receipt.archiveRowId }}</dd></div>
            </dl>
            <p v-if="verdict.code === 'received' && verdict.competingBatches.length" class="boundary-note" data-testid="boundary-note">
              责任边界：同一实际版本也曾被
              {{ verdict.competingBatches.map((b) => `「${b.name}」（${b.owner.shift}）`).join('、') }}
              选入待收；本次由本批次「{{ batch.name }}」先完成提交受理，收件责任归 {{ batch.owner.shift }}（{{ batch.owner.name }}）。
            </p>
            <p v-else-if="verdict.code === 'already-mine'" class="boundary-note">
              该条目已在本批次签收，以下回执即为原接收凭据，无需重复提交。
            </p>
            <div class="receipt-actions">
              <RouterLink class="btn primary" :to="`/archive?focus=${verdict.receipt.archiveRowId}`" data-testid="item-view-archive">
                在归档簿中查看该档案
              </RouterLink>
              <RouterLink class="btn" :to="`/report`" data-testid="item-view-report">到签发页面核对回执</RouterLink>
            </div>
          </div>
        </template>

        <template v-else-if="verdict.code === 'received-by-other'">
          <h3>该更正件已由另一班接收</h3>
          <p class="block-message" data-testid="submit-blocked-message">
            {{ item.reportNo }} {{ verdict.receipt.versionLabel }} 已于 {{ verdict.receipt.receivedAt }}
            由「{{ verdict.receipt.batchName }}」（负责班次：{{ verdict.receipt.operator.shift }} · {{ verdict.receipt.operator.name }}）
            完成接收，归档回执 <strong data-testid="blocked-receipt-no">{{ verdict.receipt.receiptNo }}</strong>。
            本批次「{{ batch.name }}」不能重复接收同一份实际版本。
          </p>
          <div class="receipt-card compact" data-testid="blocked-receipt-card">
            <dl class="receipt-grid">
              <div><dt>实际版本</dt><dd>{{ verdict.receipt.acceptedVersion }}</dd></div>
              <div><dt>责任批次</dt><dd data-testid="blocked-owner-batch">{{ verdict.receipt.batchName }}</dd></div>
              <div><dt>负责班次</dt><dd data-testid="blocked-owner-shift">{{ verdict.receipt.operator.shift }} · {{ verdict.receipt.operator.name }}</dd></div>
            </dl>
            <div class="receipt-actions">
              <RouterLink
                v-if="verdict.ownerBatch"
                class="btn primary"
                :to="`/archive/batch/${verdict.ownerBatch.id}`"
                data-testid="goto-owner-batch"
              >
                按所示批次找到负责班次（{{ verdict.ownerBatch.name }}）
              </RouterLink>
              <RouterLink class="btn" :to="`/archive?focus=${verdict.receipt.archiveRowId}`">凭实际版本查档</RouterLink>
            </div>
          </div>
        </template>

        <template v-else>
          <h3>暂时不能接收</h3>
          <p class="block-message" data-testid="submit-missing-message">{{ verdict.reason }}</p>
          <p class="muted">该条目仍保留在原批次「{{ batch.name }}」中，状态为尚待办理；材料补齐后可在此继续提交。</p>
        </template>
      </div>

      <!-- 已存在回执（重开已办项）时直接展示凭据 -->
      <div v-if="existingReceipt && !verdict" class="verdict-panel verdict-received" data-testid="existing-receipt-panel">
        <h3>该条目已签收 · 接收凭据</h3>
        <div class="receipt-card" data-testid="receipt-card">
          <dl class="receipt-grid">
            <div><dt>回执编号</dt><dd data-testid="receipt-no">{{ existingReceipt.receiptNo }}</dd></div>
            <div><dt>实际受理版本</dt><dd data-testid="receipt-version">{{ existingReceipt.acceptedVersion }}</dd></div>
            <div><dt>接收批次</dt><dd data-testid="receipt-batch">{{ existingReceipt.batchName }}</dd></div>
            <div><dt>负责班次 / 经办人</dt><dd data-testid="receipt-operator">{{ existingReceipt.operator.shift }} · {{ existingReceipt.operator.name }}</dd></div>
            <div><dt>签收时间</dt><dd data-testid="receipt-time">{{ existingReceipt.receivedAt }}</dd></div>
          </dl>
          <div class="receipt-actions">
            <RouterLink class="btn primary" :to="`/archive?focus=${existingReceipt.archiveRowId}`" data-testid="item-view-archive">
              凭实际版本查档
            </RouterLink>
          </div>
        </div>
      </div>

      <!-- 版本与材料核对区 -->
      <section class="item-detail-grid">
        <article class="detail-card" data-testid="version-card">
          <h3>实际受理版本</h3>
          <dl>
            <div><dt>报告编号</dt><dd>{{ item.reportNo }}</dd></div>
            <div><dt>版本</dt><dd>{{ item.versionLabel }}<span v-if="item.isCorrection" class="inline-tag">更正重新签发</span></dd></div>
            <div v-if="reportRow"><dt>委托单位</dt><dd>{{ reportRow['委托单位'] || '—' }}</dd></div>
            <div v-if="reportRow"><dt>签发日期</dt><dd>{{ reportRow['签发日期'] || '—' }}</dd></div>
            <div v-if="reportRow"><dt>签发状态</dt><dd>{{ reportRow.status }}</dd></div>
            <div><dt>版本关系</dt><dd class="relation-text" data-testid="item-relation-text">{{ item.relation }}</dd></div>
          </dl>
        </article>

        <article class="detail-card" data-testid="archive-card">
          <h3>归档簿档案</h3>
          <dl v-if="archiveRow">
            <div><dt>档案行</dt><dd>#{{ archiveRow.id }}（当前状态：{{ archiveRow.status }}）</dd></div>
            <div><dt>档案编号</dt><dd>{{ archiveRow['档案编号'] || '—' }}</dd></div>
            <div><dt>归档日期</dt><dd>{{ archiveRow['归档日期'] || '—' }}</dd></div>
            <div><dt>保存年限</dt><dd>{{ archiveRow['保存年限'] || '—' }}</dd></div>
            <div><dt>登记编号</dt><dd>{{ archiveRow['登记编号'] || '—' }}</dd></div>
            <div><dt>负责人</dt><dd>{{ archiveRow['负责人'] || '—' }}</dd></div>
            <div><dt>生效版本</dt><dd>{{ archiveRow['生效版本'] || item.versionLabel }}</dd></div>
          </dl>
          <p v-else class="muted">提交确认后将在归档簿建立 / 关联对应档案行（同一实际版本不会重复建档）。</p>
        </article>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'

import { useArchiveReceive } from '@/composables/useArchiveReceive'
import { listEntries } from '@/api/local-service'
import { decodeKey, type SubmitVerdict } from '@/domain/archive-receive'
import { reconcile, submitItem } from '@/data/archive-receive-store'

const route = useRoute()
const batchId = String(route.params.batchId ?? '')
const itemKey = decodeKey(String(route.params.itemKey ?? ''))
const { state, refresh } = useArchiveReceive(false)

// 直接进入办理页也先对账一次
reconcile(batchId)
refresh()

const submitting = ref(false)
const verdict = ref<SubmitVerdict | null>(null)

const batch = computed(() => state.value.batches.find((candidate) => candidate.id === batchId))
const item = computed(() => batch.value?.items.find((candidate) => candidate.key === itemKey))

const existingReceipt = computed(() =>
  item.value ? state.value.receipts.find((receipt) => receipt.versionKey === item.value!.key) : undefined,
)
const blockedByOther = computed(() => Boolean(existingReceipt.value && existingReceipt.value.batchId !== batchId))

// 重开「已被另一班签收」的条目时，进入办理页即给出责任裁决；
// 经办人仍可点击提交确认，由 CAS 返回同样的边界结论（不会重复受理）。
if (existingReceipt.value && existingReceipt.value.batchId !== batchId) {
  const ownerBatch = state.value.batches.find((candidate) => candidate.id === existingReceipt.value!.batchId)
  verdict.value = { code: 'received-by-other', receipt: existingReceipt.value, ownerBatch }
}

const reportRow = computed(() => {
  if (!item.value || item.value.source !== 'report') return undefined
  const rows = listEntries('report').items
  if (item.value.reportRowId !== undefined) {
    const byId = rows.find((row) => Number(row.id) === Number(item.value!.reportRowId))
    if (byId) return byId
  }
  return rows.find((row) => String(row['报告编号'] ?? '').trim() === item.value!.reportNo)
})

const archiveRow = computed(() => {
  const rows = listEntries('archive').items
  const id = item.value?.archiveRowId ?? existingReceipt.value?.archiveRowId
  if (id !== undefined) return rows.find((row) => Number(row.id) === Number(id))
  if (item.value) {
    return rows.find((row) => String(row['档案编号'] ?? '').trim() === item.value!.reportNo)
  }
  return undefined
})

function handleSubmit() {
  if (submitting.value) return
  submitting.value = true
  try {
    const result = submitItem(batchId, itemKey)
    verdict.value = result
    refresh()
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.back-link { display: inline-block; margin-bottom: 12px; font-size: 13px; color: var(--brand); text-decoration: none; }
.batch-not-found { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 40px 20px; text-align: center; }
.item-action-card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; position: sticky; top: 0; z-index: 5; box-shadow: 0 2px 10px rgb(16 24 32 / 6%); }
.item-action-title h2 { margin: 0 0 6px; font-size: 22px; }
.item-title-tags { display: flex; gap: 6px; flex-wrap: wrap; }
.item-action-buttons { display: flex; gap: 10px; flex-wrap: wrap; }
.submit-confirm-btn { min-width: 132px; font-size: 15px; min-height: 46px; }
.tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.7; }
.tag-version { background: #e6ede7; color: #344e40; }
.tag-correction { background: #fdf0e2; color: #9a5b12; border: 1px solid #ecc98f; }
.tag-batch { background: #e8f0fe; color: #1d4ed8; }
.verdict-panel { margin-top: 16px; background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; }
.verdict-received { border-left: 5px solid #16a34a; }
.verdict-received-by-other { border-left: 5px solid #b42318; background: #fffafa; }
.verdict-material-missing { border-left: 5px solid #b7791f; background: #fffdf7; }
.verdict-panel h3 { margin: 0 0 10px; font-size: 17px; }
.block-message { line-height: 1.7; font-size: 14px; }
.boundary-note { font-size: 12.5px; line-height: 1.7; color: #50665e; background: #f6f8f5; border-radius: 8px; padding: 8px 10px; }
.receipt-card { border: 1px solid #d8e6dc; border-radius: 10px; padding: 12px 14px; background: #fbfdfb; }
.receipt-card.compact { background: #fff; }
.receipt-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px 18px; margin: 0; }
.receipt-grid dt { font-size: 12px; color: var(--muted); }
.receipt-grid dd { margin: 2px 0 0; font-size: 14px; font-weight: 600; word-break: break-all; }
.receipt-actions { display: flex; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
.receipt-actions .btn { white-space: nowrap; }
.item-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
.detail-card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
.detail-card h3 { margin: 0 0 10px; font-size: 15px; }
.detail-card dl { margin: 0; display: flex; flex-direction: column; gap: 8px; }
.detail-card dt { font-size: 12px; color: var(--muted); }
.detail-card dd { margin: 2px 0 0; font-size: 13.5px; line-height: 1.6; }
.relation-text { background: #f6f8f5; border-radius: 8px; padding: 8px 10px; }
.inline-tag { display: inline-block; margin-left: 8px; font-size: 11px; color: #9a5b12; background: #fdf0e2; border: 1px solid #ecc98f; border-radius: 999px; padding: 0 8px; }
.muted { color: var(--muted); font-size: 12.5px; }
@media (max-width: 720px) {
  .item-detail-grid { grid-template-columns: 1fr; }
  .item-action-card { position: static; }
  .item-action-buttons { width: 100%; }
  .item-action-buttons .btn { flex: 1; }
}
</style>
