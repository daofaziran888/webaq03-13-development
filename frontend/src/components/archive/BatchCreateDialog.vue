<template>
  <div v-if="open" class="modal-backdrop" data-testid="batch-create-modal" @click.self="emit('close')">
    <form class="modal batch-create-modal" @submit.prevent="submit">
      <header class="dialog-head">
        <h3>新增批量接收</h3>
        <button class="icon-close" type="button" aria-label="关闭" data-testid="batch-create-close" @click="emit('close')">×</button>
      </header>

      <label class="create-field">
        <span>批次名称（便于按批次/班次交接）</span>
        <input v-model="name" data-testid="batch-name-input" placeholder="如：批次甲" maxlength="20" />
      </label>
      <p class="operator-hint" data-testid="batch-operator-hint">
        本批次责任班次：<strong>{{ operator.shift }}</strong> · {{ operator.name }}
        <span class="muted">（可在批量接收首页切换当班班次）</span>
      </p>

      <div class="source-tabs" role="tablist">
        <button
          type="button"
          class="source-tab"
          :class="{ active: source === 'report' }"
          data-testid="pick-source-report"
          @click="switchSource('report')"
        >
          已签发报告
        </button>
        <button
          type="button"
          class="source-tab"
          :class="{ active: source === 'archive' }"
          data-testid="pick-source-archive"
          @click="switchSource('archive')"
        >
          归档簿在办材料
        </button>
      </div>

      <div class="picker-toolbar">
        <input
          v-model="keyword"
          class="picker-search"
          data-testid="batch-picker-search"
          :placeholder="source === 'report' ? '按报告编号 / 版本 / 委托单位检索' : '按档案编号 / 登记编号检索'"
        />
        <label class="select-all">
          <input type="checkbox" data-testid="pick-select-all" :checked="allVisibleSelected" @change="toggleAll" />
          全选本屏
        </label>
      </div>

      <div class="picker-list" data-testid="picker-list">
        <label
          v-for="option in visibleOptions"
          :key="option.selectionKey"
          class="picker-row"
          :class="{ 'is-disabled': !option.selectable }"
          :data-testid="`pick-row-${option.testKey}`"
        >
          <input
            type="checkbox"
            class="picker-check"
            :data-testid="`pick-${option.testKey}`"
            :checked="selected.has(option.selectionKey)"
            :disabled="!option.selectable"
            @change="toggleOption(option)"
          />
          <span class="picker-main">
            <span class="picker-title-line">
              <strong>{{ option.title }}</strong>
              <span v-if="option.correction" class="tag tag-correction">更正版</span>
              <span class="tag tag-version">{{ option.versionLabel }}</span>
              <span v-if="option.extra" class="picker-extra">{{ option.extra }}</span>
            </span>
            <span class="picker-scope" :class="`scope-${option.scope.status}`" :data-testid="`pick-scope-${option.testKey}`">
              当次可领取范围：{{ option.scope.detail }}
            </span>
          </span>
        </label>
        <p v-if="!visibleOptions.length" class="empty-state picker-empty">没有符合条件的{{ source === 'report' ? '已签发报告' : '在办材料' }}</p>
      </div>

      <footer class="dialog-foot">
        <span class="selected-count" data-testid="pick-selected-count">已选 {{ selected.size }} 份</span>
        <span class="dialog-actions">
          <button class="btn" type="button" data-testid="batch-create-cancel" @click="emit('close')">取消</button>
          <button class="btn primary" type="submit" data-testid="batch-create-submit" :disabled="selected.size === 0 || submitting">
            {{ submitting ? '建立中…' : '建立接收批次' }}
          </button>
        </span>
      </footer>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { listEntries } from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import { getReceiveState, type CreateBatchItemInput } from '@/data/archive-receive-store'
import {
  type ReceiveOperator,
  type ScopeInfo,
  defaultBatchName,
  describeVersionRelation,
  parseVersion,
  resolveReportMaterial,
  scopeForVersion,
  versionKey,
} from '@/domain/archive-receive'

interface PickerOption {
  selectionKey: string
  testKey: string
  source: 'report' | 'archive'
  rowId: number
  title: string
  versionLabel: string
  correction: boolean
  extra: string
  selectable: boolean
  scope: ScopeInfo
}

