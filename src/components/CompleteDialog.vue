<script setup>
import { ref, watch } from 'vue'
import { uploadFile } from '../composables/useGithubApi'
import { formatDate } from '../utils/dateUtils'

const props = defineProps({
  draft: {type:Object,default:null},
  members: {type:Array,default:()=>[]},
  attachDate: { type: String, default: '' },
  show: { type: Boolean, default: false },
  currentName: { type: String, default: '' },
  isLive: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['confirm', 'close'])

const title = ref(props.draft?.title || '')
const note = ref(props.draft?.note || '')
const speaker = ref(props.draft?.presenterId || '')
const talkDate = ref(props.draft?.presentedAt || '')
const heading = props.draft?.id ? 'Edit talk' : 'Add talk'
const file = ref(null)
const error = ref('')
const uploading = ref(false)
const dragging = ref(false)
const phase = ref('')
const fileInput = ref(null)

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      dragging.value = false
      title.value = ''
      note.value = ''
      file.value = null
      error.value = ''
      if (fileInput.value) fileInput.value.value = ''
    }
  }
)

function clearFile() {
  error.value = ''
  dragging.value = false
  file.value = null
  if (fileInput.value) fileInput.value.value = ''
}
function onSelect(event) {
  const picked = event.target.files?.[0]
  if (!picked) return
  error.value = ''
  dragging.value = false
  file.value = null
  if (!picked) return
  if (!/\.(pdf|pptx?|key)$/i.test(picked.name)) error.value = 'Select a PDF, PPT, PPTX or Keynote file.'
  else if (!picked.size) error.value = 'This file is empty. Select another file.'
  else if (picked.size > 25 * 1024 * 1024) error.value = 'File exceeds 25 MiB. Compress it or export a smaller PDF.'
  else file.value = picked
}
async function uploadSlides() {
  const picked = file.value
  const ext = picked.name.split('.').pop().toLowerCase()
  const name = (props.members.find(m=>m.id===speaker.value)?.name || props.currentName).replace(/[^a-z0-9_-]+/gi, '-').slice(0,60).toLowerCase() || 'speaker'
  const date = talkDate.value || props.attachDate || formatDate(new Date())
  const filename = date + '_' + name + '_' + crypto.randomUUID() + '.' + ext
  phase.value = 'Checking file…'
  const bytes = new Uint8Array(await picked.slice(0,8).arrayBuffer())
  const magic = { pdf:[37,80,68,70,45], ppt:[208,207,17,224,161,177,26,225], pptx:[80,75,3,4], key:[80,75,3,4] }
  if (!magic[ext].every((b,i) => bytes[i] === b)) throw new Error('File header does not match the extension. Export the slides again.')
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.readAsDataURL(picked)
  })
  phase.value = 'Uploading to GitHub…'
  const result = await uploadFile(filename, base64)
  if (result.path !== 'slides/' + filename) throw new Error('Upload could not be verified.')
  return [result.path]
}

async function submit() {
  if (props.busy || uploading.value || !props.isLive || (!file.value && (props.attachDate || error.value))) return
  error.value = ''
  let files = []
  if (file.value && props.isLive) {
    uploading.value = true
    try {
      files = await uploadSlides()
    } catch (e) {
      error.value = `Slide upload failed: ${e.message}. The queue has not advanced.`
      uploading.value = false
      return
    }
    uploading.value = false
  }
  emit('confirm', { id:props.draft?.id, presenterId:speaker.value, presentedAt:talkDate.value, title: title.value, note: note.value, files })
}

function close() {
  if (!props.busy && !uploading.value) emit('close')
}
</script>

