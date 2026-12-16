<script setup>
defineProps({
  disabled: Boolean,
  queue: { type: Array, default: () => [] },
  round: { type: Number, default: 1 },
})
defineEmits(['select'])

function tagFor(item) {
  if (item.isCurrent) return 'Current'
  if (item.isNext) return 'Up next'
  if (item.isEarlier) return 'Earlier in queue'
  return 'Waiting'
}
</script>

<template>
  <section id="queue" class="section" aria-labelledby="queue-heading">
    <div class="section-head">
      <div>
        <h2 id="queue-heading">Rotation queue</h2>
        <p>Fixed order from the repository — untouched. <span v-if="!disabled">Click anyone to re-point the queue after an unrecorded break.</span></p>
      </div>
      <span class="mode-chip mono">Round {{ round }} · {{ queue.length }} members</span>
    </div>

    <div class="card">
      <div v-if="queue.length" class="queue-grid">
        <button :disabled="disabled"
          v-for="item in queue"
          :key="item.id"
          type="button"
          class="queue-item"
          :class="{ 'is-current': item.isCurrent, 'is-next': item.isNext, 'is-earlier': item.isEarlier }"
          :aria-label="`Set ${item.name} as the current presenter`"
          :aria-current="item.isCurrent ? 'true' : undefined"
          @click="$emit('select', item)"
        >
          <span class="queue-num mono">{{ item.position }}</span>
          <span>
            <span class="queue-name">{{ item.name }}</span>
            <span class="queue-tag">{{ tagFor(item) }}</span>
          </span>
        </button>
      </div>
      <p v-else class="empty">No members in the rotation queue yet.</p>

      <div class="queue-legend" aria-hidden="true">
        <span><i class="legend-swatch current"></i> Current</span>
        <span><i class="legend-swatch next"></i> Up next</span>
        <span><i class="legend-swatch earlier"></i> Earlier in queue</span>
      </div>
    </div>
  </section>
</template>