const props = defineProps<{ open: boolean; operator: ReceiveOperator }>()
const emit = defineEmits<{
  (event: 'close'): void
  (event: 'created', batchId: string, items: CreateBatchItemInput[], name: string): void
}>()

const source = ref<'report' | 'archive'>('report')
const keyword = ref('')
const name = ref(defaultBatchName(getReceiveState().batches.length))
const selected = ref<Set<string>>(new Set())
const submitting = ref(false)

function reportRows(): EntryRow[] {
  return listEntries('report').items
}
function archiveRows(): EntryRow[] {
  return listEntries('archive').items
}

/** 报告按 编号+版本 去重：同一版本多行只保留最新一条；v1/v2 各自成为独立选项 */
const reportOptions = computed<PickerOption[]>(() => {
  const state = getReceiveState()
  const rows = reportRows().filter((row) => String(row.status) === '已确认' && String(row['报告编号'] ?? '').trim() !== '')
  const byKey = new Map<string, EntryRow>()
  for (const row of rows) {
    const no = String(row['报告编号'] ?? '').trim()
    const version = parseVersion(row['生效版本'] ?? row['版本'] ?? row['版本号'])
    const key = versionKey(no, version)
    const existing = byKey.get(key)
    if (!existing || Number(row.id) > Number(existing.id)) byKey.set(key, row)
  }
  return [...byKey.values()]
    .sort((a, b) => String(a['报告编号']).localeCompare(String(b['报告编号']), 'zh') || Number(a.id) - Number(b.id))
    .map((row) => {
      const no = String(row['报告编号'] ?? '').trim()
      const version = parseVersion(row['生效版本'] ?? row['版本'] ?? row['版本号'])
      const key = versionKey(no, version)
      const relation = describeVersionRelation(no, version, reportRows(), archiveRows())
      const material = resolveReportMaterial(no, version, reportRows())
      const scope = scopeForVersion(key, state, material, '')
      const issuedDate = String(row['签发日期'] ?? '').trim()
      const client = String(row['委托单位'] ?? '').trim()
      return {
        selectionKey: `report:${Number(row.id)}`,
        testKey: `report-${Number(row.id)}`,
        source: 'report' as const,
        rowId: Number(row.id),
        title: no,
        versionLabel: version,
        correction: relation.isCorrection,
        extra: [issuedDate && `签发 ${issuedDate}`, client].filter(Boolean).join(' · '),
        selectable: scope.status !== 'signed-other' && scope.status !== 'missing',
        scope,
      }
    })
})

const archiveOptions = computed<PickerOption[]>(() => {
  const state = getReceiveState()
  return archiveRows()
    .slice()
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map((row) => {
      const archNo = String(row['档案编号'] ?? '').trim() || String(row['登记编号'] ?? '').trim() || `归档材料#${row.id}`
      const version = parseVersion(row['生效版本'])
      const key = `archive:${Number(row.id)}`
      const scope = scopeForVersion(key, state, { valid: true, reason: '' }, '')
      return {
        selectionKey: `archive:${Number(row.id)}`,
        testKey: `archive-${Number(row.id)}`,
        source: 'archive' as const,
        rowId: Number(row.id),
        title: archNo,
        versionLabel: version,
        correction: false,
        extra: [`状态 ${String(row.status)}`, String(row['归档日期'] ?? '')].filter((text) => text && !text.includes('状态 undefined')).join(' · '),
        selectable: scope.status !== 'signed-other',
        scope,
      }
    })
})

const allOptions = computed<PickerOption[]>(() => (source.value === 'report' ? reportOptions.value : archiveOptions.value))

const visibleOptions = computed<PickerOption[]>(() => {
  const word = keyword.value.trim().toLowerCase()
  if (!word) return allOptions.value
  return allOptions.value.filter((option) =>
    `${option.title} ${option.versionLabel} ${option.extra} ${option.scope.detail}`.toLowerCase().includes(word),
  )
})

const allVisibleSelected = computed(
  () => visibleOptions.value.length > 0 && visibleOptions.value.every((option) => selected.value.has(option.selectionKey)),
)

