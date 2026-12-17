import { ref, computed } from 'vue'
import seed from '../../data/schedule.json'
import { request, readSchedule, writeSchedule, getSession } from './useGithubApi'
import { normalizeSchedule } from '../utils/migrate'
import {
  normalizeIndex,
  advanceIndex,
  memberIdAt,
  memberName,
  buildQueue,
} from '../utils/rotation'
import { formatDate } from '../utils/dateUtils'

/**
 * Single source of truth for the rotation.
 *
 * Two modes:
 * - preview: read-only repository view.
 *  - live (after login): every action is written straight back to the repo via
 *    the GitHub API. No "remember to click Save" step, no stale pending edits.
 */

const LOCAL_KEY = 'group-meeting-rotation-v2'

const data = ref(null)
const sha = ref(null)
const loading = ref(false)
const loadError = ref('')
const saving = ref(false)
const saveStatus = ref('idle') // idle | saving | saved | failed
const saveError = ref('')
const mode = ref('preview') // preview | live
const lastSnapshot = ref(null)
const lastSyncedAt = ref(null)

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function writeLocal(value) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(value))
  } catch {
    // Storage can be unavailable (private mode). In-memory state still works.
  }
}

function uid() {
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

/** Always read the shared schedule. A bundled fallback is read-only. */
let requestId = 0
async function load() {
  const id = ++requestId
  const client = getSession()
  loading.value = true
  loadError.value = saveError.value = ''
  saveStatus.value = 'idle'
  lastSyncedAt.value = null
  mode.value = 'preview'
  sha.value = null
  let timer
  try {
    const remote = await Promise.race([
      readSchedule().catch(async error => {
        if (error.status && error.status < 500) throw error
        await new Promise(resolve => setTimeout(resolve, 800))
        if (id === requestId) return readSchedule()
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), 20000)
      }),
    ])
    if (id !== requestId) return
    if (client && !remote.sha) throw new Error('missing revision')
    // A delayed CDN response should not replace a newer deployed snapshot.
    const stale = remote.fromCDN && Date.parse(remote.data?.state?.updatedAt) < Date.parse(seed.state?.updatedAt)
    data.value = normalizeSchedule(stale ? seed : remote.data)
    sha.value = remote.sha
    if (getSession() && remote.sha) mode.value = 'live'
    lastSyncedAt.value = new Date().toISOString()
  } catch (error) {
    if (id !== requestId) return
    if (!data.value) data.value = normalizeSchedule(seed)
    const reason = error.github ? 'GitHub HTTP ' + error.github + '. Contact the administrator.' : error.status === 401 ? 'Session expired. Sign out and sign in again.'
      : error.status === 403 ? 'GitHub denied access (403). Check permissions or rate limits.'
      : error.status ? 'GitHub returned HTTP ' + error.status + '.'
      : error.message === 'timeout' ? 'GitHub timed out.'
      : error instanceof SyntaxError ? 'Invalid schedule JSON.' : 'Could not load the GitHub schedule.'
    loadError.value = (client ? 'Signed in. ' : '') + reason + ' Read only until reconnected. Data may be outdated.'
  } finally {
    clearTimeout(timer)
    if (id === requestId) loading.value = false
  }
}

/** Persist one action. Conflicts require a fresh read; preview mode is read-only. */
async function persist(message) {
  saveError.value = ''
  if (mode.value !== 'live' || saving.value) return false

  saving.value = true
  saveStatus.value = 'saving'
  try {
    sha.value = await writeSchedule(clone(data.value), sha.value)
    saveStatus.value = 'saved'
    lastSyncedAt.value = new Date().toISOString()
    return true
  } catch (e) {
    saveStatus.value = 'failed'
    saveError.value = e.status === 409 ? 'Another update was saved. Reload in Manage before reapplying this change.' : e.message + ' Change not synced. Retry or sign in again.'
    writeLocal(data.value)
    return false
  } finally {
    saving.value = false
  }
}

/** Apply a mutation, snapshot for undo, then persist immediately. */
async function mutate(fn, message) {
  if (!data.value || mode.value !== 'live' || saving.value) return false
  lastSnapshot.value = clone(data.value)
  fn(data.value)
  data.value.state.updatedAt = new Date().toISOString()
  data.value.state.updatedBy = 'group-admin'
  return persist(message)
}

function currentPosition(d) {
  return normalizeIndex(d.state.currentIndex, d.rotation.length)
}

