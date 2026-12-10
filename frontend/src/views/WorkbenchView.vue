<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <RouterLink
          v-if="meta.key === 'archive'"
          class="btn batch-entry-btn"
          to="/archive/batches"
          data-testid="batch-receive-entry"
        >
          批量接收
        </RouterLink>
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="String(row.id)"
          :data-testid="`row-${row.id}`"
          :data-status="String(row.status)"
          :class="{ 'row-focus': focusedRowId === Number(row.id) }"
        >
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <!-- 记录归档：接收批次速览（位于长表之后，不改变簿册坐标） -->
    <ArchiveBatchStrip v-if="meta.key === 'archive'" />

    <!-- 检测报告签发页：核对每个版本真正到达归档侧的回执 -->
    <ReportReceiptsPanel v-if="meta.key === 'report'" />

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>

    <!-- 跨模块数据流面板 -->
    <section class="cross-panel" data-testid="cross-panel">
      <header class="cross-panel-head">
        <h3>跨模块数据流分析</h3>
        <div class="cross-actions">
          <button class="btn primary" data-testid="cross-run-all" @click="runAllCrossChecks">
            执行全部检查
          </button>
          <button
            class="btn"
            data-testid="cross-apply-mark"
            :disabled="!crossResult || !crossResult.hasFailed"
            @click="applyCrossMark"
          >
            标记受影响记录
          </button>
          <button class="btn ghost" data-testid="cross-clear" @click="clearCrossResult">
            清除结果
          </button>
        </div>
      </header>

      <div class="cross-check-list">
        <button
          v-for="action in crossActions"
          :key="action.label"
          class="link cross-check-btn"
          data-testid="cross-action-btn"
          @click="runSingleCrossCheck(action)"
        >
          {{ action.label }}
        </button>
      </div>

      <div v-if="crossResult" class="cross-result-area">
        <div class="cross-result-head">
          <span v-if="crossResult.hasFailed" class="cross-status-badge failed">
            异常：{{ crossResult.checks.filter(c => !c.ok).length }} 项
          </span>
          <span v-else class="cross-status-badge ok">全部通过</span>
          <span class="cross-mark-summary" v-if="crossMarkResult.marked > 0">
            已标记 {{ crossMarkResult.marked }} 条受影响的记录
          </span>
        </div>

        <div class="cross-module-grid">
          <article
            v-for="(info, modKey) in crossResult.moduleSummary"
            :key="modKey"
            class="cross-module-card"
            :class="{ 'has-fail': info.failed > 0 }"
          >
            <span class="cross-module-key">{{ modKey }}</span>
            <span class="cross-module-stat">{{ info.failed }}/{{ info.total }} 项异常</span>
          </article>
        </div>

        <div v-if="crossResult.checks.length" class="cross-check-detail-list">
          <article
            v-for="check in crossResult.checks"
            :key="check.id"
            class="cross-check-item"
            :class="{ 'check-fail': !check.ok, 'check-pass': check.ok }"
          >
            <header class="check-item-head">
              <span class="check-type-badge" :class="check.type">{{ check.type }}</span>
              <span class="check-trigger">{{ check.triggerModule }} → {{ check.targetModule }}</span>
              <span class="check-status">{{ check.ok ? '通过' : '异常' }}</span>
            </header>
            <p class="check-summary">{{ check.summary }}</p>
            <p class="check-detail" v-if="!check.ok">{{ check.detail }}</p>
            <p class="check-meta" v-if="check.affectedRowIds.length">
              影响 {{ check.affectedRowIds.length }} 条 {{ check.targetModule }} 记录
            </p>
          </article>
        </div>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import {
  type CrossFlowAction,
  type CrossFlowResult,
  applyCrossModuleMark,
  getCrossFlowActions,
  runAllChecks,
} from '@/domain/cross-module'
import ReportReceiptsPanel from '@/components/archive/ReportReceiptsPanel.vue'
import ArchiveBatchStrip from '@/components/archive/ArchiveBatchStrip.vue'

const props = defineProps<{ moduleKey: string }>()
const route = useRoute()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
/** 从接收批次「凭实际版本查档」跳入时，需要锚定并高亮的档案行 */
const focusedRowId = ref<number | null>(null)
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

// 跨模块数据流
const crossActions = ref<CrossFlowAction[]>(getCrossFlowActions())
const crossResult = ref<CrossFlowResult | null>(null)
const crossMarkResult = ref<{ marked: number; byModule: Record<string, number> }>({ marked: 0, byModule: {} })

function runAllCrossChecks() {
  crossMarkResult.value = { marked: 0, byModule: {} }
  crossResult.value = runAllChecks()
}

function runSingleCrossCheck(action: CrossFlowAction) {
  crossMarkResult.value = { marked: 0, byModule: {} }
  crossResult.value = action.execute()
}

function clearCrossResult() {
  crossResult.value = null
  crossMarkResult.value = { marked: 0, byModule: {} }
}

function applyCrossMark() {
  if (!crossResult.value) return
  crossMarkResult.value = applyCrossModuleMark(crossResult.value)
  void reload()
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    await applyFocus()
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

/** 从接收批次「重新进入 / 凭版本查档」跳入：把深藏在长簿里的末笔提交确认锚到页首附近 */
async function applyFocus() {
  if (meta.key !== 'archive') return
  const raw = route.query.focus
  const focusValue = Array.isArray(raw) ? raw[0] : raw
  const id = Number(focusValue)
  if (!Number.isFinite(id) || id <= 0) {
    focusedRowId.value = null
    return
  }
  focusedRowId.value = id
  await nextTick()
  const button = document.querySelector<HTMLElement>(`[data-testid="action-${id}-提交确认"]`)
  if (!button) return
  button.scrollIntoView({ block: 'start', inline: 'nearest' })
  // 预留页首留白：控件顶边约在视口顶下方 120px，满足「离页首不超过 1080px」
  window.scrollBy(0, -120)
  button.focus({ preventScroll: true })
}

watch(
  () => route.query.focus,
  () => {
    void applyFocus()
  },
)

onMounted(reload)
</script>
