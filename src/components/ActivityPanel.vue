<script setup>
import { ref } from 'vue'
import CompleteDialog from './CompleteDialog.vue'
import { useRotationState } from '../composables/useRotationState'
const { mode, saving, saveError, attachSlides } = useRotationState()
const selectedTalk = ref(null)
async function saveSlides({ files }) {
  const id = selectedTalk.value.id
  selectedTalk.value = null
  await attachSlides(id, files)
}
import { getDownloadUrl } from '../composables/useGithubApi'
import { memberName, activityLabel } from '../utils/rotation'
import { formatDateDisplay, relativeTime } from '../utils/dateUtils'

defineProps({
  activity: { type: Array, default: () => [] },
  presentations: { type: Array, default: () => [] },
  members: { type: Array, default: () => [] },
})

const glyphs = {
  completed: '✓', skipped: '↷', pause: '‖', resume: '▶',
  calibrate: '⌖', membership: '+', undo: '↶',
}

function iconClass(type) {
  if (type === 'pause' || type === 'skipped') return 'warn'
  if (type === 'resume' || type === 'completed') return 'success'
  return ''
}
function fileName(path) {
  return String(path).split('/').pop()
}
</script>

<template>
  <section id="activity" class="section" aria-labelledby="activity-heading">
    <div class="section-head">
      <div>
        <h2 id="activity-heading">Recent activity &amp; slides</h2>
        <p>Every pause, resume and advance is recorded, so the current state is always explainable.</p>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <div class="panel-head">
          <h3>Activity log</h3>
          <p>Newest first · last {{ activity.length }} events</p>
        </div>
        <ul v-if="activity.length" class="feed">
          <li v-for="event in activity" :key="event.id">
            <span class="feed-icon" :class="iconClass(event.type)" aria-hidden="true">{{ glyphs[event.type] || '•' }}</span>
            <div class="feed-main">
              <p class="feed-title">{{ activityLabel(event.type) }}</p>
              <p class="feed-meta">
                {{ memberName(members, event.memberId) }}
                <template v-if="event.at"> · {{ relativeTime(event.at) }}</template>
              </p>
              <p v-if="event.note" class="feed-note">{{ event.note }}</p>
            </div>
          </li>
        </ul>
        <p v-else class="empty">No actions recorded yet.</p>
      </div>

      <div class="card">
        <div class="panel-head">
          <h3>Presentations</h3>
          <p>Recorded talks and downloadable slides</p>
        </div>
        <ul v-if="presentations.length" class="pres-list">
          <li v-for="item in presentations" :key="item.id">
            <div class="pres-top">
              <span class="pres-name">{{ memberName(members, item.presenterId) }}</span>
              <span class="pres-date mono">{{ formatDateDisplay(item.presentedAt) }}</span>
            </div>
            <button v-if="mode === 'live'" class="btn btn-outline btn-sm" :disabled="saving || !!saveError" @click="selectedTalk = item">Add slides</button>
            <p v-if="item.title" class="pres-title">{{ item.title }}</p>
            <div v-if="item.files && item.files.length" class="file-links">
              <a
                v-for="file in item.files"
                :key="file"
                class="file-link"
                :href="getDownloadUrl(file)"
                target="_blank"
                rel="noopener noreferrer"
                :title="fileName(file)"
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16" />
                </svg>
                <span>{{ fileName(file) }}</span>
              </a>
            </div>
          </li>
        </ul>
        <p v-else class="empty">No presentations recorded yet.</p>
      </div>
    </div>
    <CompleteDialog v-if="selectedTalk" :show="true" :attach-date="selectedTalk.presentedAt"
      :current-name="memberName(members, selectedTalk.presenterId)" :is-live="mode === 'live'"
      :busy="saving" @confirm="saveSlides" @close="selectedTalk = null" />
  </section>
</template>