function stepForward(d) {
  const step = advanceIndex(currentPosition(d), d.rotation.length)
  d.state.currentIndex = step.index
  if (step.wrapped) d.state.round += 1
}

/** Finish this presentation (optionally with title + slides) and move to the next person. */
async function removeSlide(id, file) {
  if (saving.value || mode.value !== 'live' || saveError.value || !sha.value) throw new Error('Reload the schedule before editing.')
  saving.value = true
  saveStatus.value = 'saving'
  try {
    const result = await request('/save', {action:'removeSlide', id, file, sha:sha.value})
    if (!result.data || !result.sha) throw new Error('Reload to check the attachment.')
    data.value = normalizeSchedule(result.data)
    sha.value = result.sha
    lastSnapshot.value = null
    saveStatus.value = 'saved'
    lastSyncedAt.value = new Date().toISOString()
  } catch (e) {
    saveStatus.value = 'idle'
    throw e
  } finally { saving.value = false }
}

// Archive edits never advance the live queue, even for past dates.
function saveTalk({ id, title, presenterId, presentedAt, note, files = [] }) {
  const model = data.value
  if (!model || saveError.value || !model.members.some(m => m.id === presenterId)) return false
  if (id && !model.presentations.some(p => p.id === id)) return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(presentedAt) || formatDate(new Date(presentedAt+'T12:00:00')) !== presentedAt) return false
  return mutate(d => {
    const talk = id ? d.presentations.find(p => p.id === id) : { id: uid(), files: [] }
    Object.assign(talk, {presenterId, presentedAt, title:title.trim(), note:note.trim(), files:[...new Set([...(talk.files || []), ...files])]})
    if (!id) d.presentations.push(talk)
    const event = d.history.find(h => h.id === talk.id && h.type === 'completed')
    if (event) Object.assign(event,{memberId:presenterId,title:talk.title,note:talk.note,files:[...talk.files],presentedAt})
    d.history.push({id:uid(), at:new Date().toISOString(), type:id?'talk_edit':'talk_add', talkId:talk.id, memberId:presenterId, title:talk.title, note:presentedAt, files:[]})
  }, id ? 'Edit presentation' : 'Record presentation')
}

function attachSlides(id, paths) {
  if (!paths.length || !data.value?.presentations.some(p => p.id === id)) return false
  return mutate(d => {
    const talk = d.presentations.find(p => p.id === id)
    talk.files = [...new Set([...(talk.files || []), ...paths])]
    const event = d.history.find(h => h.id === id && h.type === 'completed')
    if (event) event.files = [...talk.files]
  }, 'Attach slides without advancing rotation')
}

function complete({ title = '', files = [], note = '' } = {}) {
  if (isPaused.value) return Promise.resolve(false)
  return mutate((d) => {
    const index = currentPosition(d)
    const memberId = memberIdAt(d.rotation, index)
    const id = uid()
    d.presentations.push({
        id,
        presenterId: memberId,
        note: note.trim(),
        presentedAt: formatDate(new Date()),
        title: title.trim(),
        files,
      })
    d.history.push({
      id,
      at: new Date().toISOString(),
      type: 'completed',
      memberId,
      index,
      round: d.state.round,
      note: note.trim(),
      title: title.trim(),
      files,
    })
    stepForward(d)
  }, 'Complete presentation and advance rotation')
}

/** No meeting happened for this turn, still move the queue on by one. */
function skip(note = '') {
  if (isPaused.value) return Promise.resolve(false)
  return mutate((d) => {
    const index = currentPosition(d)
    d.history.push({
      id: uid(),
      at: new Date().toISOString(),
      type: 'skipped',
      memberId: memberIdAt(d.rotation, index),
      index,
      round: d.state.round,
      note: note.trim(),
    })
    stepForward(d)
  }, 'Skip current turn and advance rotation')
}

/** Pause freezes the pointer: the same person is up when meetings resume. */
function pause(reason = '') {
  if (isPaused.value) return Promise.resolve(false)
  return mutate((d) => {
    d.state.status = 'paused'
    d.state.pausedAt = new Date().toISOString()
    d.state.pauseReason = reason.trim()
    d.history.push({
      id: uid(),
      at: d.state.pausedAt,
      type: 'pause',
      memberId: memberIdAt(d.rotation, currentPosition(d)),
      index: currentPosition(d),
      round: d.state.round,
      note: reason.trim(),
    })
  }, 'Pause group meetings')
}

