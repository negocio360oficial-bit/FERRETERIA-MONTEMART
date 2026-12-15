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

// El sistema son formularios y tablas: se dibuja sin la tarjeta de video. Evita pantallas
// en blanco por controladores de video viejos o con fallas (muy común en PC de caja).
app.disableHardwareAcceleration()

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
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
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
  // seguido se borra solo la copia de los archivos del sistema (nunca las ventas sin enviar).
  win.webContents.on('render-process-gone', async (_e, d) => {
    crashes++
    log(`la página se cerró: ${d.reason} (${d.exitCode}), vez ${crashes}`)
    if (!win || win.isDestroyed() || d.reason === 'clean-exit') return
    if (crashes >= 2) await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }).catch(() => {})
    if (crashes > 4) {
      await dialog.showMessageBox(win, { type: 'error', title: 'Ferretería MonteMart', message: 'El sistema no pudo abrirse. Cierre el programa y vuelva a abrirlo; si sigue igual, reinicie la computadora.' })
      return
    }
    setTimeout(() => { if (win && !win.isDestroyed()) void win.loadURL(SITE) }, 800)
  })
  win.webContents.on('did-finish-load', () => { if (isSystemUrl(win.webContents.getURL())) setTimeout(() => { crashes = 0 }, 30000) })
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

app.on('child-process-gone', (_e, d) => log(`proceso ${d.type} terminó: ${d.reason} (${d.exitCode})`))

app.whenReady().then(() => {
  log(`inicio versión ${app.getVersion()}`)
  // La página reconoce el programa (para no ofrecer descargarlo otra vez).
  session.defaultSession.setUserAgent(`${session.defaultSession.getUserAgent()} MonteMartEscritorio/${app.getVersion()}`)
  // El sistema no necesita cámara, micrófono, ubicación ni notificaciones.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'))
  createWindow()
  startUpdater({ site: SITE, log, getWindow: () => (win && !win.isDestroyed() ? win : null) })
})
app.on('window-all-closed', () => app.quit())
