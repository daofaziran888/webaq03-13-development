<template>
  <section class="archive-strip" data-testid="archive-batch-strip">
    <header class="strip-head">
      <h3>接收批次（中断可恢复）</h3>
      <RouterLink class="btn primary small" to="/archive/batches" data-testid="batch-strip-entry">
        新增批量接收
      </RouterLink>
    </header>
    <p class="strip-desc">
      按一批已签发报告接收；重开原批次只继续未办事项，已签收报告凭实际版本与回执查档，班次责任逐批可追溯。
    </p>

    <div v-if="state.batches.length" class="strip-list">
      <RouterLink
        v-for="batch in state.batches"
        :key="batch.id"
        class="strip-card"
        :to="`/archive/batch/${batch.id}`"
        :data-testid="`batch-strip-resume-${batch.id}`"
      >
        <span class="strip-name">{{ batch.name }}</span>
        <span class="strip-code">{{ batch.code }}</span>
        <span class="strip-owner">{{ batch.owner.shift }} · {{ batch.owner.name }}</span>
        <span class="strip-progress">{{ signedCount(batch) }}/{{ batch.items.length }} 已签收</span>
        <span class="strip-go">恢复批次 →</span>
      </RouterLink>
    </div>
    <p v-else class="strip-empty" data-testid="batch-strip-empty">
      还没有接收批次。
      <RouterLink class="link" to="/archive/batches">前往「批量接收」挑选已签发报告 →</RouterLink>
    </p>
  </section>
</template>

<script setup lang="ts">
import { useArchiveReceive } from '@/composables/useArchiveReceive'
import type { ReceiveBatch } from '@/domain/archive-receive'

const { state } = useArchiveReceive(false)

function signedCount(batch: ReceiveBatch): number {
  return batch.items.filter((item) => state.value.receipts.some((receipt) => receipt.versionKey === item.key)).length
}
</script>

<style scoped>
.archive-strip {
  margin-top: 22px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px 18px;
}
.strip-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.strip-head h3 { margin: 0; font-size: 17px; }
.btn.small { min-height: 36px; padding: 4px 14px; font-size: 13px; white-space: nowrap; }
.strip-desc { margin: 6px 0 12px; font-size: 12.5px; color: var(--muted); line-height: 1.6; }
.strip-list { display: flex; flex-direction: column; gap: 8px; }
.strip-card {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 14px;
  text-decoration: none;
  color: inherit;
  background: #fbfdfb;
}
.strip-card:hover { border-color: #708c70; background: #f6f9f5; }
.strip-name { font-weight: 700; font-size: 15px; }
.strip-code { font-family: "IBM Plex Mono", monospace; font-size: 12px; color: var(--muted); }
.strip-owner { font-size: 13px; color: #344e40; }
.strip-progress { font-size: 12.5px; color: #166534; font-weight: 600; }
.strip-go { margin-left: auto; font-size: 13px; color: var(--brand); font-weight: 600; white-space: nowrap; }
.strip-empty { font-size: 13px; color: var(--muted); }
.strip-empty .link { color: var(--brand); }
@media (max-width: 480px) {
  .strip-go { margin-left: 0; width: 100%; }
}
</style>
