/**
 * 批量接收批次 / 归档回执的本地持久化与动作层。
 *
 * 所有状态都落在独立 localStorage 键 `lab-analysis-desk:archive-receive`，
 * 每次动作都从磁盘重读 -> 裁决 -> 落盘，保证两个页面（早班/晚班）先后或
 * 近乎同时提交同一份更正件时，只有一个批次能拿到回执（先受理者负责）。
 */

import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  type ArchiveReceipt,
  type BatchItem,
  type ReceiveBatch,
  type ReceiveOperator,
  type ReceiveState,
  type SubmitVerdict,
  RECEIVE_STORAGE_KEY,
  buildBatchCode,
  buildReceiptNo,
  createEmptyState,
  dateTimeText,
  describeVersionRelation,
  encodeKey,
  findArchiveForVersion,
  parseVersion,
  resolveReportMaterial,
  versionKey,
} from '@/domain/archive-receive'

const CHANGE_EVENT = 'archive-receive-changed'

function cloneState(state: ReceiveState): ReceiveState {
  return JSON.parse(JSON.stringify(state)) as ReceiveState
}

function readState(): ReceiveState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyState()
  }
  const raw = window.localStorage.getItem(RECEIVE_STORAGE_KEY)
  if (!raw) return createEmptyState()
  try {
    const parsed = JSON.parse(raw) as Partial<ReceiveState>
    return {
      ...createEmptyState(),
      ...parsed,
      operator: parsed.operator ?? createEmptyState().operator,
      batches: Array.isArray(parsed.batches) ? parsed.batches : [],
      receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
      seq: Number(parsed.seq) || 0,
    }
  } catch {
    return createEmptyState()
  }
}

let memoryState: ReceiveState | null = null

/** 读取最新状态（始终以 localStorage 为准，保证跨页面可见） */
export function getReceiveState(): ReceiveState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return memoryState ?? createEmptyState()
  }
  return readState()
}

function persist(state: ReceiveState): ReceiveState {
  memoryState = cloneState(state)
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(RECEIVE_STORAGE_KEY, JSON.stringify(state))
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT))
  }
  return state
}

/** 订阅本页数据变化（含其它标签页的 storage 事件） */
export function subscribeReceive(listener: () => void): () => void {
  const onChange = () => listener()
  if (typeof window !== 'undefined') {
    window.addEventListener(CHANGE_EVENT, onChange)
    window.addEventListener('storage', onChange)
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onChange)
    }
  }
}

export function resetReceiveState(): ReceiveState {
  const state = createEmptyState()
  return persist(state)
}

export function setCurrentOperator(operator: ReceiveOperator): ReceiveState {
  const state = getReceiveState()
  state.operator = { ...operator }
  return persist(state)
}

export interface CreateBatchItemInput {
  /** report 模块行 id（报告来源）或 archive 模块行 id（归档簿材料来源） */
  rowId: number
  source: 'report' | 'archive'
}

export interface CreateBatchInput {
  name: string
  operator?: ReceiveOperator
  items: CreateBatchItemInput[]
}

function nextBatchId(state: ReceiveState): string {
  state.seq += 1
  return `B-${String(state.seq).padStart(4, '0')}`
}

/** 回执按回执总数独立编号（与批次单号序列互不影响） */
function nextReceiptNo(state: ReceiveState, at: Date): string {
  return buildReceiptNo(state.receipts.length + 1, at)
}

