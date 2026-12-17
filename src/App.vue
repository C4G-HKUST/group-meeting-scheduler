<script setup>
import { onMounted, ref, computed } from 'vue'
import SiteHeader from './components/SiteHeader.vue'
import StatusPanel from './components/StatusPanel.vue'
import RotationQueue from './components/RotationQueue.vue'
import ActivityPanel from './components/ActivityPanel.vue'
import ManagePanel from './components/ManagePanel.vue'
import CompleteDialog from './components/CompleteDialog.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import PasswordDialog from './components/PasswordDialog.vue'
import { useRotationState } from './composables/useRotationState'
import { useAuth } from './composables/useAuth'

const {
  title, members, queue, activity, presentations, state,
  currentName, nextName, currentIndex, total, round, isPaused, canUndo,
  loading, loadError, saving, saveStatus, saveError, mode, lastSyncedAt,
  load, enterLiveMode, leaveLiveMode, reloadFromRepo, retrySync,
  complete, skip, pause, resume, setCurrent, appendMember, undo,
} = useRotationState()

const { isAuthenticated, login, logout, restoreSession } = useAuth()

// The overview is intentionally minimal: status + queue only.
// Activity / members / sync live behind these tabs instead of stacking below.
const views = [
  { id: 'home', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'manage', label: 'Manage' },
]
const activeView = ref('home')

const activeDialog = ref('') // '' | complete | skip | pause | calibrate | login
const calibrateTarget = ref(null)
const toast = ref('')
let toastTimer = null

const isLive = computed(() => mode.value === 'live')
const position = computed(() => currentIndex.value + 1)

function setView(id) {
  activeView.value = id
  window.scrollTo(0, 0)
}

function flash(message) {
  toast.value = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 4500)
}

onMounted(async () => {
  restoreSession()
  await load()

})

const confirmConfig = computed(() => {
  if (activeDialog.value === 'skip') {
    return {
      title: 'Skip this turn?',
      description: `No presentation will be recorded for ${currentName.value}. The queue still moves to ${nextName.value}.`,
      confirmLabel: 'Skip & advance', tone: 'warn', showNote: true,
      noteLabel: 'Reason (optional)', notePlaceholder: 'e.g. cancelled session',
    }
  }
  if (activeDialog.value === 'pause') {
    return {
      title: 'Pause group meetings?',
      description: `The queue freezes immediately. ${currentName.value} stays up when meetings resume — nothing is skipped.`,
      confirmLabel: 'Pause meetings', tone: 'warn', showNote: true,
      noteLabel: 'Reason (optional)', notePlaceholder: 'e.g. conference week / holiday',
    }
  }
  if (activeDialog.value === 'calibrate' && calibrateTarget.value) {
    return {
      title: 'Set current presenter?',
      description: `Point the queue at ${calibrateTarget.value.name} (position ${calibrateTarget.value.position}). This will be recorded in the activity log.`,
      confirmLabel: 'Set current', tone: 'primary', showNote: false,
    }
  }
  return null
})

function openDialog(kind) {
  activeDialog.value = kind
}

function onQueueSelect(item) {
  if (item.isCurrent) return
  calibrateTarget.value = item
  activeDialog.value = 'calibrate'
}

async function onConfirm(note) {
  const kind = activeDialog.value
  activeDialog.value = ''
  if (kind === 'skip') {
    if (await skip(note)) flash('Turn skipped. The queue moved on by one.')
  } else if (kind === 'pause') {
    if (await pause(note)) flash('Meetings paused. The queue is frozen.')
  } else if (kind === 'calibrate' && calibrateTarget.value) {
    if (await setCurrent(calibrateTarget.value.index)) flash(`Current presenter set to ${calibrateTarget.value.name}.`)
    calibrateTarget.value = null
  }
}

async function onComplete({ title, note, files }) {
  activeDialog.value = ''
  if (await complete({ title, note, files })) flash('Presentation recorded. The queue advanced by one.')
}

async function onResume() {
  if (await resume()) flash(`Meetings resumed — ${currentName.value} is still up.`)
}

async function onUndo() {
  if (await undo()) flash('Last action undone.')
}

async function onAddMember(name) {
  if (await appendMember(name)) flash(`${name} appended to the end of the queue.`)
}

async function onLogin(password, callback) {
  const ok = await login(password)
  callback(ok)
  if (ok) {
    activeDialog.value = ''
    await enterLiveMode()
    if (!isLive.value) return
    flash('Signed in. Now showing the latest repository state.')
  }
}

