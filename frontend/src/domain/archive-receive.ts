/**
 * 记录归档 · 批量接收领域模型与规则
 *
 * 业务主线（对应验收场景）：
 * 1. 档案员在「批量接收」中一次挑选若干份【已签发报告】，按报告编号 + 版本
 *    （如 REP-1 v1 / REP-1 v2）逐份建立接收批次条目；
 * 2. 同一报告编号的更正件若确实重新签发，视为独立版本，单独受理、单独出回执，
 *    并保留它与原归档（旧版本档案）的关系说明；
 * 3. 接收以「归档回执」为唯一受理凭据：同一实际版本在全局只能被一个批次签收
 *    （先提交者负责），其他批次重开时只能看到清楚的责任边界；
 * 4. 批次可中断、可恢复：重开原批次时已签收条目凭回执/实际版本查档，
 *    未办条目继续办理；材料暂时不齐的条目始终保留为「尚待办理」，绝不虚构成已接收；
 * 5. 已真正归档但回执未送到页面的档案，通过对账补登回执，报告签发页可核对。
 */

import type { EntryRow } from '@/data/types'

export const RECEIVE_STORAGE_KEY = 'lab-analysis-desk:archive-receive'

/** 班次 / 经办人身份 */
export interface ReceiveOperator {
  id: string
  /** 经办人姓名，如「早班档案员」 */
  name: string
  /** 班次，如「早班」「晚班」 */
  shift: string
}

export type BatchItemSource = 'report' | 'archive'

/**
 * 条目运行期展示状态（持久化只存条目与回执，状态由回执 + 材料实时派生，
 * 这样切换数据 / 跨页恢复时不会把「材料不齐」误显示成「已接收」）。
 */
export type ItemPhase = 'pending' | 'material-missing' | 'signed'

export interface BatchItem {
  /** 版本唯一键：报告类为 `报告编号@版本`，归档簿材料类为 `archive:<rowId>` */
  key: string
  source: BatchItemSource
  /** 报告编号（归档簿材料取其档案编号/登记编号），如 REP-1 */
  reportNo: string
  /** 规范化版本，如 v2；无法解析时为原始版本串 */
  version: string
  /** 展示版本，如 v2 */
  versionLabel: string
  /** 是否为同编号重新签发的更正版本 */
  isCorrection: boolean
  /** 被更正的旧版本标签（如有） */
  correctionOfLabel?: string
  /** 与原归档关系的完整说明 */
  relation: string
  /** 来源报告行 id（report 模块） */
  reportRowId?: number
  /** 对应的归档簿档案行 id（archive 模块） */
  archiveRowId?: number
  /** 选择清单上的一行摘要 */
  selectorLabel: string
  selectedAt: string
  /** 签收后回填 */
  receiptNo?: string
  signedAt?: string
}

export interface ReceiveBatch {
  id: string
  /** 批次单号，如 PC-20261210-0001 */
  code: string
  /** 批次名称，如 批次甲 */
  name: string
  /** 建批时的责任班次 / 经办人（原件交接据此定责） */
  owner: ReceiveOperator
  createdAt: string
  updatedAt: string
  items: BatchItem[]
}

export type ReceiptKind = 'batch' | 'reconciled'

export interface ArchiveReceipt {
  /** 归档回执编号，如 HZ-20261210-0001 */
  receiptNo: string
  /** 对应 BatchItem.key */
  versionKey: string
  source: BatchItemSource
  reportNo: string
  version: string
  versionLabel: string
  isCorrection: boolean
  relation: string
  reportRowId?: number
  archiveRowId: number
  /** 受理批次 id；历史归档补登为空串 */
  batchId: string
  /** 受理批次名称，如 批次乙；历史补登为「原归档补登」 */
  batchName: string
  /** 负责班次 / 经办人 */
  operator: ReceiveOperator
  receivedAt: string
  /** batch=本次批量接收出具；reconciled=已有归档、回执补送/对账补登 */
  kind: ReceiptKind
  /** 实际受理版本的 human-readable 描述 */
  acceptedVersion: string
}

export interface ReceiveState {
  operator: ReceiveOperator
  batches: ReceiveBatch[]
  receipts: ArchiveReceipt[]
  /** 回执 / 批次单号自增序列 */
  seq: number
}

