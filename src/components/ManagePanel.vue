<script setup>
import { ref, computed } from 'vue'
import { formatDateTime } from '../utils/dateUtils'

const props = defineProps({
  members: { type: Array, default: () => [] },
  mode: { type: String, default: 'preview' },
  isAuthenticated: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  saveStatus: { type: String, default: 'idle' },
  saveError: { type: String, default: '' },
  lastSyncedAt: { type: String, default: null },
})
const emit = defineEmits(['add-member', 'reload', 'retry', 'login'])

const newName = ref('')
const isLive = computed(() => props.mode === 'live')

const statusText = computed(() => {
  if (props.saving) return 'Writing to GitHub…'
  if (props.saveStatus === 'failed') return 'Last write failed'
  if (props.saveStatus === 'saved') return 'All changes saved'
  return isLive.value ? 'Connected to repository' : 'Read-only preview'
})

function submit() {
  const name = newName.value.trim()
  if (!name) return
  emit('add-member', name)
  newName.value = ''
}
</script>

<template>
  <section id="manage" class="section" aria-labelledby="manage-heading">
    <div class="section-head">
      <div>
        <h2 id="manage-heading">Members &amp; sync</h2>
        <p>The roster order is fixed. New members are appended to the end; existing order never changes.</p>
      </div>
    </div>

    <div class="card manage-grid">
      <div>
        <p class="manage-title">Member roster · {{ members.length }}</p>
        <ol class="roster">
          <li v-for="(member, i) in members" :key="member.id">
            <span class="idx mono">{{ i + 1 }}</span>
            <span>{{ member.name }}</span>
          </li>
        </ol>

        <form v-if="isLive" class="field" @submit.prevent="submit">
          <label class="sr-only" for="new-member">New member name</label>
          <input
            id="new-member"
            v-model="newName"
            class="input"
            type="text"
            placeholder="New member name"
            autocomplete="off"
          />
          <button class="btn btn-outline" type="submit" :disabled="!newName.trim() || saving">Add to end</button>
        </form>
        <p class="hint">
          To remove or reorder members, edit <code>data/schedule.json</code> in the repository directly — this page deliberately keeps the existing order intact.
        </p>
      </div>

      <div>
        <p class="manage-title">Synchronisation</p>
        <dl class="kv">
          <dt>Mode</dt>
          <dd>{{ isLive ? 'Live — writes to GitHub' : 'Read only' }}</dd>
          <dt>Status</dt>
          <dd>{{ statusText }}</dd>
          <dt>Last sync</dt>
          <dd>{{ lastSyncedAt ? formatDateTime(lastSyncedAt) : '—' }}</dd>
        </dl>

        <div class="stack">
          <button v-if="!isAuthenticated" class="btn btn-primary btn-sm" @click="$emit('login')">Sign in to sync changes</button>
          <button v-if="saveStatus === 'failed'" class="btn btn-warn btn-sm" :disabled="saving" @click="$emit('retry')">Retry sync</button>
          <button class="btn btn-ghost btn-sm" :disabled="saving" @click="$emit('reload')">Reload from repository</button>
        </div>

        <p v-if="saveError" class="hint" style="color: var(--danger)">{{ saveError }}</p>
        <p v-else-if="!isAuthenticated" class="hint">
          Sign in with the shared group password to write changes back to the repository.
        </p>
        <p v-else class="hint">Each action is committed immediately — there is no separate Save step.</p>
      </div>
    </div>
  </section>
</template>
