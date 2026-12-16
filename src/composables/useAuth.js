import { ref } from 'vue'
import { request, setSession } from './useGithubApi'
const isAuthenticated = ref(false)
const authError = ref('')
const key = 'meeting_session_v3'
function logout() {
  sessionStorage.removeItem(key)
  setSession('')
  isAuthenticated.value = false
}
function restoreSession() {
  sessionStorage.removeItem('group_meeting_token')
  sessionStorage.removeItem('group_meeting_auth')
  const value = sessionStorage.getItem(key)
  if (!value || !(Number(value.split('.')[0]) > Date.now())) return logout()
  setSession(value)
  isAuthenticated.value = true
  return true
}
async function login(password) {
  authError.value = ''
  try {
    const {session} = await request('/login',{password})
    if (!session) throw new Error('Missing session')
    sessionStorage.setItem(key,session)
    restoreSession()
    return isAuthenticated.value
  } catch (e) {
    logout()
    authError.value = e.status === 401 ? 'Incorrect password.' : e.status === 429 ? 'Too many attempts. Try again in a minute.' : 'Cannot reach the login service. '+e.message
    return false
  }
}
export function useAuth() { return { isAuthenticated, authError, login, logout, restoreSession } }