export const MORNING_OPERATOR: ReceiveOperator = {
  id: 'shift-morning',
  name: '早班档案员',
  shift: '早班',
}

export const EVENING_OPERATOR: ReceiveOperator = {
  id: 'shift-evening',
  name: '晚班档案员',
  shift: '晚班',
}

export const SHIFT_CHOICES: ReceiveOperator[] = [MORNING_OPERATOR, EVENING_OPERATOR]

/** 天干序，用于默认批次名 批次甲 / 批次乙 … */
const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']

export function defaultBatchName(existingCount: number): string {
  return `批次${HEAVENLY_STEMS[existingCount % HEAVENLY_STEMS.length]}`
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** 本地日期 YYYY-MM-DD */
export function dateText(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** 本地日期时间 YYYY-MM-DD HH:mm:ss */
export function dateTimeText(d: Date = new Date()): string {
  return `${dateText(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/** 从任意版本字段值里解析规范版本号：`v2` / `V2.1` / `2` / `版本 3` → `v2` / `v2.1` / `v3` */
export function parseVersion(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return 'v1'
  const match = s.match(/v?\s*(\d+(?:\.\d+)?)/i)
  if (!match) return s
  return `v${match[1]}`
}

/** 版本号里的数字序（用于判断新旧 / 更正关系） */
export function versionOrder(version: string): number[] {
  const nums = String(version).match(/\d+/g) ?? []
  return nums.map((n) => Number(n))
}

export function compareVersion(a: string, b: string): number {
  const pa = versionOrder(a)
  const pb = versionOrder(b)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0
    const db = pb[i] ?? 0
    if (da !== db) return da - db
  }
  return 0
}

/** 报告行上的版本字段优先级（兼容既有「生效版本」列与新增版本列） */
const VERSION_FIELDS = ['版本号', '报告版本', '版本', '更正版本', '生效版本']

export function reportVersionOf(row: EntryRow): string {
  for (const field of VERSION_FIELDS) {
    const value = row[field]
    if (value !== undefined && String(value).trim() !== '') {
      return parseVersion(value)
    }
  }
  return 'v1'
}

export function reportNoOf(row: EntryRow): string {
  return String(row['报告编号'] ?? '').trim()
}

/** 版本唯一键 */
export function versionKey(reportNo: string, version: string): string {
  return `${reportNo.trim()}｜${parseVersion(version)}`
}

/** testid / URL 片段用的安全编码 */
export function encodeKey(key: string): string {
  return encodeURIComponent(key)
}

export function decodeKey(encoded: string): string {
  try {
    return decodeURIComponent(encoded)
  } catch {
    return encoded
  }
}

export function isIssuedReport(row: EntryRow): boolean {
  return String(row.status) === '已确认' && reportNoOf(row) !== ''
}

/** 材料有效性：已签发（状态「已确认」）且编号齐全才算有效材料 */
export function resolveReportMaterial(
  reportNo: string,
  version: string,
  reportRows: EntryRow[],
): { row?: EntryRow; valid: boolean; reason: string } {
  const key = versionKey(reportNo, version)
  const matches = reportRows.filter(
    (row) => reportNoOf(row) === reportNo && versionKey(reportNo, reportVersionOf(row)) === key,
  )
  if (matches.length === 0) {
    return { valid: false, reason: '签发页面已查不到该版本报告（可能已切换或撤回）' }
  }
  const issued = matches.find((row) => String(row.status) === '已确认') ?? matches[0]
  if (String(issued.status) !== '已确认') {
    return { row: issued, valid: false, reason: `该版本当前状态为「${String(issued.status)}」，尚不是有效签发件` }
  }
  return { row: issued, valid: true, reason: '' }
}

/** 找归档簿里与某报告版本对应的档案行（先认显式关联字段，再认编号+版本） */
export function findArchiveForVersion(
  reportNo: string,
  version: string,
  archiveRows: EntryRow[],
): EntryRow | undefined {
  const key = versionKey(reportNo, version)
  const explicit = archiveRows.find((row) => {
    const linkedNo = String(row['来源报告编号'] ?? '').trim()
    const linkedVersion = row['来源版本'] !== undefined ? parseVersion(row['来源版本']) : undefined
    return linkedNo === reportNo && linkedVersion === parseVersion(version)
  })
  if (explicit) return explicit
  return archiveRows.find((row) => {
    const archNo = String(row['档案编号'] ?? '').trim() || String(row['登记编号'] ?? '').trim()
    if (archNo !== reportNo) return false
    return versionKey(reportNo, reportVersionOf(row)) === key
  })
}

export interface VersionRelation {
  isCorrection: boolean
  correctionOfLabel?: string
  relation: string
  originalArchiveIds: number[]
}

/** 说明同编号更正版本的独立身份，以及它与原归档的关系 */
export function describeVersionRelation(
  reportNo: string,
  version: string,
  reportRows: EntryRow[],
  archiveRows: EntryRow[],
): VersionRelation {
  const current = parseVersion(version)
  const siblings = reportRows.filter(
    (row) => reportNoOf(row) === reportNo && versionKey(reportNo, reportVersionOf(row)) !== versionKey(reportNo, current),
  )
  const explicitCorrection = /更正|修正|修订|补正|替换|替代/.test(String(version))
  const older = siblings
    .map((row) => reportVersionOf(row))
    .filter((v) => compareVersion(v, current) < 0)
    .sort(compareVersion)
  const correctionOf = older.length > 0 ? older[older.length - 1] : undefined
  const isCorrection = explicitCorrection || Boolean(correctionOf)

  const linkedArchives = archiveRows.filter((row) => {
    const linkedNo = String(row['来源报告编号'] ?? '').trim()
    const archNo = String(row['档案编号'] ?? '').trim() || String(row['登记编号'] ?? '').trim()
    return linkedNo === reportNo || archNo === reportNo
  })
  const originalArchiveIds = linkedArchives
    .filter((row) => versionKey(reportNo, reportVersionOf(row)) !== versionKey(reportNo, current))
    .map((row) => Number(row.id))

  if (isCorrection) {
    const target = correctionOf ? `${reportNo} ${correctionOf}` : `${reportNo} 较早版本`
    const archiveText = originalArchiveIds.length
      ? `原归档档案行 #${originalArchiveIds.join('、#')}（${target}）继续保留可查`
      : `原 ${target} 的归档仍在归档簿中保留可查`
    return {
      isCorrection: true,
      correctionOfLabel: correctionOf,
      originalArchiveIds,
      relation:
        `${reportNo} ${current} 是同一报告编号下确已重新签发的【独立更正版本】，` +
        `按独立版本受理并单独出具归档回执；它更正并替代 ${target}，${archiveText}，` +
        `二者构成「原归档 — 更正件」的可追溯关系，不得合并为同一份档案。`,
    }
  }
  const ownArchive = findArchiveForVersion(reportNo, current, archiveRows)
  return {
    isCorrection: false,
    relation: ownArchive
      ? `${reportNo} ${current} 与归档簿档案行 #${Number(ownArchive.id)} 对应，按该实际版本受理。`
      : `${reportNo} ${current} 为首次归档版本，受理后在归档簿建立对应档案。`,
    originalArchiveIds: [],
  }
}

export type ScopeStatus =
  | 'claimable' // 自己（本批次/本次）可领取
  | 'pending-other' // 同版本仍在其他批次待收
  | 'signed-mine' // 本批次已签收
  | 'signed-other' // 已由其他班次/批次接收
  | 'missing' // 暂时没有有效材料

export interface ScopeInfo {
  status: ScopeStatus
  /** 清单上逐条呈现的「当次可领取范围」说明 */
  detail: string
  /** 责任批次（如有） */
  ownerBatch?: ReceiveBatch
  ownerReceipt?: ArchiveReceipt
  competingBatches: ReceiveBatch[]
}

/**
 * 计算某个版本在「当前批次 / 本次选择」视角下的可领取范围。
 * currentBatchId 为空表示正在新建批次的选择清单。
 */
export function scopeForVersion(
  key: string,
  state: ReceiveState,
  material: { valid: boolean; reason: string },
  currentBatchId = '',
): ScopeInfo {
  const receipt = state.receipts.find((item) => item.versionKey === key)
  if (receipt) {
    if (receipt.batchId && receipt.batchId === currentBatchId) {
      return {
        status: 'signed-mine',
        detail: `本批次已凭回执 ${receipt.receiptNo} 签收实际版本 ${receipt.versionLabel}`,
        ownerReceipt: receipt,
        competingBatches: [],
      }
    }
    if (!receipt.batchId) {
      // 历史归档对账补登回执、尚无批次归属：新批次仍可纳入，打开批次时对账归属
      return {
        status: 'claimable',
        detail: `该版本已有历史归档回执 ${receipt.receiptNo}（${receipt.batchName}）；纳入本批次后将与实际归档对账确认`,
        ownerReceipt: receipt,
        competingBatches: [],
      }
    }
    const ownerBatch = state.batches.find((batch) => batch.id === receipt.batchId)
    return {
      status: 'signed-other',
      detail:
        `该实际版本已由「${receipt.batchName}」（负责班次：${receipt.operator.shift} · ${receipt.operator.name}）` +
        `接收，回执 ${receipt.receiptNo}；本批次不能重复接收`,
      ownerBatch,
      ownerReceipt: receipt,
      competingBatches: [],
    }
  }
  if (!material.valid) {
    return {
      status: 'missing',
      detail: `暂时没有有效材料（${material.reason}）；该件在原批次保留为「尚待办理」，不得记为已接收`,
      competingBatches: [],
    }
  }
  const competingBatches = state.batches.filter(
    (batch) => batch.id !== currentBatchId && batch.items.some((item) => item.key === key),
  )
  if (competingBatches.length > 0) {
    const who = competingBatches
      .map((batch) => `「${batch.name}」（${batch.owner.shift} · ${batch.owner.name}）`)
      .join('、')
    return {
      status: 'pending-other',
      detail: `当次可领取：该版本材料有效；同一版本也在 ${who} 待收，提交时以先完成受理的批次为准并承担责任`,
      competingBatches,
    }
  }
  return {
    status: 'claimable',
    detail: '当次可领取：实际到档版本材料有效，可由本批次受理并出具回执',
    competingBatches: [],
  }
}

/** 提交瞬间的责任裁决（CAS 之后的结果分类） */
export type SubmitVerdict =
  | { code: 'received'; receipt: ArchiveReceipt; archiveRowId: number; competingBatches: ReceiveBatch[] }
  | { code: 'already-mine'; receipt: ArchiveReceipt }
  | { code: 'received-by-other'; receipt: ArchiveReceipt; ownerBatch?: ReceiveBatch }
  | { code: 'material-missing'; reason: string }

/** 派生条目当前阶段（用于批次清单渲染） */
export function itemPhase(
  item: BatchItem,
  state: ReceiveState,
  reportRows: EntryRow[],
  archiveRows: EntryRow[],
): ItemPhase {
  const receipt = state.receipts.find((r) => r.versionKey === item.key)
  if (receipt) return 'signed'
  if (item.source === 'report') {
    const material = resolveReportMaterial(item.reportNo, item.version, reportRows)
    if (!material.valid) return 'material-missing'
  } else if (item.archiveRowId !== undefined) {
    const row = archiveRows.find((r) => Number(r.id) === Number(item.archiveRowId))
    if (!row) return 'material-missing'
  }
  return 'pending'
}

/** 清单状态徽章文案 */
export function phaseLabel(phase: ItemPhase, scope?: ScopeInfo): string {
  if (phase === 'signed') return '已签收'
  if (phase === 'material-missing') return '尚待办理（材料不齐）'
  if (scope?.status === 'signed-other') return '他班已收'
  if (scope?.status === 'pending-other') return '待办理·他批同件'
  return '待办理'
}

/** 构造回执编号 */
export function buildReceiptNo(seq: number, at: Date = new Date()): string {
  return `HZ-${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}-${String(seq).padStart(4, '0')}`
}

/** 构造批次单号 */
export function buildBatchCode(seq: number, at: Date = new Date()): string {
  return `PC-${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}-${String(seq).padStart(4, '0')}`
}

export function createEmptyState(): ReceiveState {
  return {
    operator: { ...MORNING_OPERATOR },
    batches: [],
    receipts: [],
    seq: 0,
  }
}