/** 把选择清单里的一行转换成批次条目（含版本关系说明） */
function buildItem(
  input: CreateBatchItemInput,
  state: ReceiveState,
  now: string,
): BatchItem | null {
  if (input.source === 'report') {
    const row = listRows('report').find((r) => Number(r.id) === Number(input.rowId))
    if (!row) return null
    const reportNo = String(row['报告编号'] ?? '').trim()
    const version = parseVersion(row['生效版本'] ?? row['版本'] ?? row['版本号'])
    const relationInfo = describeVersionRelation(reportNo, version, listRows('report'), listRows('archive'))
    const key = versionKey(reportNo, version)
    return {
      key,
      source: 'report',
      reportNo,
      version,
      versionLabel: version,
      isCorrection: relationInfo.isCorrection,
      correctionOfLabel: relationInfo.correctionOfLabel,
      relation: relationInfo.relation,
      reportRowId: Number(row.id),
      selectorLabel: `${reportNo} ${version}${relationInfo.isCorrection ? '（更正版）' : ''}`,
      selectedAt: now,
    }
  }
  const row = listRows('archive').find((r) => Number(r.id) === Number(input.rowId))
  if (!row) return null
  const reportNo = String(row['档案编号'] ?? '').trim() || String(row['登记编号'] ?? '').trim() || `归档材料#${row.id}`
  const version = parseVersion(row['生效版本'])
  const relationInfo = describeVersionRelation(reportNo, version, listRows('report'), listRows('archive'))
  return {
    key: `archive:${Number(row.id)}`,
    source: 'archive',
    reportNo,
    version,
    versionLabel: version,
    isCorrection: relationInfo.isCorrection,
    correctionOfLabel: relationInfo.correctionOfLabel,
    relation: relationInfo.relation || `归档簿在办材料 #${row.id}（${reportNo}）。`,
    archiveRowId: Number(row.id),
    selectorLabel: `归档 #${row.id} · ${reportNo} ${version}`,
    selectedAt: now,
  }
}

/** 建立接收批次（选择即登记待办；同一版本重复进入不同批次不会复制档案） */
export function createBatch(input: CreateBatchInput): ReceiveBatch {
  const state = getReceiveState()
  const now = dateTimeText()
  const operator = input.operator ?? state.operator
  const id = nextBatchId(state)
  const code = buildBatchCode(state.seq)
  const items: BatchItem[] = []
  const seenKeys = new Set<string>()
  for (const raw of input.items) {
    const item = buildItem(raw, state, now)
    if (!item || seenKeys.has(item.key)) continue
    seenKeys.add(item.key)
    items.push(item)
  }
  const batch: ReceiveBatch = {
    id,
    code,
    name: input.name.trim() || `批次${state.batches.length + 1}`,
    owner: { ...operator },
    createdAt: now,
    updatedAt: now,
    items,
  }
  state.batches.unshift(batch)
  persist(state)
  return batch
}

export function getBatch(batchId: string): ReceiveBatch | undefined {
  return getReceiveState().batches.find((batch) => batch.id === batchId)
}

export function getItem(batchId: string, key: string): { batch: ReceiveBatch; item: BatchItem } | undefined {
  const batch = getBatch(batchId)
  if (!batch) return undefined
  const item = batch.items.find((candidate) => candidate.key === key)
  if (!item) return undefined
  return { batch, item }
}

/**
 * 为报告版本确保归档簿里有且仅有一条档案行（幂等去重）。
 * 返回档案行 id。
 */
function ensureArchiveRow(item: BatchItem, batch: ReceiveBatch, receiptNo: string): number {
  const archiveRows = listRows('archive')
  const linked = item.archiveRowId !== undefined
    ? archiveRows.find((row) => Number(row.id) === Number(item.archiveRowId))
    : findArchiveForVersion(item.reportNo, item.version, archiveRows)
  if (linked) {
    // 回填关联元数据 / 回执号，但不重复建行
    const next = archiveRows.map((row) =>
      Number(row.id) === Number(linked.id)
        ? {
            ...row,
            来源报告编号: item.source === 'report' ? item.reportNo : String(row['来源报告编号'] ?? ''),
            来源版本: item.source === 'report' ? item.version : String(row['来源版本'] ?? ''),
            接收批次ID: batch.id,
            批次名称: batch.name,
            回执编号: receiptNo,
          }
        : row,
    )
    saveRows('archive', next)
    return Number(linked.id)
  }

  const id = Math.max(0, ...archiveRows.map((row) => Number(row.id) || 0)) + 1
  const safeNo = item.reportNo.replace(/[^A-Za-z0-9]+/g, '') || 'REPORT'
  const safeVer = item.version.replace(/[^0-9.]/g, '') || '1'
  const entry: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: false,
    档案编号: item.reportNo,
    归档日期: new Date().toISOString().slice(0, 10),
    保存年限: '长期',
    登记编号: `REG-${safeNo}-V${safeVer}`,
    负责人: batch.owner.name,
    生效版本: item.versionLabel,
    附注: `批量接收自已签发报告 ${item.selectorLabel}；批次 ${batch.name}（${batch.code}）。${item.relation}`,
    来源模块: 'report',
    来源报告编号: item.reportNo,
    来源版本: item.version,
    接收批次ID: batch.id,
    批次名称: batch.name,
    回执编号: receiptNo,
  }
  saveRows('archive', [...archiveRows, entry])
  return id
}

