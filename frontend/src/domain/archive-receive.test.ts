// @ts-nocheck
/**
 * 批量接收 / 批次恢复 / 班次责任边界 领域规则测试
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { saveRows, listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  parseVersion,
  compareVersion,
  versionKey,
  describeVersionRelation,
  scopeForVersion,
  createEmptyState,
  MORNING_OPERATOR,
  EVENING_OPERATOR,
} from './archive-receive'
import {
  createBatch,
  submitItem,
  reconcile,
  resetReceiveState,
  getReceiveState,
  findDuplicateArchiveRegistration,
  syncArchiveSubmit,
} from '@/data/archive-receive-store'

function row(overrides: Record<string, unknown> & { id: number }): EntryRow {
  return {
    status: '已确认',
    pending: false,
    abnormal: false,
    ...overrides,
  } as EntryRow
}

function seedScenario() {
  saveRows('report', [
    row({ id: 101, 报告编号: 'REP-1', 委托单位: '甲单位', 签发日期: '2026-11-01', 生效版本: 'v1', status: '已确认' }),
    row({ id: 102, 报告编号: 'REP-1', 委托单位: '甲单位', 签发日期: '2026-12-08', 生效版本: 'v2', status: '已确认' }),
    row({ id: 103, 报告编号: 'REP-2', 委托单位: '乙单位', 签发日期: '2026-12-01', 生效版本: 'v1', status: '已确认' }),
  ])
  saveRows('archive', [
    row({ id: 201, 档案编号: 'REP-1', 归档日期: '2026-11-02', 保存年限: '长期', 登记编号: 'REG-REP1-V1', 负责人: '早班档案员', 生效版本: 'v1', status: '已确认' }),
    row({ id: 202, 档案编号: 'REP-2', 归档日期: '2026-12-02', 保存年限: '长期', 登记编号: 'REG-REP2-V1', 负责人: '晚班档案员', 生效版本: 'v1', status: '已确认' }),
  ])
}

beforeEach(() => {
  resetReceiveState()
  seedScenario()
})

describe('版本解析与更正关系', () => {
  it('解析各种版本写法', () => {
    expect(parseVersion('v2')).toBe('v2')
    expect(parseVersion('V2.1')).toBe('v2.1')
    expect(parseVersion('2')).toBe('v2')
    expect(parseVersion('版本 3')).toBe('v3')
    expect(parseVersion('')).toBe('v1')
    expect(compareVersion('v1', 'v2')).toBeLessThan(0)
    expect(compareVersion('v2', 'v1')).toBeGreaterThan(0)
  })

  it('同编号 v2 被识别为独立更正版本并说明与原归档关系', () => {
    const reports = [
      row({ id: 101, 报告编号: 'REP-1', 生效版本: 'v1', status: '已确认' }),
      row({ id: 102, 报告编号: 'REP-1', 生效版本: 'v2', status: '已确认' }),
    ]
    const archives = [row({ id: 201, 档案编号: 'REP-1', 生效版本: 'v1', status: '已确认' })]
    const relation = describeVersionRelation('REP-1', 'v2', reports, archives)
    expect(relation.isCorrection).toBe(true)
    expect(relation.correctionOfLabel).toBe('v1')
    expect(relation.relation).toContain('独立更正版本')
    expect(relation.relation).toContain('原归档')
    expect(relation.originalArchiveIds).toContain(201)
  })
})

describe('批次接收与班次责任边界', () => {
  it('早班批次甲选 REP-1 v2 + REP-2；REP-2 既有归档对账补登回执', () => {
    const batchA = createBatch({
      name: '批次甲',
      operator: MORNING_OPERATOR,
      items: [
        { rowId: 102, source: 'report' },
        { rowId: 103, source: 'report' },
      ],
    })
    expect(batchA.items).toHaveLength(2)
    const rep2Key = versionKey('REP-2', 'v1')
    const created = reconcile(batchA.id)
    // REP-2 既有归档补登到本批次；REP-1 v1 原归档也补登为历史回执
    const rep2Receipt = created.find((r) => r.reportNo === 'REP-2')
    expect(rep2Receipt).toBeTruthy()
    expect(rep2Receipt!.kind).toBe('reconciled')
    expect(rep2Receipt!.batchId).toBe(batchA.id)
    const rep1V1 = created.find((r) => r.reportNo === 'REP-1' && r.version === 'v1')
    expect(rep1V1).toBeTruthy()
    expect(rep1V1!.batchId).toBe('')
    const freshBatchA = getReceiveState().batches.find((b) => b.id === batchA.id)!
    const rep2Item = freshBatchA.items.find((i) => i.key === rep2Key)!
    expect(rep2Item.receiptNo).toBeTruthy()
  })

  it('晚班批次乙先提交 REP-1 v2 成功；早班重开甲提交被拒并指明乙班责任', () => {
    const batchA = createBatch({
      name: '批次甲',
      operator: MORNING_OPERATOR,
      items: [{ rowId: 102, source: 'report' }],
    })
    const batchB = createBatch({
      name: '批次乙',
      operator: EVENING_OPERATOR,
      items: [{ rowId: 102, source: 'report' }],
    })
    const key = versionKey('REP-1', 'v2')

    // 乙先提交：成功，回执归属批次乙 / 晚班
    const win = submitItem(batchB.id, key)
    expect(win.code).toBe('received')
    if (win.code !== 'received') throw new Error('应受理成功')
    expect(win.receipt.batchName).toBe('批次乙')
    expect(win.receipt.operator.shift).toBe('晚班')
    expect(win.receipt.receiptNo).toMatch(/^HZ-/)
    expect(win.archiveRowId).toBeTruthy()

    // 同一版本只建一条 v2 档案
    const archives = listRows('archive')
    const v2Rows = archives.filter((r) => String(r['档案编号']) === 'REP-1' && String(r['生效版本']) === 'v2')
    expect(v2Rows).toHaveLength(1)
    expect(v2Rows[0].status).toBe('待确认')

    // 甲再提交：被另一班接收，给出责任批次
    const lose = submitItem(batchA.id, key)
    expect(lose.code).toBe('received-by-other')
    if (lose.code !== 'received-by-other') throw new Error('应被拒绝')
    expect(lose.receipt.batchName).toBe('批次乙')
    expect(lose.receipt.operator.shift).toBe('晚班')
    expect(lose.ownerBatch?.name).toBe('批次乙')

    // 乙重复提交幂等
    const again = submitItem(batchB.id, key)
    expect(again.code).toBe('already-mine')

    // 全局只有一张该版本回执
    const state = getReceiveState()
    expect(state.receipts.filter((r) => r.versionKey === key)).toHaveLength(1)
    // 甲的条目仍在原批次可见，且被派生为他班已收
    const scope = scopeForVersion(key, state, { valid: true, reason: '' }, batchA.id)
    expect(scope.status).toBe('signed-other')
    expect(scope.detail).toContain('批次乙')
    expect(scope.detail).toContain('晚班')
  })

  it('材料暂时缺失时提交被阻止，条目保留为尚待办理且不产生回执', () => {
    const batch = createBatch({
      name: '批次丙',
      operator: MORNING_OPERATOR,
      items: [{ rowId: 102, source: 'report' }],
    })
    // 切换中 REP-1 v2 材料失效（报告被撤回/删除）
    saveRows('report', [
      row({ id: 101, 报告编号: 'REP-1', 生效版本: 'v1', status: '已确认' }),
      row({ id: 102, 报告编号: 'REP-1', 生效版本: 'v2', status: '草稿' }),
      row({ id: 103, 报告编号: 'REP-2', 生效版本: 'v1', status: '已确认' }),
    ])
    const key = versionKey('REP-1', 'v2')
    const verdict = submitItem(batch.id, key)
    expect(verdict.code).toBe('material-missing')
    const state = getReceiveState()
    expect(state.receipts.filter((r) => r.versionKey === key)).toHaveLength(0)
    const scope = scopeForVersion(key, state, { valid: false, reason: 'x' }, batch.id)
    expect(scope.status).toBe('missing')
  })

  it('手工重复登记同一 REP-1 v2 被守卫拦截并指引批次', () => {
    const batchA = createBatch({
      name: '批次甲',
      operator: MORNING_OPERATOR,
      items: [{ rowId: 102, source: 'report' }],
    })
    const message = findDuplicateArchiveRegistration({
      档案编号: 'REP-1',
      归档日期: '2026-12-10',
      保存年限: '长期',
      生效版本: 'v2',
    })
    expect(message).toContain('批次甲')
    expect(message).toContain('早班')
    expect(batchA.id).toBeTruthy()
  })

  it('归档簿材料来源条目经表格提交动作联动签收', () => {
    const batch = createBatch({
      name: '批次丁',
      operator: EVENING_OPERATOR,
      items: [{ rowId: 202, source: 'archive' }],
    })
    const item = batch.items[0]
    expect(item.key).toBe('archive:202')
    const created = syncArchiveSubmit(202)
    expect(created).toHaveLength(1)
    expect(created[0].batchName).toBe('批次丁')
    const state = getReceiveState()
    expect(state.receipts).toHaveLength(1)
  })

  it('初始状态为空且默认早班身份', () => {
    const state = createEmptyState()
    expect(state.batches).toEqual([])
    expect(state.operator.shift).toBe('早班')
  })
})
