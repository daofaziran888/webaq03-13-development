<template>
  <section class="page archive-batches-page" data-testid="archive-batches-page">
    <header class="page-head">
      <div>
        <h2>批量接收</h2>
        <p class="page-desc">
          一次挑选几份已签发报告建立接收批次；中断后可恢复原批次，只继续未办事项，已签收报告凭实际版本与回执查档。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" type="button" data-testid="batch-new" @click="openCreate">
          新增批量接收
        </button>
      </div>
    </header>

    <div class="operator-bar" data-testid="operator-bar">
      <span class="operator-label">当前当班档案员：</span>
      <div class="shift-chips" role="group" aria-label="选择班次">
        <button
          v-for="choice in SHIFT_CHOICES"
          :key="choice.id"
          type="button"
          class="shift-chip"
          :class="{ active: state.operator.shift === choice.shift }"
          :data-testid="`operator-shift-${choice.shift}`"
          @click="chooseShift(choice)"
        >
          {{ choice.shift }}
        </button>
      </div>
      <input
        v-model="operatorName"
        class="operator-name-input"
        data-testid="operator-name"
        aria-label="经办人姓名"
        placeholder="经办人姓名"
        @input="commitName"
      />
      <span class="operator-hint-line">新建批次与回执将记录该班次为责任方；两班均有归档资格。</span>
    </div>

    <div class="batch-list" data-testid="batch-list">
      <article
        v-for="batch in state.batches"
        :key="batch.id"
        class="batch-card"
        :data-testid="`batch-card-${batch.id}`"
        :data-batch-id="batch.id"
      >
        <div class="batch-card-main">
          <header class="batch-card-head">
            <h3 :data-testid="`batch-name-${batch.id}`">{{ batch.name }}</h3>
            <span class="batch-code">{{ batch.code }}</span>
            <span class="batch-status" :class="allSigned(batch) ? 'done' : 'ongoing'">
              {{ allSigned(batch) ? '已完成' : '进行中' }}
            </span>
          </header>
          <p class="batch-owner" :data-testid="`batch-owner-${batch.id}`">
            责任班次：<strong>{{ batch.owner.shift }}</strong> · {{ batch.owner.name }}
            <span class="muted">建批于 {{ batch.createdAt }}</span>
          </p>
          <p class="batch-progress" :data-testid="`batch-progress-${batch.id}`">
            共 {{ batch.items.length }} 项 · 已签收 {{ signedCount(batch) }} · 待办理 {{ batch.items.length - signedCount(batch) }}
          </p>
          <ul class="batch-item-preview">
            <li v-for="item in batch.items.slice(0, 6)" :key="item.key" :data-testid="`batch-preview-${encodeKey(item.key)}`">
              <span class="preview-no">{{ item.reportNo }}</span>
              <span class="tag tag-version">{{ item.versionLabel }}</span>
              <span v-if="item.isCorrection" class="tag tag-correction">更正版</span>
              <span class="preview-phase" :class="phaseClass(item, batch)">{{ phaseText(item, batch) }}</span>
            </li>
            <li v-if="batch.items.length > 6" class="preview-more">…还有 {{ batch.items.length - 6 }} 项，打开批次查看逐条可领取范围</li>
          </ul>
        </div>
        <div class="batch-card-actions">
          <RouterLink class="btn primary" :to="`/archive/batch/${batch.id}`" :data-testid="`batch-resume-${batch.id}`">
            {{ allSigned(batch) ? '查看批次' : '恢复批次' }}
          </RouterLink>
        </div>
      </article>

      <div v-if="!state.batches.length" class="batch-empty" data-testid="batch-empty">
        <p>还没有接收批次。</p>
        <p class="muted">点击「新增批量接收」，挑选 REP-1、REP-2 等已签发报告，系统会逐条标明当次可领取范围并出具每份回执。</p>
        <button class="btn primary" type="button" @click="openCreate">立即建立第一个批次</button>
      </div>
    </div>

    <BatchCreateDialog
      :open="showCreate"
      :operator="state.operator"
      @close="showCreate = false"
      @created="handleCreated"
    />
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'

import BatchCreateDialog from '@/components/archive/BatchCreateDialog.vue'
import { useArchiveReceive } from '@/composables/useArchiveReceive'
import {
  SHIFT_CHOICES,
  encodeKey,
  itemPhase,
  type ReceiveBatch,
  type ReceiveOperator,
  type BatchItem,
} from '@/domain/archive-receive'
import { createBatch, setCurrentOperator, type CreateBatchItemInput } from '@/data/archive-receive-store'
import { listEntries } from '@/api/local-service'

const router = useRouter()
const { state, refresh } = useArchiveReceive(false)
const showCreate = ref(false)
const operatorName = ref(state.value.operator.name)