/** 把档案行推进到「提交确认 → 待确认」，与共享工作台动作语义一致 */
function markArchiveSubmitted(archiveRowId: number, receiptNo: string): void {
  const rows = listRows('archive')
  const index = rows.findIndex((row) => Number(row.id) === archiveRowId)
  if (index < 0) return
  const updated: EntryRow = {
    ...rows[index],
    status: '待确认',
    pending: true,
    abnormal: false,
    回执编号: receiptNo,
  }
  const next = [...rows]
  next[index] = updated
  saveRows('archive', next)
}

/**
 * 提交（接收）批次内一个条目。同步 CAS：
 * - 已有回执且属于本批次 → 幂等返回 already-mine；
 * - 已有回执属于其它批次 → received-by-other（责任边界，不再写任何档案）；
 * - 材料失效 → material-missing（条目保持尚待办理）；
 * - 否则先占回执，再落档案动作，返回 received。
 */
export function submitItem(batchId: string, key: string): SubmitVerdict {
  const state = getReceiveState()
  const batch = state.batches.find((candidate) => candidate.id === batchId)
  if (!batch) return { code: 'material-missing', reason: '找不到该接收批次' }
  const item = batch.items.find((candidate) => candidate.key === key)
  if (!item) return { code: 'material-missing', reason: '批次中找不到该条目' }

  // 1) 全局受理裁决（同一实际版本只认一张回执）
  const existingReceipt = state.receipts.find((receipt) => receipt.versionKey === item.key)
  if (existingReceipt) {
    if (existingReceipt.batchId === batchId) {
      return { code: 'already-mine', receipt: existingReceipt }
    }
    const ownerBatch = state.batches.find((candidate) => candidate.id === existingReceipt.batchId)
    return { code: 'received-by-other', receipt: existingReceipt, ownerBatch }
  }

  // 2) 材料有效性（切换数据后暂时缺材料时绝不受理）
  if (item.source === 'report') {
    const material = resolveReportMaterial(item.reportNo, item.version, listRows('report'))
    if (!material.valid) {
      return { code: 'material-missing', reason: material.reason }
    }
  } else if (item.archiveRowId !== undefined) {
    const archiveRow = listRows('archive').find((row) => Number(row.id) === Number(item.archiveRowId))
    if (!archiveRow) {
      return { code: 'material-missing', reason: '归档簿中找不到对应在办材料' }
    }
  }

  // 3) 占回执号并落盘（同步执行，两个页面的提交在此串行化）
  const at = new Date()
  const receiptNo = nextReceiptNo(state, at)
  const receivedAt = dateTimeText(at)

  const archiveRowId = ensureArchiveRow(item, batch, receiptNo)
  markArchiveSubmitted(archiveRowId, receiptNo)

  const receipt: ArchiveReceipt = {
    receiptNo,
    versionKey: item.key,
    source: item.source,
    reportNo: item.reportNo,
    version: item.version,
    versionLabel: item.versionLabel,
    isCorrection: item.isCorrection,
    relation: item.relation,
    reportRowId: item.reportRowId,
    archiveRowId,
    batchId: batch.id,
    batchName: batch.name,
    operator: { ...batch.owner },
    receivedAt,
    kind: 'batch',
    acceptedVersion: `${item.reportNo} ${item.versionLabel}${item.isCorrection ? '（独立更正版本）' : ''}`,
  }
  state.receipts.push(receipt)

  item.receiptNo = receiptNo
  item.signedAt = receivedAt
  item.archiveRowId = archiveRowId
  batch.updatedAt = receivedAt
  persist(state)

  const competingBatches = state.batches.filter(
    (candidate) => candidate.id !== batchId && candidate.items.some((candidateItem) => candidateItem.key === item.key),
  )
  return { code: 'received', receipt, archiveRowId, competingBatches }
}

/**
 * 对账：归档簿里「已真正归档（已确认）」但还没有回执的报告版本，补登回执。
 * - 指定 batchId 时，优先把该批次内对应的未办条目签收（REP-2 场景）；
 * - 同时为没有批次归属的历史归档补登「原归档补登」回执。
 * 幂等：同一 versionKey 不会重复补登。
 */
