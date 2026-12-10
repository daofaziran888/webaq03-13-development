# 实验室分析记录

登记送检样品与检测项目，管理试剂标液与质控核查，生成分析报告与归档记录。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 样品登记 | `sample` | 样品登记 | 样品编号、样品名称、采样点位 |
| 检测项目 | `project` | 检测项目 | 样品编号、检测指标、检测标准 |
| 试剂管理 | `reagent` | 试剂管理 | 试剂名称、批号信息、有效期 |
| 仪器登记 | `instrument` | 仪器登记 | 仪器编号、仪器名称、检定日期 |
| 分析记录 | `analysis` | 分析记录 | 样品编号、检测值、方法编号 |
| 标准曲线 | `curve` | 标准曲线 | 曲线编号、相关系数、截距值 |
| 质控样 | `qc` | 质控样 | 质控编号、标称值、实测值 |
| 空白实验 | `blank` | 空白实验 | 空白编号、检测指标、空白值 |
| 平行样 | `parallel` | 平行样 | 样品编号、平行序号、相对偏差 |
| 结果复核 | `review` | 结果复核 | 分析编号、复核结论、复核人 |
| 检测报告 | `report` | 检测报告 | 报告编号、委托单位、签发日期 |
| 温湿度记 | `room` | 温湿度记 | 房间编号、温度读数、湿度读数 |
| 废液记录 | `waste` | 废液记录 | 废液类别、产生量、处置方式 |
| 器皿清洗 | `clean` | 器皿清洗 | 器皿名称、清洗方式、清洗日期 |
| 标准溶液 | `solution` | 标准溶液 | 溶液名称、配制浓度、配制日期 |
| 记录归档 | `archive` | 记录归档 | 档案编号、归档日期、保存年限 |
| 样品追溯 | `trace` | 样品追溯 | 样品编号、流转节点、当前状态 |
| 分析交接 | `handover` | 分析交接 | 交班人员、接班人员、待检样品 |

## 记录归档 · 批量接收

「记录归档」模块在通用工作台之外提供完整的批量接收链路（入口：归档页页头
`批量接收` 按钮，或路由 `/archive/batches`）：

- **新增批量接收**：从已签发报告（`report` 模块中状态为「已确认」的行）中一次勾选
  若干份；同一报告编号的不同版本（如 `REP-1 v1` 与更正件 `REP-1 v2`）各自成为独立
  选项与批次条目，选择清单逐条显示「当次可领取范围」（可领取 / 仍由其他批次待收 /
  已由其他班次接收 / 材料暂缺）。也支持直接从归档簿在办材料（`archive` 行）建批。
- **接收批次与恢复**：批次保存名称（默认按 批次甲、批次乙…）、责任班次/经办人、
  条目与时间戳，持久化在 `lab-analysis-desk:archive-receive`。中断后从批次中心
  「恢复批次」重开原批次：已签收条目凭回执与实际版本查档，未办条目点「重新进入」
  到办理页，页首即为 `提交确认`，可真正流转归档状态。
- **版本与关系**：同编号更正件按独立版本受理并单独出回执；办理页与批次清单说明它与
  原归档（旧版本档案行）的「原归档—更正件」关系，不会合并或重复建档。
- **责任边界（CAS）**：归档回执是同一实际版本的唯一受理凭据。两个班次/批次先后或
  跨页面提交同一份更正件时，先完成者取得回执并归属其批次/班次；后来者得到
  `已由另一班接收` 的明确拦截，页面给出回执编号、责任批次与负责班次并可跳转。
  选择阶段的「他批同件待收」只作提示，不锁定选择。
- **材料不齐保护**：条目对应的报告版本在切换中失效（被撤回/删除）时，原批次中始终
  显示「尚待办理（材料不齐）」，提交被阻止且不产生回执。
- **回执对账与签发侧核对**：打开批次或报告页时会对「已真正归档（archive 行
  已确认）但无回执」的版本补登/归属回执（`reconcile`，幂等）。`/report` 页的
  「归档回执核对」面板可按版本核对每份回执是否有效、由哪个批次/班次签收。
- 归档表行的 `提交确认` 若关联批次条目，会联动签收并补回执；`?focus=<archiveId>`
  会把长簿中深位行的提交确认锚定到页首附近并高亮。
- 自动化探测钩子：`window.__ARCHIVE_RECEIVE__` 暴露
  `getState / createBatch / submitItem / reconcile / reset / encodeKey`。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 批量接收领域规则在 `frontend/src/domain/archive-receive.ts`，持久化与 CAS 动作在
  `frontend/src/data/archive-receive-store.ts`，界面在
  `frontend/src/views/Archive*View.vue` 与 `frontend/src/components/archive/`。
- 想回到初始数据：清掉浏览器里 `lab-analysis-desk:entries` 这一项，或调用 `resetModule(模块)`；
  批量批次/回执状态键为 `lab-analysis-desk:archive-receive`（可用
  `window.__ARCHIVE_RECEIVE__.reset()` 清空）。