function openCreate() {
  refresh()
  operatorName.value = state.value.operator.name
  showCreate.value = true
}

function chooseShift(choice: ReceiveOperator) {
  operatorName.value = choice.name
  setCurrentOperator({ ...choice })
  refresh()
}

function commitName(event: Event) {
  const name = (event.target as HTMLInputElement).value.trim()
  operatorName.value = name
  if (!name) return
  setCurrentOperator({ ...state.value.operator, name })
  refresh()
}

function handleCreated(_batchId: string, items: CreateBatchItemInput[], name: string) {
  const batch = createBatch({ name, operator: state.value.operator, items })
  showCreate.value = false
  refresh()
  void router.push(`/archive/batch/${batch.id}`)
}

function reportRows() {
  return listEntries('report').items
}
function archiveRows() {
  return listEntries('archive').items
}

function signedCount(batch: ReceiveBatch): number {
  return batch.items.filter((item) => state.value.receipts.some((r) => r.versionKey === item.key)).length
}

function allSigned(batch: ReceiveBatch): boolean {
  return batch.items.length > 0 && signedCount(batch) === batch.items.length
}

function phaseText(item: BatchItem, batch: ReceiveBatch): string {
  const phase = itemPhase(item, state.value, reportRows(), archiveRows())
  if (phase === 'signed') return '已签收'
  if (phase === 'material-missing') return '尚待办理'
  const receipt = state.value.receipts.find((r) => r.versionKey === item.key)
  if (receipt && receipt.batchId !== batch.id) return '他班已收'
  return '待办理'
}

function phaseClass(item: BatchItem, batch: ReceiveBatch): string {
  const text = phaseText(item, batch)
  if (text === '已签收') return 'phase-signed'
  if (text === '他班已收') return 'phase-other'
  if (text === '尚待办理') return 'phase-missing'
  return 'phase-pending'
}
</script>

<style scoped>
.operator-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; margin: 12px 0 16px; }
.operator-label { font-size: 13px; color: var(--muted); }
.shift-chips { display: inline-flex; border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
.shift-chip { min-height: 34px; padding: 4px 16px; border: none; background: #fff; cursor: pointer; font-size: 13px; color: #344e40; }
.shift-chip.active { background: #175849; color: #fff; font-weight: 700; }
.operator-name-input { width: 150px; padding: 7px 10px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; font-size: 13px; }
.operator-hint-line { font-size: 12px; color: var(--muted); flex-basis: 100%; }
.batch-list { display: flex; flex-direction: column; gap: 14px; }
.batch-card { display: flex; gap: 16px; justify-content: space-between; align-items: stretch; background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; box-shadow: 0 1px 2px rgb(16 24 32 / 4%); }
.batch-card-main { min-width: 0; flex: 1; }
.batch-card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.batch-card-head h3 { margin: 0; font-size: 19px; }
.batch-code { font-family: "IBM Plex Mono", monospace; font-size: 12px; color: var(--muted); }
.batch-status { font-size: 12px; padding: 2px 10px; border-radius: 999px; }
.batch-status.ongoing { background: #fdf0e2; color: #9a5b12; }
.batch-status.done { background: #e7f4ec; color: #166534; }
.batch-owner { margin: 6px 0 2px; font-size: 13px; }
.batch-progress { margin: 2px 0 8px; font-size: 13px; color: #344e40; font-weight: 600; }
.batch-item-preview { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.batch-item-preview li { display: flex; align-items: center; gap: 8px; font-size: 13px; flex-wrap: wrap; }
.preview-no { font-weight: 600; }
.preview-phase { font-size: 12px; padding: 1px 8px; border-radius: 999px; }
.phase-signed { background: #e7f4ec; color: #166534; }
.phase-other { background: #fde8e6; color: #b42318; }
.phase-missing { background: #fdf0e2; color: #9a5b12; }
.phase-pending { background: #eef2f7; color: #344e40; }
.preview-more { color: var(--muted); font-size: 12px; }
.batch-card-actions { display: flex; align-items: center; flex: none; }
.batch-empty { background: #fff; border: 1px dashed var(--border); border-radius: 12px; padding: 40px 20px; text-align: center; }
.batch-empty p { margin: 6px 0; }
.tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.7; }
.tag-version { background: #e6ede7; color: #344e40; }
.tag-correction { background: #fdf0e2; color: #9a5b12; border: 1px solid #ecc98f; }
.muted { color: var(--muted); font-weight: 400; margin-left: 6px; }
@media (max-width: 640px) {
  .batch-card { flex-direction: column; }
  .batch-card-actions .btn { width: 100%; text-align: center; }
  .operator-name-input { width: 100%; flex: 1; min-width: 120px; }
}
</style>
