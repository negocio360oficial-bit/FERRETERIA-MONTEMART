// Programa de Windows de Ferretería MonteMart.
// Abre el sistema web oficial en su propia ventana. El sistema guarda sus archivos en
// este equipo (service worker), así que también abre y vende sin internet después de
// haberse abierto una vez con conexión. Este programa no guarda credenciales ni datos
// de negocio por su cuenta: la base de datos oficial sigue siendo la nube.
const { app, BrowserWindow, dialog, shell, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { startUpdater } = require('./updater')

const SITE = 'https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/'
const ORIGIN = new URL(SITE).origin
const BASE_PATH = new URL(SITE).pathname

// Ventana tapada o minimizada: Windows avisa a Chromium que la ventana «no se ve» y éste
// suspende el dibujo; en algunas PC eso deja la página en blanco o la hace caerse. El sistema
// se dibuja siempre, como en el navegador Chrome.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')

// Tarjeta de video: se usa como Chrome. Solo si el proceso de video falla, el próximo inicio
// dibuja sin ella (archivo «sin-video» en la carpeta del programa).
const NO_GPU_FLAG = () => path.join(app.getPath('userData'), 'sin-video')
try { if (fs.existsSync(NO_GPU_FLAG())) app.disableHardwareAcceleration() } catch { /* sigue con la tarjeta */ }

if (!app.requestSingleInstanceLock()) app.quit()

let win = null
let crashes = 0
const isSystemUrl = (u) => { try { const x = new URL(u); return x.origin === ORIGIN && x.pathname.startsWith(BASE_PATH) } catch { return false } }

/** Registro para soporte técnico: %APPDATA%\Ferretería MonteMart\registro.txt */
function log(msg) {
  try {
    const f = path.join(app.getPath('userData'), 'registro.txt')
    if (fs.existsSync(f) && fs.statSync(f).size > 512 * 1024) fs.renameSync(f, f + '.anterior')
    fs.appendFileSync(f, `${new Date().toISOString()} ${msg}\n`)
  } catch { /* sin registro no se detiene el programa */ }
}

/** Reinicia el programa (con un límite de 2 reinicios cada 10 minutos para no entrar en un ciclo). */
function restartApp(why) {
  const f = path.join(app.getPath('userData'), 'reinicios.json')
  let times = []
  try { times = JSON.parse(fs.readFileSync(f, 'utf8')).filter((t) => Date.now() - t < 10 * 60_000) } catch { /* primero */ }
  if (times.length >= 2) {
    log(`no se reinicia otra vez (${why}): se usará sin tarjeta de video`)
    try { fs.writeFileSync(NO_GPU_FLAG(), '1') } catch { /* nada */ }
    void dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, { type: 'warning', title: 'Ferretería MonteMart',
      message: 'El sistema se está cerrando solo.', detail: 'Cierre el programa y vuelva a abrirlo. Si se repite, envíe a soporte el archivo registro.txt de la carpeta %APPDATA%\\Ferretería MonteMart. Las ventas guardadas no se pierden.' })
    return
  }
  times.push(Date.now())
  try { fs.writeFileSync(f, JSON.stringify(times)) } catch { /* nada */ }
  log(`reiniciando el programa: ${why}`)
  app.relaunch()
  app.exit(0)
}