function switchSource(next: 'report' | 'archive') {
  source.value = next
  keyword.value = ''
}

function toggleOption(option: PickerOption) {
  if (!option.selectable) return
  const next = new Set(selected.value)
  if (next.has(option.selectionKey)) next.delete(option.selectionKey)
  else next.add(option.selectionKey)
  selected.value = next
}

function toggleAll(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  const next = new Set(selected.value)
  for (const option of visibleOptions.value) {
    if (!option.selectable) continue
    if (checked) next.add(option.selectionKey)
    else next.delete(option.selectionKey)
  }
  selected.value = next
}

function submit() {
  const chosen = allOptions.value.filter((option) => selected.value.has(option.selectionKey))
  const items: CreateBatchItemInput[] = chosen.map((option) => ({ rowId: option.rowId, source: option.source }))
  if (items.length === 0) return
  submitting.value = true
  // 让按钮态渲染一帧，动作本身是同步落盘
  setTimeout(() => {
    emit('created', '', items, name.value)
    submitting.value = false
  }, 0)
}

// 每次打开时重置表单
watch(
  () => props.open,
  (open) => {
    if (open) {
      name.value = defaultBatchName(getReceiveState().batches.length)
      keyword.value = ''
      source.value = 'report'
      selected.value = new Set()
      submitting.value = false
    }
  },
)
</script>

<style scoped>
.batch-create-modal {
  width: min(640px, 100%);
  max-height: 92dvh;
  display: flex;
  flex-direction: column;
  padding: 18px 20px;
}
.dialog-head { display: flex; align-items: center; justify-content: space-between; }
.dialog-head h3 { margin: 0; font-size: 18px; }
.icon-close { border: none; background: none; font-size: 24px; line-height: 1; cursor: pointer; color: var(--muted); min-height: auto; padding: 4px 8px; }
.operator-hint { margin: 4px 0 10px; font-size: 12.5px; color: var(--muted); }
.operator-hint strong { color: #173c32; }
.muted { color: var(--muted); }
.source-tabs { display: flex; gap: 8px; margin-bottom: 10px; }
.source-tab { flex: 1; min-height: 40px; border: 1px solid var(--border); background: #fff; border-radius: 8px; cursor: pointer; font-size: 14px; }
.source-tab.active { background: #175849; border-color: #175849; color: #fff; font-weight: 700; }
.picker-toolbar { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; flex-wrap: wrap; }
.picker-search { flex: 1; min-width: 180px; padding: 8px 10px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; }
.select-all { display: flex; align-items: center; gap: 6px; font-size: 13px; white-space: nowrap; }
.picker-list { border: 1px solid var(--border); border-radius: 10px; overflow-y: auto; max-height: 42dvh; background: #fff; }
.picker-row { display: flex; gap: 10px; padding: 10px 12px; border-bottom: 1px solid #eef2f0; cursor: pointer; align-items: flex-start; }
.picker-row:last-child { border-bottom: none; }
.picker-row.is-disabled { background: #f7f8f7; cursor: not-allowed; opacity: 0.72; }
.picker-check { margin-top: 3px; width: 18px; height: 18px; flex: none; }
.picker-main { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.picker-title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 14px; }
.picker-extra { color: var(--muted); font-size: 12px; }
.tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.7; }
.tag-version { background: #e6ede7; color: #344e40; }
.tag-correction { background: #fdf0e2; color: #9a5b12; border: 1px solid #ecc98f; }
.picker-scope { font-size: 12.5px; line-height: 1.55; color: #50665e; }
.scope-claimable { color: #166534; }
.scope-pending-other { color: #92400e; }
.scope-signed-mine { color: #1d4ed8; }
.scope-signed-other { color: #b42318; font-weight: 600; }
.scope-missing { color: #b42318; }
.picker-empty { padding: 24px; }
.dialog-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; flex-wrap: wrap; }
.selected-count { font-size: 13px; color: #344e40; font-weight: 600; }
.dialog-actions { display: flex; gap: 8px; }
@media (max-width: 480px) {
  .batch-create-modal { padding: 14px; }
  .picker-list { max-height: 38dvh; }
  .dialog-actions { width: 100%; justify-content: flex-end; }
}
</style>