<template>
  <div v-if="show" class="overlay" @click.self="close" @keydown.esc="close">
    <div class="dialog" role="dialog" aria-modal="true" :aria-label="draft ? heading : attachDate ? 'Add slides' : 'Finish this presentation'" style="max-height:90vh;overflow:auto">
      <div class="dialog-head">
        <h2>{{ draft ? heading : attachDate ? 'Add slides' : 'Finish & advance' }}</h2>
        <button class="icon-btn" type="button" aria-label="Close" @click="close">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <p v-if="draft" class="dialog-desc">This saves a presentation without changing the rotation. Existing slides are kept.</p>
      <p v-else-if="attachDate" class="dialog-desc">{{ currentName }} · {{ attachDate }}<br>Existing files stay available. The queue will not advance.</p>
      <p v-else class="dialog-desc">
        Record <strong>{{ currentName }}</strong>'s talk and move the queue to the next person. All fields are optional.
      </p>

      <form @submit.prevent="submit">
        <div v-if="draft" class="talk-fields">
          <label class="field-label">Presenter
            <select v-model="speaker" required class="input" :disabled="busy || uploading">
              <option disabled value="">Choose presenter</option>
              <option v-for="m in members" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
          </label>
          <label class="field-label">Talk date
            <input v-model="talkDate" type="date" class="input" required min="1900-01-01" max="9999-12-31" :disabled="busy || uploading" />
          </label>
        </div>
        <div v-if="!attachDate" class="field-group">
          <label class="field-label" for="talk-title">Talk title (optional)</label>
          <input id="talk-title" v-model="title" :disabled="busy || uploading" class="input" type="text" placeholder="Paper or talk title" autocomplete="off" />
        </div>

        <div v-if="!attachDate" class="field-group">
          <label class="field-label" for="talk-note">Note (optional)</label>
          <input id="talk-note" v-model="note" :disabled="busy || uploading" class="input" type="text" placeholder="Anything worth recording in the log" autocomplete="off" />
        </div>

        <div v-if="isLive" class="field-group">
          <div class="field-label">Slides <span v-if="!attachDate" class="hint">(optional)</span></div>
          <label class="slide-drop" :class="{ dragging, chosen: file }" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop="dragging = false">
            <input ref="fileInput" type="file" :aria-label="file ? 'Replace slides' : 'Choose slides'" :disabled="busy || uploading" accept=".pdf,.ppt,.pptx,.key" @change="onSelect" />
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path v-if="file" d="M9 3H5v18h14V8l-5-5H9M14 3v5h5M8 14l3 3 5-6" />
              <path v-else d="M12 16V3m-5 5 5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" />
            </svg>
            <span class="slide-info" aria-live="polite">
              <strong>{{ file ? file.name : 'Drop slides here' }}</strong>
              <small>{{ file ? (file.size / 1048576).toFixed(2) + ' MiB' : 'PPT, PPTX, PDF, Keynote · 25 MiB max' }}</small>
            </span>
            <span class="btn btn-primary btn-sm">{{ file ? 'Replace' : 'Choose file' }}</span>
          </label>
          <div class="slide-note"><span>Uploads are public on GitHub.</span>
            <button v-if="file" type="button" :disabled="busy || uploading" @click="clearFile">Remove</button>
          </div>
        </div>
        <p v-if="error" class="dialog-error" role="alert">{{ error }}
          <button v-if="!file" class="btn btn-ghost btn-sm" type="button" @click="clearFile">Clear selection</button>
        </p>
        <div class="dialog-actions">
          <button class="btn btn-outline" type="button" :disabled="busy || uploading" @click="close">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="busy || uploading || !isLive || (!file && (!!attachDate || !!error))">
            {{ uploading ? phase : busy ? 'Saving…' : draft ? (draft.id ? 'Save changes' : 'Add talk') : attachDate ? 'Add slides' : 'Finish & advance' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.talk-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:12px;margin-bottom:14px}
.talk-fields label{min-width:0;display:grid;gap:6px}
.talk-fields .input{width:100%;min-width:0;box-sizing:border-box;text-transform:none;letter-spacing:normal}

.slide-drop { position:relative; display:flex; align-items:center; gap:12px; padding:20px 16px; border:2px dashed #79aaa4; border-radius:14px; background:#f1faf8; color:#12685e; transition:background .15s,border-color .15s }
.slide-drop:hover,.slide-drop.dragging,.slide-drop:focus-within { background:#def5ef; border-color:#137669 }
.slide-drop:focus-within { outline:3px solid #98d8cb; outline-offset:2px }
.slide-drop.chosen { border-style:solid }
.slide-drop input[type=file] { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; z-index:1 }
.slide-drop input:disabled { cursor:wait }
.slide-drop > :not(input) { pointer-events:none }
.slide-info { flex:1; min-width:0; overflow-wrap:anywhere; font-size:15px; line-height:1.35 }
.slide-info small { display:block; margin-top:4px; font-size:12px; color:#466763 }
.slide-note { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12px; color:#586875 }
.slide-note button { cursor:pointer; color:#a33329; font-weight:600; padding:4px }
@media(max-width:520px){.slide-drop{flex-direction:column;text-align:center;gap:8px;padding:16px}.slide-info{max-width:100%}}
</style>