function showWindow() {
  if (!win || win.isDestroyed()) return createWindow()
  if (!win.isVisible()) { win.show(); win.maximize() }
  if (win.isMinimized()) win.restore()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    width: 1366, height: 860, minWidth: 1000, minHeight: 640, show: false,
    title: 'Ferretería MonteMart', backgroundColor: '#e2e8f0', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  })
  win.removeMenu()
  win.once('ready-to-show', showWindow)
  // La ventana se muestra aunque la página tarde o no termine de dibujarse.
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible()) { log('ventana mostrada por tiempo'); showWindow() } }, 4000)
  win.on('closed', () => { win = null })

  // Solo el sistema se abre dentro del programa; cualquier otro enlace va al navegador.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (isSystemUrl(url) || url.startsWith('file:')) return
    e.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })

  // Sin internet y sin copia guardada todavía: pantalla con «Reintentar».
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3 /* cancelado */ || !isSystemUrl(url)) return
    log(`no cargó (${code} ${desc})`)
    void win.loadFile(path.join(__dirname, 'offline.html'), { query: { site: SITE } })
  })

  // Si la página se cae (pantalla en blanco), se vuelve a cargar sola. Al segundo fallo
  // seguido se borra solo la copia de los archivos del sistema (nunca las ventas sin enviar);
  // al tercero se reinicia el programa completo. Nunca se queda en un ciclo sin salida.
  win.webContents.on('render-process-gone', async (_e, d) => {
    crashes++
    log(`la página se cerró: ${d.reason} (${d.exitCode}), vez ${crashes}, visible=${win?.isVisible()} minimizada=${win?.isMinimized()} enfocada=${win?.isFocused()}`)
    if (!win || win.isDestroyed() || d.reason === 'clean-exit') return
    if (crashes >= 2) await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }).catch(() => {})
    if (crashes >= 3) return restartApp('la página se cayó 3 veces seguidas')
    setTimeout(() => { if (win && !win.isDestroyed()) void win.loadURL(SITE) }, 800)
  })
  win.webContents.on('did-finish-load', () => { if (isSystemUrl(win.webContents.getURL())) setTimeout(() => { crashes = 0 }, 60000) })
  win.on('unresponsive', async () => {
    log('la página no responde')
    const r = await dialog.showMessageBox(win, { type: 'warning', title: 'Ferretería MonteMart', buttons: ['Esperar', 'Recargar'], defaultId: 0,
      message: 'El sistema no responde.', detail: 'Puede esperar un momento o recargarlo. Las ventas guardadas no se pierden.' })
    if (r.response === 1 && win && !win.isDestroyed()) win.webContents.forcefullyCrashRenderer()
  })

  // Atajos: F5 recargar, F11 pantalla completa, Ctrl +/−/0 zoom.
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return
    const wc = win.webContents
    if (i.key === 'F5') { e.preventDefault(); wc.reload() }
    else if (i.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()) }
    else if (i.control && (i.key === '+' || i.key === '=')) { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() + 0.5) }
    else if (i.control && i.key === '-') { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() - 0.5) }
    else if (i.control && i.key === '0') { e.preventDefault(); wc.setZoomLevel(0) }
  })

  void win.loadURL(SITE)
}

// Si ya estaba abierto (aunque sin ventana visible), se muestra en lugar de no hacer nada.
app.on('second-instance', () => { log('segundo inicio: se muestra la ventana'); showWindow() })

let gpuCrashes = 0
app.on('child-process-gone', (_e, d) => {
  log(`proceso ${d.type} terminó: ${d.reason} (${d.exitCode})`)
  // Si falla la tarjeta de video, desde el próximo inicio se dibuja sin ella.
  if (d.type === 'GPU' && d.reason !== 'clean-exit' && ++gpuCrashes >= 2) {
    try { fs.writeFileSync(NO_GPU_FLAG(), '1'); log('la tarjeta de video falló: el próximo inicio dibuja sin ella') } catch { /* nada */ }
  }
})

app.whenReady().then(() => {
  log(`inicio versión ${app.getVersion()}${fs.existsSync(NO_GPU_FLAG()) ? ' (sin tarjeta de video)' : ''}`)
  // La página reconoce el programa (para no ofrecer descargarlo otra vez).
  session.defaultSession.setUserAgent(`${session.defaultSession.getUserAgent()} MonteMartEscritorio/${app.getVersion()}`)
  // El sistema no necesita cámara, micrófono, ubicación ni notificaciones.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'))
  createWindow()
  startUpdater({ site: SITE, log, getWindow: () => (win && !win.isDestroyed() ? win : null) })
})
app.on('window-all-closed', () => app.quit())