export function reconcile(retainBatchId?: string): ArchiveReceipt[] {
  const state = getReceiveState()
  const reportRows = listRows('report')
  const archiveRows = listRows('archive')
  const created: ArchiveReceipt[] = []

  const candidates = archiveRows.filter((row) => String(row.status) === '已确认')
  for (const row of candidates) {
    const reportNo =
      String(row['来源报告编号'] ?? '').trim() ||
      String(row['档案编号'] ?? '').trim() ||
      String(row['登记编号'] ?? '').trim()
    if (!reportNo) continue
    const version = parseVersion(row['来源版本'] ?? row['生效版本'])
    const key = versionKey(reportNo, version)
    const existingReceipt = state.receipts.find((receipt) => receipt.versionKey === key)
    if (existingReceipt) {
      // 已有「原归档补登」回执但无批次归属：打开的批次若包含该条目，就把回执对账归属到该批次
      if (retainBatchId && !existingReceipt.batchId) {
        const targetBatch = state.batches.find(
          (batch) => batch.id === retainBatchId && batch.items.some((item) => item.key === key),
        )
        if (targetBatch) {
          existingReceipt.batchId = targetBatch.id
          existingReceipt.batchName = targetBatch.name
          existingReceipt.operator = { ...targetBatch.owner }
          const targetItem = targetBatch.items.find((item) => item.key === key)
          if (targetItem && !targetItem.receiptNo) {
            targetItem.receiptNo = existingReceipt.receiptNo
            targetItem.signedAt = existingReceipt.receivedAt
            targetItem.archiveRowId = Number(row.id)
          }
          targetBatch.updatedAt = existingReceipt.receivedAt
          const stamped = archiveRows.map((candidate) =>
            Number(candidate.id) === Number(row.id) ? { ...candidate, 回执编号: existingReceipt.receiptNo } : candidate,
          )
          saveRows('archive', stamped)
          created.push(existingReceipt)
        }
      }
      continue
    }

    // 仅当该编号确实对应已签发报告（或显式来源链接）时才补登，避免给无关档案造回执
    const hasReport = reportRows.some((r) => String(r['报告编号'] ?? '').trim() === reportNo)
    const explicitLink = String(row['来源模块'] ?? '') === 'report' || String(row['来源报告编号'] ?? '') !== ''
    if (!hasReport && !explicitLink) continue

    const relationInfo = describeVersionRelation(reportNo, version, reportRows, archiveRows)
    const owningBatch = retainBatchId
      ? state.batches.find(
          (batch) =>
            batch.id === retainBatchId && batch.items.some((item) => item.key === key),
        )
      : state.batches.find((batch) => batch.items.some((item) => item.key === key))

    const at = new Date()
    const receiptNo = nextReceiptNo(state, at)
    const receipt: ArchiveReceipt = {
      receiptNo,
      versionKey: key,
      source: 'report',
      reportNo,
      version,
      versionLabel: version,
      isCorrection: relationInfo.isCorrection,
      relation: relationInfo.relation,
      reportRowId: reportRows.find((r) => String(r['报告编号'] ?? '').trim() === reportNo)?.id,
      archiveRowId: Number(row.id),
      batchId: owningBatch?.id ?? '',
      batchName: owningBatch?.name ?? '原归档补登',
      operator: owningBatch ? { ...owningBatch.owner } : { id: 'archive-reconcile', name: '归档核对员', shift: '归档' },
      receivedAt: dateTimeText(at),
      kind: 'reconciled',
      acceptedVersion: `${reportNo} ${version}${relationInfo.isCorrection ? '（独立更正版本）' : ''}（归档已确认，回执补送）`,
    }
    state.receipts.push(receipt)
    created.push(receipt)

    if (owningBatch) {
      const item = owningBatch.items.find((candidate) => candidate.key === key)
      if (item && !item.receiptNo) {
        item.receiptNo = receiptNo
        item.signedAt = receipt.receivedAt
        item.archiveRowId = Number(row.id)
      }
      owningBatch.updatedAt = receipt.receivedAt
    }

    // 档案行盖上回执号，页面任何入口都能核对
    const stamped = archiveRows.map((candidate) =>
      Number(candidate.id) === Number(row.id) ? { ...candidate, 回执编号: receiptNo } : candidate,
    )
    saveRows('archive', stamped)
  }

  if (created.length > 0) persist(state)
  return created
}

