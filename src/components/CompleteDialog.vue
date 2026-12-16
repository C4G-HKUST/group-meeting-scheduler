<script setup>
import { ref, watch } from 'vue'
import { uploadFile } from '../composables/useGithubApi'
import { formatDate } from '../utils/dateUtils'

const props = defineProps({
  attachDate: { type: String, default: '' },
  show: { type: Boolean, default: false },
  currentName: { type: String, default: '' },
  isLive: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['confirm', 'close'])

const title = ref('')
const note = ref('')
const file = ref(null)
const error = ref('')
const uploading = ref(false)
const consent = ref(false)
const phase = ref('')
const fileInput = ref(null)

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      consent.value = false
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
  consent.value = false
  file.value = null
  if (fileInput.value) fileInput.value.value = ''
}
function onSelect(event) {
  const picked = event.target.files?.[0]
  error.value = ''
  consent.value = false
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
  const name = props.currentName.replace(/[^a-z0-9_-]+/gi, '-').slice(0,60).toLowerCase() || 'speaker'
  const date = props.attachDate || formatDate(new Date())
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
  if (props.busy || uploading.value || !props.isLive || (file.value && !consent.value) || (!file.value && (props.attachDate || error.value))) return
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
  emit('confirm', { title: title.value, note: note.value, files })
}

function close() {
  if (!props.busy && !uploading.value) emit('close')
}
</script>

<template>
  <div v-if="show" class="overlay" @click.self="close" @keydown.esc="close">
    <div class="dialog" role="dialog" aria-modal="true" :aria-label="attachDate ? 'Add slides' : 'Finish this presentation'" style="max-height:90vh;overflow:auto">
      <div class="dialog-head">
        <h2>{{ attachDate ? 'Add slides' : 'Finish & advance' }}</h2>
        <button class="icon-btn" type="button" aria-label="Close" @click="close">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <p v-if="attachDate" class="dialog-desc">{{ currentName }} · {{ attachDate }}<br>Existing files stay available. The queue will not advance.</p>
      <p v-else class="dialog-desc">
        Record <strong>{{ currentName }}</strong>'s talk and move the queue to the next person. All fields are optional.
      </p>

      <form @submit.prevent="submit">
        <div v-if="!attachDate" class="field-group">
          <label class="field-label" for="talk-title">Talk title (optional)</label>
          <input id="talk-title" v-model="title" class="input" type="text" placeholder="Paper or talk title" autocomplete="off" />
        </div>

        <div v-if="!attachDate" class="field-group">
          <label class="field-label" for="talk-note">Note (optional)</label>
          <input id="talk-note" v-model="note" class="input" type="text" placeholder="Anything worth recording in the log" autocomplete="off" />
        </div>

        <div v-if="isLive" class="field-group">
          <label class="field-label" for="talk-file">{{ attachDate ? 'Slides' : 'Slides (optional)' }}</label>
          <p class="hint">PPT, PPTX, PDF or Keynote · Up to 25 MiB per file</p>
          <input id="talk-file" ref="fileInput" type="file" :disabled="busy || uploading" accept=".pdf,.ppt,.pptx,.key" @change="onSelect" />
          <div v-if="file" style="overflow-wrap:anywhere">
            <strong>{{ file.name }}</strong> · {{ (file.size / 1048576).toFixed(2) }} MiB
            <button class="btn btn-ghost btn-sm" type="button" :disabled="busy || uploading" @click="clearFile">Remove</button>
            <label style="display:block;margin-top:8px"><input type="checkbox" v-model="consent" :disabled="busy || uploading" required /> I can share this file publicly on GitHub. Undo will not remove it.</label>
          </div>
        </div>
        <p v-if="error" class="dialog-error" role="alert">{{ error }}
          <button v-if="!file" class="btn btn-ghost btn-sm" type="button" @click="clearFile">Clear selection</button>
        </p>
        <div class="dialog-actions">
          <button class="btn btn-outline" type="button" :disabled="busy || uploading" @click="close">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="busy || uploading || !isLive || (file ? !consent : !!attachDate || !!error)">
            {{ uploading ? phase : busy ? 'Saving…' : attachDate ? 'Add slides' : 'Finish & advance' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
