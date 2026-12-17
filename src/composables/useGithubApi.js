const REPO_OWNER = 'C4G-HKUST'
const REPO_NAME = 'group-meeting-scheduler'
const BRANCH = 'main'
const SLIDES_DIR = 'slides'
const base = 'https://c4g-meeting-api.pages.dev'
let session = ''
export const getSession = () => session
export function setSession(value) { session = value }
export async function request(path, body = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (session && path !== '/login') headers.Authorization = 'Bearer ' + session
  const response = await fetch(base + path, { method: 'POST', headers, redirect: 'error',
    credentials: 'omit', body: JSON.stringify(body), signal: AbortSignal.timeout(60000) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = response.status === 409 ? 'Schedule changed or file already exists.' :
      response.status === 401 ? 'Sign in again.' : response.status === 413 ? 'File too large.' :
      result.github ? 'GitHub HTTP ' + result.github : 'Worker HTTP ' + response.status
    throw Object.assign(new Error(message), {status:response.status, github:result.github})
  }
  return result
}
export async function readSchedule() {
  if (session) return request('/read')
  // Prefer the same Contents API as the Worker. Raw CDN responses can lag behind main.
  const path = 'data/schedule.json'
  const url = 'https://api.github.com/repos/' + REPO_OWNER + '/' + REPO_NAME + '/contents/' + path
  try {
    const response = await fetch(url + '?ref=' + BRANCH + '&t=' + Date.now(), {
      headers: { Accept: 'application/vnd.github.raw+json' },
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(5000),
    })
    if (response.ok) {
      const data = await response.json()
      if (Array.isArray(data.rotation)) return { data, sha: null }
    }
  } catch {
    // Public API unavailable or rate limited. Fall back to the public file.
  }
  const response = await fetch(getDownloadUrl(path) + '?t=' + Date.now(), {
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Schedule unavailable')
  return { data: await response.json(), sha: null, fromCDN: true }
}
export async function writeSchedule(data,sha) {
  if (!session || !sha) throw new Error('Reload before editing.')
  return (await request('/save',{data,sha})).sha
}
export async function uploadFile(filename,content) {
  if (!session) throw new Error('Sign in again.')
  return request('/slides',{filename,content})
}
export function getDownloadUrl(filepath) {
  return `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${BRANCH}/${filepath}`
}

/**
 * List files in the slides directory (public)
 */
export async function listSlides() {
  const url = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${SLIDES_DIR}`
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github.v3+json' },
  })
  if (!response.ok) return []
  const data = await response.json()
  return data.filter(f => f.type === 'file' && f.name !== '.gitkeep')
}

export { REPO_OWNER, REPO_NAME }
