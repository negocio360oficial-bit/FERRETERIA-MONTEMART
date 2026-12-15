// Programa de Windows de Ferretería MonteMart.
// Abre el sistema web oficial en su propia ventana. El sistema guarda sus archivos en
// este equipo (service worker), así que también abre y vende sin internet después de
// haberse abierto una vez con conexión. Este programa no guarda credenciales ni datos
// de negocio por su cuenta: la base de datos oficial sigue siendo la nube.
const { app, BrowserWindow, shell, session } = require('electron')
const path = require('node:path')

const SITE = 'https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/'
const ORIGIN = new URL(SITE).origin
const BASE_PATH = new URL(SITE).pathname

if (!app.requestSingleInstanceLock()) app.quit()

let win = null
const isSystemUrl = (u) => { try { const x = new URL(u); return x.origin === ORIGIN && x.pathname.startsWith(BASE_PATH) } catch { return false } }

function createWindow() {
  win = new BrowserWindow({
    width: 1366, height: 860, minWidth: 1000, minHeight: 640, show: false,
    title: 'Ferretería MonteMart', backgroundColor: '#e2e8f0', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  })
  win.removeMenu()
  win.once('ready-to-show', () => { win.maximize(); win.show() })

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
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3 /* cancelado */ || !isSystemUrl(url)) return
    void win.loadFile(path.join(__dirname, 'offline.html'), { query: { site: SITE } })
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

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })

app.whenReady().then(() => {
  // La página reconoce el programa (para no ofrecer descargarlo otra vez).
  session.defaultSession.setUserAgent(`${session.defaultSession.getUserAgent()} MonteMartEscritorio/${app.getVersion()}`)
  // El sistema no necesita cámara, micrófono, ubicación ni notificaciones.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'))
  createWindow()
})
app.on('window-all-closed', () => app.quit())
