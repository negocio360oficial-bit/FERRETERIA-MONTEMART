// Grabación de videos de capacitación con la aplicación real contra el backend local
// (PostgreSQL + PostgREST). Mismo aislamiento que las pruebas E2E: el sitio es
// http://app.local, la API http://e2e.local y cualquier otro origen se bloquea.
// Produce video nítido (capturas CDP), cursor visible, voz (Piper) y subtítulos.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { extname, join } from 'node:path'
import { createRequire } from 'node:module'
import { sign } from '../jwt.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.env.E2E_OUT
const SITE = join(OUT, 'site')
const API = `http://127.0.0.1:${process.env.PGRST_PORT ?? 3555}`
const VOICE = process.env.PIPER_VOICE
export const PASSWORD = 'Demo-MonteMart-2026'
// Contraseñas asignadas durante la grabación (alta de usuarios y cambios del administrador).
const passwords = new Map()
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
export const sql = (q) => execFileSync('psql', ['-At', '-d', process.env.E2E_DB ?? 'erp_e2e', '-c', q], { encoding: 'utf8' }).trim()
const users = () => Object.fromEntries(sql("select email || '|' || id || '|' || coalesce(raw_user_meta_data->>'full_name','') from auth.users").split('\n').filter(Boolean).map((l) => { const [e, id, n] = l.split('|'); return [e, { id, name: n }] }))

function session(email) {
  const u = users()[email]
  const token = sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email })
  const now = Math.floor(Date.now() / 1000)
  return {
    access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: `r.${email}`,
    user: { id: u.id, aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email' }, user_metadata: { full_name: u.name }, created_at: new Date().toISOString() },
  }
}

