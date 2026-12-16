<script setup>
import { ref } from 'vue'
import CompleteDialog from './CompleteDialog.vue'
import { useRotationState } from '../composables/useRotationState'
const { mode, saving, saveError, removeSlide, attachSlides } = useRotationState()
const pending = ref(null)
const problem = ref('')
function askDelete(item,file) {
  problem.value = ''
  pending.value = {item,file}
}
async function confirmDelete() {
  if (!pending.value || saving.value) return
  problem.value = ''
  try {
    await removeSlide(pending.value.item.id,pending.value.file)
    pending.value = null
  } catch (e) {
    problem.value = e.status === 409 ? 'The schedule changed or the file is shared. Reload before trying again.' : 'Deletion not confirmed. Reload to check. ' + e.message
  }
}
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
              <strong v-if="event.title" class="event-topic">{{ event.title }}</strong>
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
            <h4 class="talk-topic">{{ item.title?.trim() || 'Untitled talk' }}</h4>
            <div class="talk-meta">
              <strong>{{ memberName(members, item.presenterId) }}</strong>
              <span>{{ formatDateDisplay(item.presentedAt) }}</span>
            </div>
            <div v-for="file in item.files" :key="file" class="attachment-row">
              <a :href="getDownloadUrl(file)" target="_blank" rel="noopener noreferrer" :title="fileName(file)">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v4h16v-4"/></svg>
                <span>{{ fileName(file) }}</span>
              </a>
              <button v-if="mode === 'live'" class="remove-file" :disabled="saving || !!saveError" :aria-label="'Delete ' + fileName(file)" @click="askDelete(item,file)">Delete</button>
            </div>
            <button v-if="mode === 'live'" class="btn btn-outline btn-sm" style="margin-top:10px" :disabled="saving || !!saveError" @click="selectedTalk = item">Add slides</button>
          </li>
        </ul>
        <p v-else class="empty">No presentations recorded yet.</p>
      </div>
    </div>
    <Teleport to="body">
      <div v-if="pending" class="overlay" @click.self="!saving && (pending = null)" @keydown.esc="!saving && (pending = null)">
        <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="remove-heading">
          <h2 id="remove-heading" class="talk-topic">Delete this file?</h2>
          <p class="dialog-desc">{{ pending.item.title || 'Untitled talk' }} · {{ memberName(members,pending.item.presenterId) }}</p>
          <p class="file-detail">{{ fileName(pending.file) }}</p>
          <p class="dialog-desc">This removes the file from Activity and the current GitHub branch. The talk and queue stay unchanged. Git history keeps earlier copies.</p>
          <p v-if="problem" class="dialog-error" role="alert">{{ problem }}</p>
          <div class="dialog-actions">
            <button class="btn btn-outline" autofocus :disabled="saving" @click="pending = null">Cancel</button>
            <button class="btn" style="color:white;background:#b42318" :disabled="saving || !!problem" @click="confirmDelete">{{ saving ? 'Deleting…' : 'Delete file' }}</button>
          </div>
        </div>
      </div>
    </Teleport>
    <CompleteDialog v-if="selectedTalk" :show="true" :attach-date="selectedTalk.presentedAt"
      :current-name="memberName(members, selectedTalk.presenterId)" :is-live="mode === 'live'"
      :busy="saving" @confirm="saveSlides" @close="selectedTalk = null" />
  </section>
</template>

<style scoped>
.talk-topic,.event-topic{display:block;color:#113c38;font-weight:750;overflow-wrap:anywhere;line-height:1.26}
.talk-topic{font-size:clamp(20px,2vw,25px);letter-spacing:-.025em;margin:0 0 7px}
.event-topic{font-size:17px;margin-bottom:5px}
.talk-meta{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 12px;color:#586978;font-size:13px;margin-bottom:6px}
.talk-meta strong{color:#136c61;font-size:15px}
.talk-meta span{font-variant-numeric:tabular-nums}
.attachment-row,.file-detail{border-radius:10px;background:#f2f7f6;padding:8px 10px;margin:8px 0;overflow-wrap:anywhere;font-size:13px}
.attachment-row{display:flex;align-items:center;gap:10px;justify-content:space-between;min-width:0}
.attachment-row a{display:flex;align-items:center;gap:8px;min-width:0;color:#10675e;font-weight:600}
.attachment-row svg{flex:none}
.attachment-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.remove-file{font-weight:600;color:#a52a22;cursor:pointer;padding:6px;flex:none;border-radius:6px}
.remove-file:hover{background:#fee7e3}
.remove-file:disabled{opacity:.5;cursor:default}
.pres-list li,.two-col>.card{min-width:0}
</style>