async function onLogout() {
  logout()
  await leaveLiveMode()
  flash('Signed out. Showing a read-only preview.')
}

async function onReload() {
  await reloadFromRepo()
  if (!loadError.value) flash('Reloaded from the repository.')
}

async function onRetry() {
  if (await retrySync()) flash('Sync retried.')
}


</script>

<template>
  <div>
    <SiteHeader
      :title="title"
      :is-paused="isPaused"
      :is-live="isLive"
      :is-authenticated="isAuthenticated"
      @home="setView('home')"
      @login="openDialog('login')"
      @logout="onLogout"
    />

    <main class="container">
      <div class="page-head">
        <h1>Group meeting rotation</h1>
        <p>
          One queue, one pointer. See who is up, pause when meetings stop, and move on when a talk is done —
          no calendar of dates to maintain.
        </p>
      </div>

      <nav class="view-tabs" aria-label="Page sections">
        <button
          v-for="view in views"
          :key="view.id"
          type="button"
          class="view-tab"
          :class="{ active: activeView === view.id }"
          :aria-current="activeView === view.id ? 'page' : undefined"
          @click="setView(view.id)"
        >
          {{ view.label }}
        </button>
      </nav>

      <div v-if="loading" class="loading" role="status">
        <div class="spinner" aria-hidden="true"></div>
        Loading rotation state…
      </div>

      <template v-else-if="state">
        <div class="notices">
          <div v-if="toast" class="notice notice-success" role="status">{{ toast }}</div>
          <div v-if="saveError" class="notice notice-error" role="alert">
            <span>{{ saveError }}</span>
            <span class="notice-actions">
              <button class="btn btn-outline btn-sm" :disabled="saving" @click="onRetry">Retry sync</button>
            </span>
          </div>
          <div v-if="loadError" class="notice notice-error" role="alert">
            <span>{{ loadError }}</span>
            <button class="btn btn-outline btn-sm" @click="onReload">Retry connection</button>
          </div>
          <div v-if="saving || saveStatus === 'saved'" class="notice" role="status">
            {{ saving ? 'Syncing to GitHub…' : 'Synced to GitHub' }}
          </div>
          <div v-if="!isAuthenticated" class="notice notice-warn">
            <span>
              <strong>Read only.</strong> Sign in to edit the rotation.
            </span>
          </div>
        </div>

        <div class="view-body">
          <template v-if="activeView === 'home'">
            <StatusPanel
              :is-paused="isPaused"
              :current-name="currentName"
              :next-name="nextName"
              :position="position"
              :total="total"
              :round="round"
              :pause-reason="state.pauseReason"
              :paused-at="state.pausedAt"
              :can-undo="canUndo"
              :saving="saving || !isLive"
              @complete="openDialog('complete')"
              @skip="openDialog('skip')"
              @pause="openDialog('pause')"
              @resume="onResume"
              @undo="onUndo"
            />
            <RotationQueue :disabled="!isLive || saving" :queue="queue" :round="round" @select="onQueueSelect" />
          </template>

          <ActivityPanel
            v-else-if="activeView === 'activity'"
            :activity="activity"
            :presentations="presentations"
            :members="members"
          />

          <ManagePanel
            v-else
            :members="members"
            :mode="mode"
            :is-authenticated="isAuthenticated"
            :saving="saving"
            :save-status="saveStatus"
            :save-error="saveError"
            :last-synced-at="lastSyncedAt"
            @add-member="onAddMember"
            @reload="onReload"
            @retry="onRetry"
            @login="openDialog('login')"
          />
        </div>
      </template>

      <div v-else class="notice notice-error" role="alert">Rotation state could not be loaded.</div>
    </main>

    <footer v-if="activeView === 'manage'" class="site-footer">
      <div class="container footer-inner">
        <span>Data lives in <code>data/schedule.json</code> · deployed with GitHub Pages.</span>
        <a href="https://github.com/C4G-HKUST/group-meeting-scheduler" target="_blank" rel="noopener noreferrer">Repository</a>
      </div>
    </footer>

    <CompleteDialog
      :show="activeDialog === 'complete'"
      :current-name="currentName"
      :is-live="isLive"
      :busy="saving"
      @confirm="onComplete"
      @close="activeDialog = ''"
    />
    <ConfirmDialog
      :show="Boolean(confirmConfig)"
      v-bind="confirmConfig || {}"
      :busy="saving"
      @confirm="onConfirm"
      @close="activeDialog = ''"
    />
    <PasswordDialog :show="activeDialog === 'login'" @login="onLogin" @close="activeDialog = ''" />
  </div>
</template>
