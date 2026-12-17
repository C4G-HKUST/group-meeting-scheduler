// Cloudflare module Worker. Configure GH_TOKEN, GROUP_PASSWORD and SESSION_KEY as secrets.
// Prefer a managed LOGIN_LIMIT binding. Otherwise throttle per isolate.
const attempts = new Map()
function allow(ip) {
  const minute = Math.floor(Date.now()/60000)
  if (attempts.get(ip)?.minute !== minute) {
    if (attempts.size >= 2048) attempts.delete(attempts.keys().next().value)
    attempts.set(ip,{minute,count:0})
  }
  return ++attempts.get(ip).count <= 5
}
const origin = 'https://c4g-hkust.github.io'
const base = 'https://api.github.com/repos/C4G-HKUST/group-meeting-scheduler/contents/'
const schedule = 'data/schedule.json'
const bytes = s => new TextEncoder().encode(s)
const decode = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)))
function encode(s) {
  let out = ''
  for (const byte of bytes(s)) out += String.fromCharCode(byte)
  return btoa(out)
}
async function mac(key, value) {
  const k = await crypto.subtle.importKey('raw', bytes(key), {name:'HMAC',hash:'SHA-256'}, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes(value)))
}
function valid(d) {
  const a = d?.state
  return Array.isArray(d?.rotation) && d.rotation.length > 0 && Array.isArray(d.members) &&
    d.rotation.every(id => typeof id === 'string' && d.members.some(m => m?.id === id && typeof m.name === 'string')) &&
    new Set(d.rotation).size === d.rotation.length && ['active','paused'].includes(a?.status) &&
    Number.isInteger(a.currentIndex) && a.currentIndex >= 0 && a.currentIndex < d.rotation.length &&
    Number.isInteger(a.round) && a.round > 0 && Array.isArray(d.history) && Array.isArray(d.presentations)
}
export default {
  async fetch(req, env) {
    const headers = {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store'}
    const reply = (status, data = {}) => Response.json(data, {status,headers})
    if (req.headers.get('Origin') !== origin) return reply(403)
    if (req.method === 'OPTIONS') return new Response(null,{status:204,headers})
    const path = new URL(req.url).pathname
    if (req.method !== 'POST' || !['/login','/read','/save','/slides'].includes(path)) return reply(404)
    if (!env.GH_TOKEN || !env.GROUP_PASSWORD || !env.SESSION_KEY) return reply(503)
    try {
      const size = Number(req.headers.get('Content-Length'))
      if (size > (path === '/slides' ? 35000000 : path === '/save' ? 950000 : 4096)) return reply(413)
      const sign = async exp => btoa(String.fromCharCode(...await mac(env.SESSION_KEY,'session:'+exp)))
      if (path === '/login') {
        const key = req.headers.get('CF-Connecting-IP') || 'unknown'
        if (!(env.LOGIN_LIMIT ? (await env.LOGIN_LIMIT.limit({key})).success : allow(key))) return reply(429)
        const {password} = await req.json()
        if (typeof password !== 'string' || password.length > 512) return reply(400)
        const a = await mac(env.SESSION_KEY,'password:'+password)
        const b = await mac(env.SESSION_KEY,'password:'+env.GROUP_PASSWORD)
        if (!crypto.subtle.timingSafeEqual(a,b)) return reply(401)
        const exp = Date.now()+4*3600000
        return reply(200,{session:exp+'.'+await sign(exp)})
      }
      const token = req.headers.get('Authorization') || ''
      const exp = token.match(/^Bearer (\d{13})\./)?.[1]
      if (!exp || Number(exp)<=Date.now() || token !== 'Bearer '+exp+'.'+await sign(exp)) return reply(401)
      const github = (file,body) => fetch(base+file+(body?'':'?ref=main'), {
        method:body?'PUT':'GET', redirect:'manual',
        headers:{Authorization:'Bearer '+env.GH_TOKEN,'User-Agent':'C4G-Scheduler','Content-Type':'application/json','Cache-Control':'no-cache'},
        body:body?JSON.stringify({...body,branch:'main'}):undefined
      })
      const failure = r => reply([409,422].includes(r.status)?409:502,{github:r.status})
      if (path === '/slides') {
        const {filename,content} = await req.json()
        if (!/^[a-zA-Z0-9_-]{1,150}\.(pdf|pptx?|key)$/i.test(filename) || typeof content !== 'string' || !content.length || content.length>34952536 || !/^[a-zA-Z0-9+/]+=*$/.test(content)) return reply(400)
        const r = await github('slides/'+filename,{message:'Add meeting slides',content})
        return r.ok ? reply(201,{path:'slides/'+filename}) : failure(r)
      }
      const current = await github(schedule)
      if (!current.ok) return failure(current)
      const {sha,content} = await current.json()
      const data = JSON.parse(decode(content))
      if (path === '/read') return reply(200,{sha,data})
      const input = await req.json()
      if (input.sha !== sha) return reply(409)
      if (input.action === 'removeSlide') {
        const {id,file} = input
        const talk = data.presentations.find(p => p.id === id)
        if (typeof file !== 'string' || !/^slides\/[A-Za-z0-9_-]{1,150}\.(pptx?|pdf|key)$/i.test(file) || !talk?.files?.includes(file)) return reply(400)
        if (data.presentations.some(p => p !== talk && p.files?.includes(file))) return reply(409)
        const git = async (route,method='GET',body) => {
          const res = await fetch(base.replace(/contents\/$/,'')+route, {
            method,redirect:'manual',headers:{Authorization:'Bearer '+env.GH_TOKEN,'User-Agent':'C4G-Scheduler','Content-Type':'application/json','Cache-Control':'no-cache'},
            body:body ? JSON.stringify(body) : undefined
          })
          if (!res.ok) throw res
          return res.json()
        }
        try {
          // Pin the parent and compare the file revision again before committing.
          const head = await git('commits/main')
          const pinned = await git('contents/'+schedule+'?ref='+head.sha)
          if (pinned.sha !== sha) return reply(409)
          for (const record of [talk,...data.history]) {
            if (Array.isArray(record.files)) record.files = record.files.filter(f => f !== file)
          }
          data.state.updatedAt = new Date().toISOString()
          data.state.updatedBy = 'group-admin'
          const blob = await git('git/blobs','POST',{encoding:'utf-8',content:JSON.stringify(data,null,2)+'\n'})
          const tree = await git('git/trees','POST',{base_tree:head.commit.tree.sha,tree:[
            {path:schedule,mode:'100644',type:'blob',sha:blob.sha},
            {path:file,mode:'100644',type:'blob',sha:null}
          ]})
          const commit = await git('git/commits','POST',{message:'Remove presentation attachment',tree:tree.sha,parents:[head.sha]})
          await git('git/refs/heads/main','PATCH',{sha:commit.sha,force:false})
          return reply(200,{sha:blob.sha,data})
        } catch (e) { return e instanceof Response ? failure(e) : reply(502) }
      }
      if (!valid(input.data) || JSON.stringify(data.settings)!==JSON.stringify(input.data.settings)) return reply(400)
      const text = JSON.stringify(input.data,null,2)+'\n'
      if (bytes(text).length>950000) return reply(413)
      const r = await github(schedule,{message:'Update group meeting rotation',sha,content:encode(text)})
      return r.ok ? reply(200,{sha:(await r.json()).content.sha}) : failure(r)
    } catch { return reply(502) }
  }
}