/** 供 UI / 自动化探测使用的稳定全局 API */
export interface ArchiveReceiveApi {
  getState: () => ReceiveState
  createBatch: typeof createBatch
  submitItem: typeof submitItem
  reconcile: typeof reconcile
  reset: typeof resetReceiveState
  encodeKey: typeof encodeKey
}

/**
 * 共享归档表上的「提交确认」动作联动：当档案行属于某个接收批次条目时，
 * 同步出具/补登回执并签收条目。保证「页面提交」与「批次接收」两条路径
 * 对同一更正件仍只有一个责任结论。
 */
export function syncArchiveSubmit(archiveRowId: number): ArchiveReceipt[] {
  const state = getReceiveState()
  const links = state.batches.flatMap((batch) =>
    batch.items
      .filter((item) => Number(item.archiveRowId) === Number(archiveRowId))
      .map((item) => ({ batch, item })),
  )
  const created: ArchiveReceipt[] = []
  for (const { batch, item } of links) {
    if (state.receipts.some((receipt) => receipt.versionKey === item.key)) continue
    const at = new Date()
    const receiptNo = nextReceiptNo(state, at)
    const receivedAt = dateTimeText(at)
    const receipt: ArchiveReceipt = {
      receiptNo,
      versionKey: item.key,
      source: item.source,
      reportNo: item.reportNo,
      version: item.version,
      versionLabel: item.versionLabel,
      isCorrection: item.isCorrection,
      relation: item.relation,
      reportRowId: item.reportRowId,
      archiveRowId: Number(archiveRowId),
      batchId: batch.id,
      batchName: batch.name,
      operator: { ...batch.owner },
      receivedAt,
      kind: 'batch',
      acceptedVersion: `${item.reportNo} ${item.versionLabel}${item.isCorrection ? '（独立更正版本）' : ''}`,
    }
    state.receipts.push(receipt)
    item.receiptNo = receiptNo
    item.signedAt = receivedAt
    batch.updatedAt = receivedAt
    created.push(receipt)

    const rows = listRows('archive')
    saveRows(
      'archive',
      rows.map((row) => (Number(row.id) === Number(archiveRowId) ? { ...row, 回执编号: receiptNo } : row)),
    )
  }
  if (created.length > 0) persist(state)
  return created
}

/**
 * 手工「登记归档」的重复材料守卫：同一份报告编号 + 实际版本已有档案 / 回执 /
 * 批次待办时，给出可定位责任批次的提示，而不是再建一条待确认档案。
 * 返回非空字符串表示拒绝原因。
 */
export function findDuplicateArchiveRegistration(values: Record<string, string>): string | null {
  const reportNo = (values['档案编号'] ?? '').trim() || (values['登记编号'] ?? '').trim()
  if (!reportNo) return null
  const version = parseVersion(values['生效版本'] ?? values['版本'] ?? values['版本号'])
  const key = versionKey(reportNo, version)
  const state = getReceiveState()

  const receipt = state.receipts.find((candidate) => candidate.versionKey === key)
  if (receipt) {
    return `「${reportNo} ${version}」已由${receipt.batchName || '原归档补登'}（负责班次：${receipt.operator.shift}）接收，回执 ${receipt.receiptNo}，不能重复登记`
  }
  const existing = findArchiveForVersion(reportNo, version, listRows('archive'))
  if (existing) {
    return `「${reportNo} ${version}」已有归档档案 #${Number(existing.id)}（当前状态：${String(existing.status)}），请勿重复登记；可在「批量接收」中恢复对应批次办理或查看回执`
  }
  const batch = state.batches.find((candidate) => candidate.items.some((item) => item.key === key))
  if (batch) {
    return `「${reportNo} ${version}」已在接收批次「${batch.name}」（负责班次：${batch.owner.shift} · ${batch.owner.name}）登记待办，请从该批次恢复办理，不要重复登记档案`
  }
  return null
}

export function installArchiveReceiveApi(): void {
  if (typeof window === 'undefined') return
  const api: ArchiveReceiveApi = {
    getState: getReceiveState,
    createBatch,
    submitItem,
    reconcile,
    reset: resetReceiveState,
    encodeKey,
  }
  ;(window as unknown as { __ARCHIVE_RECEIVE__?: ArchiveReceiveApi }).__ARCHIVE_RECEIVE__ = api
}
