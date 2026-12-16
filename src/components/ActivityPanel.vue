<script setup>
import { ref, computed, nextTick } from 'vue'
import CompleteDialog from './CompleteDialog.vue'
import { useRotationState } from '../composables/useRotationState'
const { saveTalk, data, mode, saving, saveError, removeSlide, attachSlides } = useRotationState()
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
import { formatDate, formatDateDisplay, relativeTime } from '../utils/dateUtils'

const props = defineProps({
  activity: { type: Array, default: () => [] },
  presentations: { type: Array, default: () => [] },
  members: { type: Array, default: () => [] },
})

const today = formatDate()
const thisMonth = today.slice(0,7)
const month = ref(thisMonth)
const all = ref(false)
const query = ref('')
const draft = ref(null)
const focused = ref('')
const ordered = computed(() => [...props.presentations].sort((a,b)=>b.presentedAt.localeCompare(a.presentedAt)))
const visible = computed(()=>ordered.value.filter(p=>p.presentedAt.slice(0,7)===month.value))
const months = computed(()=>[...new Set([thisMonth,month.value,...ordered.value.map(p=>p.presentedAt.slice(0,7))])].sort().reverse())
const matches = computed(()=>ordered.value.filter(p=>[p.title || 'Untitled talk',memberName(props.members,p.presenterId),p.presentedAt].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
function monthLabel(m) { return new Date(m+'-01T12:00:00').toLocaleDateString('en-US',{month:'long',year:'numeric'}) }
function shiftMonth(n) {
  const d = new Date(month.value+'-01T12:00:00')
  d.setMonth(d.getMonth()+n)
  if (d.getFullYear() >= 1900 && d.getFullYear() <= 9999) month.value = formatDate(d).slice(0,7)
}
function talkNote(p) {
  const legacy = data.value.history.find(e=>e.id===p.id && e.type==='completed')?.note || ''
  return p.note ?? (legacy.startsWith('Migrated from the v1 schedule') ? '' : legacy)
}
async function goToTalk(p) {
  month.value = p.presentedAt.slice(0,7)
  all.value = false
  focused.value = p.id
  await nextTick()
  const row = document.getElementById('talk-'+p.id)
  row?.focus({preventScroll:true})
  row?.scrollIntoView({block:'center'})
}
function startTalk() {
  draft.value = {presentedAt:month.value===thisMonth ? today : month.value+'-01',presenterId:''}
}
async function record(payload) {
  draft.value = null
  const saved = await saveTalk(payload)
  const talk = props.presentations.find(p=>p.id===payload.id) || (!payload.id && props.presentations[0])
  if (saved && talk) await goToTalk(talk)
}
const glyphs = {
  talk_edit:'✎',talk_add:'+',
  completed: '✓', skipped: '↷', pause: '‖', resume: '▶',
  calibrate: '⌖', membership: '+', undo: '↶',
}

function iconClass(type) {
  if (type === 'pause' || type === 'skipped') return 'warn'
  if (type === 'resume' || type === 'completed') return 'success'
  return ''
}
function shortName(path) {
  return fileName(path).replace(/_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?=\.)/i,'')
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
              <p class="feed-title">{{ event.type==='talk_edit' ? 'Talk edited' : event.type==='talk_add' ? 'Talk added' : activityLabel(event.type) }}</p>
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

      <div class="card archive">
        <div class="archive-head">
          <h3><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h18M5 4v12h14V4M12 16v4m-4 1 4-2 4 2M9 12l3-3 2 2 2-2"/></svg>Presentations</h3>
          <button v-if="mode==='live'" class="btn btn-primary btn-sm" :disabled="saving || !!saveError" @click="startTalk">+ Add talk</button>
        </div>
        <div class="switcher">
          <button :aria-pressed="!all" @click="all=false">By month</button>
          <button :aria-pressed="all" @click="all=true">All talks · {{ ordered.length }}</button>
        </div>
        <template v-if="all">
          <input class="input" type="search" v-model="query" placeholder="Search title or presenter" aria-label="Search title or presenter" />
          <button v-for="p in matches" :key="p.id" class="index-item" @click="goToTalk(p)">
            <span><strong>{{ p.title || 'Untitled talk' }}</strong><small>{{ memberName(members,p.presenterId) }} · {{ formatDateDisplay(p.presentedAt) }}</small></span><span aria-hidden="true">›</span>
          </button>
          <p v-if="!matches.length" class="empty">No talks found.</p>
        </template>
        <template v-else>
          <div class="month-nav">
            <button aria-label="Previous month" @click="shiftMonth(-1)">‹</button>
            <select v-model="month" aria-label="Presentation month" @change="focused=''">
              <option v-for="m in months" :key="m" :value="m">{{ monthLabel(m) }}</option>
            </select>
            <button aria-label="Next month" @click="shiftMonth(1)">›</button>
          </div>
          <div class="month-caption"><span>{{ visible.length }} {{ visible.length===1 ? 'talk' : 'talks' }}</span><button v-if="month!==thisMonth" @click="month=thisMonth">This month</button></div>
          <ul v-if="visible.length" class="pres-list">
          <li v-for="item in visible" :key="item.id" :id="'talk-'+item.id" tabindex="-1" :class="{found:focused===item.id}">
            <h4 class="talk-topic">{{ item.title?.trim() || 'Untitled talk' }}</h4>
            <div class="talk-meta">
              <strong>{{ memberName(members, item.presenterId) }}</strong>
              <span>{{ formatDateDisplay(item.presentedAt) }}</span>
            </div>
            <p v-if="talkNote(item)" class="talk-note">{{ talkNote(item) }}</p>
            <div v-for="(file, number) in item.files" :key="file" class="attachment-row">
              <a :href="getDownloadUrl(file)" target="_blank" rel="noopener noreferrer" :title="fileName(file)">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v4h16v-4"/></svg>
                <span>{{ item.files.length > 1 ? (number + 1) + ' · ' : '' }}{{ shortName(file) }}</span>
              </a>
              <button v-if="mode === 'live'" class="remove-file" :disabled="saving || !!saveError" :aria-label="'Delete ' + fileName(file)" @click="askDelete(item,file)">Delete</button>
            </div>
            <div v-if="mode==='live'" class="talk-actions">
            <button class="btn btn-outline btn-sm" :disabled="saving || !!saveError" @click="draft={...item,note:talkNote(item)}">Edit talk</button>
            <button class="btn btn-outline btn-sm" :disabled="saving || !!saveError" @click="selectedTalk = item">Add slides</button>
            </div>
          </li>
        </ul>
        <p v-else class="empty">No talks recorded for {{ monthLabel(month) }}.</p>
        </template>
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
    <CompleteDialog v-if="draft" :show="true" :draft="draft" :members="members" :is-live="mode==='live'" :busy="saving" @confirm="record" @close="draft=null" />
    <CompleteDialog v-if="selectedTalk" :show="true" :attach-date="selectedTalk.presentedAt"
      :current-name="memberName(members, selectedTalk.presenterId)" :is-live="mode === 'live'"
      :busy="saving" @confirm="saveSlides" @close="selectedTalk = null" />
  </section>
</template>

<style scoped>
.card.archive{order:-1;align-self:start;padding:24px;min-width:0;box-sizing:border-box}
.archive-head,.month-nav,.month-caption,.index-item{display:flex;align-items:center;justify-content:space-between;gap:10px}
.archive-head{flex-wrap:wrap;margin-bottom:20px}
.archive-head h3{display:flex;align-items:center;gap:9px;margin:0;font-size:21px;font-weight:750;line-height:1.35;letter-spacing:-.035em;color:#132f30}
.archive-head svg{color:#08766b;flex:none}
.archive .btn{border-radius:10px;padding:9px 14px;min-height:37px;white-space:nowrap}
.archive button,.archive select{cursor:pointer}
.archive :is(button,select,a):focus-visible{outline:3px solid #85cbbd;outline-offset:2px}
.switcher{display:flex;gap:4px;background:#eef3f3;padding:4px;border-radius:12px;margin-bottom:20px}
.switcher button{flex:1;padding:9px 2px;font-size:14px;color:#526267;border-radius:9px;font-weight:600}
.switcher button[aria-pressed=true]{background:white;color:#116557;box-shadow:0 1px 4px #17373520}
.month-nav button{width:38px;height:38px;line-height:1;border-radius:10px;border:1px solid #d9e3e1;font-size:24px;color:#155f53}
.month-nav select{background:transparent;font-size:17px;letter-spacing:-.02em;font-weight:680;max-width:65%;color:#173937;text-align:center}
.month-caption{font-size:13px;font-weight:550;color:#5a6b70;margin:16px 0 12px}
.month-caption::after{content:'';height:1px;flex:1;background:#e1e9e8}
.month-caption button{order:1;font-weight:650;color:#12685e}
.archive .pres-list{padding:0;margin:0;display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.archive .pres-list>li{box-sizing:border-box;padding:19px;margin:0;border:1px solid #dae7e4;border-radius:14px;background:linear-gradient(135deg,#f5fbf9,#fff 78%);scroll-margin:90px}
.archive .talk-topic{font-size:clamp(20px,1.8vw,24px);line-height:1.3;letter-spacing:-.035em;margin:0 0 9px;text-wrap:pretty}
.archive .talk-meta{gap:5px 10px;align-items:center;margin:0 0 4px}
.talk-meta span::before{content:'·';margin-right:10px;color:#72918c}
.archive .attachment-row{margin:14px 0 0;padding:8px 12px;min-height:44px;background:#eaf4f1;border-radius:10px}
.archive .attachment-row a{min-height:28px}
.talk-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:16px}
.archive .talk-actions button{background:white;border:1px solid #d1dfdd;font-size:13px;color:#31514e}
.archive .talk-actions button:hover{background:#e5f4f0}
.archive .input{margin-bottom:8px;width:100%}
.archive .index-item{padding:17px 10px;gap:18px}
.archive .index-item strong{font-size:17px;line-height:1.35;letter-spacing:-.02em}
.archive .index-item small{font-size:13px;margin-top:6px}
.archive .empty{padding:28px 12px;text-align:center;background:#f6f9f9;border-radius:12px}
@media(max-width:600px){
  .card.archive{padding:16px}
  .archive-head{margin-bottom:16px}
  .archive-head h3{font-size:18px;gap:6px}
  .archive .btn{padding:9px 11px;min-height:40px}
  .archive .pres-list>li{padding:15px}
  .archive .talk-actions button{flex:1}
  .archive .attachment-row{padding:7px 9px;gap:5px}
  .switcher button{min-height:40px}
}
@media(max-width:380px){.archive-head svg{display:none}.card.archive{padding:14px}.archive-head{gap:6px}}
.index-item{text-align:left;width:100%;padding:13px 5px;border-bottom:1px solid #e1eae8;color:#113c38;overflow-wrap:anywhere}
.index-item strong,.index-item small{display:block}
.index-item small{color:#556b6b;margin-top:4px}
.index-item>span:last-child{font-size:24px;color:#147360}
.index-item:hover,.month-nav button:hover,.found:focus{background:#eef9f5}
.found:focus{outline:2px solid #60a896;outline-offset:3px;border-radius:8px}
.talk-note{font-size:14px;color:#475569;overflow-wrap:anywhere;margin:6px 0}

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