function resume() {
  if (!isPaused.value) return Promise.resolve(false)
  return mutate((d) => {
    d.state.status = 'active'
    d.state.pausedAt = null
    d.state.pauseReason = ''
    d.history.push({
      id: uid(),
      at: new Date().toISOString(),
      type: 'resume',
      memberId: memberIdAt(d.rotation, currentPosition(d)),
      index: currentPosition(d),
      round: d.state.round,
      note: '',
    })
  }, 'Resume group meetings')
}

/** Manually re-point the queue (useful after a long unrecorded break). */
function setCurrent(index) {
  const target = normalizeIndex(index, rotation.value.length)
  if (target === currentPosition(data.value)) return Promise.resolve(false)
  return mutate((d) => {
    d.state.currentIndex = target
    d.history.push({
      id: uid(),
      at: new Date().toISOString(),
      type: 'calibrate',
      memberId: memberIdAt(d.rotation, target),
      index: target,
      round: d.state.round,
      note: `Pointer set to ${memberName(d.members, memberIdAt(d.rotation, target))}.`,
    })
  }, 'Recalibrate rotation pointer')
}

/** Append-only: never reorders or removes existing members. */
function appendMember(name) {
  const trimmed = String(name || '').trim()
  if (!trimmed) return Promise.resolve(false)
  return mutate((d) => {
    const id = `member_${Date.now()}`
    d.members.push({ id, name: trimmed, email: '' })
    d.rotation.push(id)
    d.history.push({
      id: uid(),
      at: new Date().toISOString(),
      type: 'membership',
      memberId: id,
      index: d.rotation.length - 1,
      round: d.state.round,
      note: `${trimmed} appended to the end of the queue.`,
    })
  }, 'Append member to the end of the rotation')
}

function undo() {
  if (mode.value !== 'live' || saving.value || !lastSnapshot.value) return Promise.resolve(false)
  data.value = clone(lastSnapshot.value)
  lastSnapshot.value = null
  return persist('Undo last rotation action')
}

function retrySync() {
  return persist('Retry saving rotation state')
}

async function reloadFromRepo() {
  if (saving.value) return
  lastSnapshot.value = null
  await load()
}

const enterLiveMode = reloadFromRepo
async function leaveLiveMode() {
  // Signing out changes permissions, not the last confirmed schedule or selected month.
  const confirmed = mode.value === 'live' && !saveError.value && !saving.value && sha.value
  ++requestId
  mode.value = 'preview'
  sha.value = null
  lastSnapshot.value = null
  loading.value = false
  if (!confirmed) {
    data.value = null
    await load()
  } else {
    saveStatus.value = 'idle'
  }
}

// ---- derived state -------------------------------------------------------

const state = computed(() => data.value?.state || null)
const title = computed(() => data.value?.settings?.title || 'Group Meeting')
const rotation = computed(() => data.value?.rotation || [])
const members = computed(() => data.value?.members || [])
const history = computed(() => data.value?.history || [])
const isPaused = computed(() => state.value?.status === 'paused')
const currentIndex = computed(() => normalizeIndex(state.value?.currentIndex ?? 0, rotation.value.length))
const currentId = computed(() => memberIdAt(rotation.value, currentIndex.value))
const currentName = computed(() => memberName(members.value, currentId.value))
const nextId = computed(() => memberIdAt(rotation.value, advanceIndex(currentIndex.value, rotation.value.length).index))
const nextName = computed(() => memberName(members.value, nextId.value))
const total = computed(() => rotation.value.length)
const round = computed(() => state.value?.round || 1)
const queue = computed(() =>
  state.value ? buildQueue(members.value, rotation.value, state.value) : []
)
const activity = computed(() => [...history.value].reverse().slice(0, 8))
const presentations = computed(() => [...(data.value?.presentations || [])].reverse())
const canUndo = computed(() => Boolean(lastSnapshot.value))

export function useRotationState() {
  return {
    // data
    data, state, title, members, rotation, queue, activity, presentations,
    currentId, currentName, currentIndex, nextId, nextName, total, round,
    isPaused, canUndo,
    // runtime
    loading, loadError, saving, saveStatus, saveError, mode, lastSyncedAt,
    // lifecycle
    load, enterLiveMode, leaveLiveMode, reloadFromRepo, retrySync,
    // actions
    saveTalk, removeSlide, attachSlides, complete, skip, pause, resume, setCurrent, appendMember, undo,
  }
}