const CURSOR = () => {
  const add = () => {
    if (document.getElementById('__cur')) return
    const c = document.createElement('div')
    c.id = '__cur'
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 L4 20 L9 15.5 L12.5 23 L15.5 21.6 L12 14.3 L19 14.3 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    Object.assign(c.style, { position: 'fixed', left: '-40px', top: '-40px', zIndex: 2147483647, pointerEvents: 'none', transition: 'none', filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.4))' })
    document.documentElement.appendChild(c)
    const ring = document.createElement('div')
    ring.id = '__ring'
    Object.assign(ring.style, { position: 'fixed', width: '34px', height: '34px', marginLeft: '-17px', marginTop: '-17px', borderRadius: '50%', border: '3px solid #f59e0b', opacity: 0, zIndex: 2147483646, pointerEvents: 'none', transition: 'opacity .35s, transform .35s', transform: 'scale(.4)' })
    document.documentElement.appendChild(ring)
    const box = document.createElement('div')
    box.id = '__hl'
    Object.assign(box.style, { position: 'fixed', border: '3px solid #f59e0b', borderRadius: '10px', boxShadow: '0 0 0 4000px rgba(15,23,42,.18)', opacity: 0, zIndex: 2147483645, pointerEvents: 'none', transition: 'opacity .3s' })
    document.documentElement.appendChild(box)
  }
  document.addEventListener('mousemove', (e) => { add(); const c = document.getElementById('__cur'); c.style.left = e.clientX - 3 + 'px'; c.style.top = e.clientY - 2 + 'px' }, true)
  document.addEventListener('mousedown', (e) => { add(); const r = document.getElementById('__ring'); r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; r.style.transition = 'none'; r.style.opacity = 1; r.style.transform = 'scale(.4)'; requestAnimationFrame(() => { r.style.transition = 'opacity .45s, transform .45s'; r.style.opacity = 0; r.style.transform = 'scale(1.4)' }) }, true)
  window.__hl = (rect) => { add(); const b = document.getElementById('__hl'); if (!rect) { b.style.opacity = 0; return } Object.assign(b.style, { left: rect.x - 6 + 'px', top: rect.y - 6 + 'px', width: rect.width + 12 + 'px', height: rect.height + 12 + 'px', opacity: 1 }) }
  window.print = () => {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const wavInfo = (buf) => ({ rate: buf.readUInt32LE(24), data: buf.subarray(buf.indexOf('data') + 8) })

/** Divide un texto largo en partes de hasta dos líneas, repartiendo el tiempo de la voz según su largo. */
export function subtitulos(texto, at, dur, end, max = 150) {
  const partes = []
  for (const frase of texto.split(/(?<=[.:;?!])\s+/)) {
    const ult = partes.at(-1)
    if (ult && (ult + ' ' + frase).length <= max) partes[partes.length - 1] = ult + ' ' + frase
    else if (frase.length <= max) partes.push(frase)
    else { let cur = ''; for (const w of frase.split(/(?<=,)\s+/)) { if (cur && (cur + ' ' + w).length > max) { partes.push(cur); cur = w } else cur = cur ? cur + ' ' + w : w } partes.push(cur) }
  }
  const total = partes.reduce((a, p) => a + p.length, 0)
  let t = at
  return partes.map((p, i) => { const a = t; t = i === partes.length - 1 ? end : at + dur * (partes.slice(0, i + 1).reduce((x, q) => x + q.length, 0) / total); return [a, t, p] })
}

export async function grabar({ nombre, titulo, pasos, viewport = { width: 1280, height: 640 } }) {
  const dir = join(OUT, nombre)
  await mkdir(join(dir, 'frames'), { recursive: true })
  await mkdir(join(dir, 'voz'), { recursive: true })

  // 1. Voz de cada paso (antes de grabar, para conocer su duración).
  const DRY = !!process.env.DRY
  const clips = []
  for (const [i, p] of pasos.entries()) {
    if (DRY) { clips.push({ rate: 22050, data: Buffer.alloc(0), dur: 0.2 }); continue }
    const f = join(dir, 'voz', `${String(i).padStart(3, '0')}.wav`)
    execFileSync('python3', ['-m', 'piper', '-m', VOICE, '-f', f, '--length-scale', '1.05', '--sentence-silence', '0.25'], { input: p.voz })
    const w = wavInfo(await readFile(f))
    clips.push({ ...w, dur: w.data.length / 2 / w.rate })
  }
  console.log(`${nombre}: ${pasos.length} pasos, ${clips.reduce((a, c) => a + c.dur, 0).toFixed(0)} s de voz`)

  // 2. Navegador con el backend local.
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1.5, locale: 'es-NI', timezoneId: 'America/Managua' })
  const blocked = []
  const net = { cut: false } // simula la caída del internet (el sitio sigue abriendo, el servidor no responde)
  await ctx.route('**/*', (route) => handle(route).catch((e) => { if (!/disposed|closed/i.test(String(e?.message))) console.log('error del servidor de pruebas:', e?.message) }))
  async function handle(route) {
    const req = route.request()
    const url = new URL(req.url())
    if (url.host === 'app.local') {
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      try { return await route.fulfill({ body: await readFile(join(SITE, path)), contentType: TYPES[extname(path)] ?? 'application/octet-stream' }) }
      catch { return route.fulfill({ status: 404, body: 'no encontrado' }) }
    }
    if (url.host === 'e2e.local') {
      if (net.cut) return route.abort('internetdisconnected')
      if (url.pathname.startsWith('/rest/v1/')) {
        const headers = { ...req.headers() }
        delete headers.host
        return route.fulfill({ response: await route.fetch({ url: API + url.pathname.slice('/rest/v1'.length) + url.search, headers }) })
      }
      if (url.pathname === '/auth/v1/token') {
        const grant = url.searchParams.get('grant_type')
        const body = req.postDataJSON() ?? {}
        const email = grant === 'refresh_token' ? String(body.refresh_token).slice(2) : String(body.email)
        if (!users()[email] || (grant === 'password' && body.password !== (passwords.get(email) ?? PASSWORD))) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials' }) })
        }
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(session(email)) })
      }
      if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
      if (url.pathname === '/auth/v1/user') {
        const t = (req.headers().authorization ?? '').split('.')[1]
        const email = t ? JSON.parse(Buffer.from(t, 'base64url').toString()).email : null
        return email && users()[email] ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(session(email).user) }) : route.fulfill({ status: 401, body: '{}' })
      }
      // Función admin-users: crea la cuenta (Auth simulado) y la agrega con la RPC real
      // add_member usando el token de quien la llama (mismas comprobaciones de permisos).
      if (url.pathname === '/functions/v1/admin-users') {
        const b = req.postDataJSON()
        const authz = { authorization: req.headers().authorization, 'content-type': 'application/json' }
        if (b.action === 'set_password') {
          const res = await route.fetch({ url: `${API}/rpc/authorize_password_change`, method: 'POST', headers: authz, postData: JSON.stringify({ p_member_id: b.member_id }) })
          const r = await res.json().catch(() => null)
          if (r?.ok) passwords.set(sql(`select email from auth.users where id = '${r.user_id}'`), b.password)
          return route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(r?.ok ? { ok: true } : r) })
        }
        const email = String(b.email).trim().toLowerCase()
        if (users()[email] && email.endsWith('@usuarios.montemart.invalid')) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, message: 'Ese nombre de usuario ya está en uso; elija otro' }) })
        }
        if (b.password) passwords.set(email, b.password)
        if (!users()[email]) sql(`insert into auth.users(id, email, raw_user_meta_data) values (gen_random_uuid(), '${email.replace(/'/g, "''")}', jsonb_build_object('full_name', '${String(b.full_name).replace(/'/g, "''")}'))`)
        const res = await route.fetch({
          url: `${API}/rpc/add_member`, method: 'POST',
          headers: { authorization: req.headers().authorization, 'content-type': 'application/json' },
          postData: JSON.stringify({ p_company: b.company_id, p_user: users()[email].id, p_role_id: b.role_id, p_all_branches: b.all_branches, p_branch_ids: b.all_branches ? null : b.branch_ids }),
        })
        return route.fulfill({ response: res })
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"no disponible en la demostración"}' })
    }
    blocked.push(req.url())
    return route.abort()
  }
  await ctx.addInitScript(CURSOR)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('ERROR JS:', e.message))

  // 3. Captura de pantalla continua (CDP) con la hora de llegada de cada cuadro.
  const frames = []
  const cdp = await ctx.newCDPSession(page)
  cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
    frames.push({ t: Date.now(), data })
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await page.goto('http://app.local/index.html#/login')
  await page.waitForLoadState('networkidle')
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: viewport.width * 1.5, maxHeight: viewport.height * 1.5, everyNthFrame: 1 })
  const t0 = Date.now()

  // Herramientas para los guiones.
  const ui = {
    page, sql, PASSWORD,
    internet(on) { net.cut = !on },
    async move(loc) {
      await loc.first().scrollIntoViewIfNeeded().catch(() => {})
      const b = await loc.first().boundingBox()
      if (!b) return
      await page.mouse.move(b.x + Math.min(b.width / 2, 60), b.y + b.height / 2, { steps: 18 })
      await sleep(150)
    },
    async click(loc) { loc = loc.first(); await loc.waitFor(); await ui.move(loc); await loc.click(); await sleep(450) },
    async type(loc, text, { clear = true } = {}) {
      loc = loc.first(); await loc.waitFor(); await ui.move(loc); await loc.click()
      if (clear) await loc.fill('')
      await loc.pressSequentially(String(text), { delay: 55 }); await sleep(250)
    },
    async select(loc, label) { loc = loc.first(); await ui.move(loc); await loc.selectOption({ label }).catch(async () => { const v = await loc.locator('option', { hasText: label }).first().getAttribute('value'); await loc.selectOption(v) }); await sleep(400) },
    async check(loc, on = true) { loc = loc.first(); await ui.move(loc); if ((await loc.isChecked()) !== on) await loc.click(); await sleep(350) },
    async highlight(loc, ms = 1800) {
      loc = loc.first(); await loc.waitFor({ timeout: 8000 }); await loc.scrollIntoViewIfNeeded().catch(() => {})
      const b = await loc.boundingBox(); if (!b) return
      await page.evaluate((r) => window.__hl(r), b); await sleep(ms); await page.evaluate(() => window.__hl(null)); await sleep(200)
    },
    async go(hash) { await page.evaluate((h) => { location.hash = h }, hash); await page.waitForLoadState('networkidle'); await sleep(600) },
    async scroll(dy) { await page.mouse.wheel(0, dy); await sleep(700) },
    sleep,
  }

  const marks = []
  try {
    for (const [i, p] of pasos.entries()) {
      const start = Date.now()
      marks.push({ at: (start - t0) / 1000, dur: clips[i].dur, texto: p.texto ?? p.voz })
      await Promise.all([
        (async () => { if (p.accion) await p.accion(ui) })(),
        sleep(clips[i].dur * 1000 + 350),
      ]).catch(async (e) => { await page.screenshot({ path: join(dir, `fallo-${i}.png`) }); if (process.env.DEBUG_FALLO) console.log("DOM:", await page.evaluate(() => [location.hash, document.querySelectorAll("*").length, [...document.querySelectorAll("h1,h2,h3")].map(e=>e.textContent+":"+e.checkVisibility()).join("|")])); throw new Error(`Paso ${i} («${p.voz.slice(0, 50)}»): ${e.message}`) })
      if (DRY) await page.screenshot({ path: join(dir, `paso-${String(i).padStart(3, '0')}.png`) })
      await sleep(p.pausa ?? 250)
    }
    await sleep(1500)
  } finally {
    await cdp.send('Page.stopScreencast').catch(() => {})
    await browser.close()
  }
  if (blocked.length) throw new Error(`Se intentó salir a otros servidores: ${blocked.join(', ')}`)
  const tEnd = Date.now()
  if (DRY) { console.log(`Ensayo correcto (${pasos.length} pasos), capturas en ${dir}`); return null }

  // 4. Cuadros -> video de 30 fps.
  const lines = []
  for (const [i, f] of frames.entries()) {
    const name = `${String(i).padStart(6, '0')}.jpg`
    await writeFile(join(dir, 'frames', name), Buffer.from(f.data, 'base64'))
    const next = i + 1 < frames.length ? frames[i + 1].t : tEnd
    const from = Math.max(f.t, t0)
    if (next <= t0) continue
    lines.push(`file 'frames/${name}'`, `duration ${((next - from) / 1000).toFixed(3)}`)
  }
  lines.push(lines.at(-2))
  await writeFile(join(dir, 'frames.txt'), lines.join('\n'))

  // 5. Pista de voz: cada clip en su momento.
  const rate = clips[0].rate
  const total = Math.ceil(((tEnd - t0) / 1000 + 1) * rate)
  const pcm = Buffer.alloc(total * 2)
  marks.forEach((m, i) => { clips[i].data.copy(pcm, Math.floor(m.at * rate) * 2) })
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40)
  await writeFile(join(dir, 'voz.wav'), Buffer.concat([head, pcm]))

  // 6. Subtítulos (ASS) en una franja inferior propia, sin tapar la pantalla.
  const W = viewport.width * 1.5, H = viewport.height * 1.5, BAR = 1080 - H
  const ts = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = (s % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${x}` }
  const ass = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, 'PlayResY: 1080', 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Sub,Inter,${Math.round(BAR * 0.27)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,90,90,${Math.round(BAR * 0.18)},1`,
    `Style: Tit,Inter,30,&H0000C8FF,&H0000C8FF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,7,40,40,${H + 10},1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,${ts(0)},${ts((tEnd - t0) / 1000 + 1)},Tit,,0,0,0,,${titulo}`,
    ...marks.flatMap((m, i) => {
      const end = i + 1 < marks.length ? Math.min(marks[i + 1].at, m.at + m.dur + 1.5) : m.at + m.dur + 1.5
      return subtitulos(m.texto, m.at, m.dur, end).map(([a, b, t]) => `Dialogue: 0,${ts(a)},${ts(b)},Sub,,0,0,0,,${t}`)
    }),
  ]
  await writeFile(join(dir, 'subs.ass'), ass.join('\n'))
  const mp4 = join(process.env.VIDEO_OUT ?? OUT, `${nombre}.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'frames.txt'), '-i', join(dir, 'voz.wav'),
    '-vf', `scale=${W}:${H}:flags=lanczos,fps=30,pad=${W}:1080:0:0:0x0f172a,subtitles=${join(dir, 'subs.ass')}:fontsdir=/usr/share/fonts/opentype/inter`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', mp4], { cwd: dir })
  console.log(`Video listo: ${mp4} (${((tEnd - t0) / 60000).toFixed(1)} min)`)
  return mp4
}
