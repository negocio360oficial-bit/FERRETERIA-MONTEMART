// Actualización automática del programa de Windows.
// Cada 6 horas (y al abrir) consulta descargas/escritorio.json en el sitio oficial. Si hay una
// versión más nueva, descarga el instalador, comprueba su huella SHA-256 y lo instala en
// silencio. Nunca interrumpe una venta: pregunta si instalar ahora o al cerrar el programa.
const { app, dialog, net } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

async function fetchBuffer(url) {
  const res = await net.fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

function startUpdater({ site, log, getWindow }) {
  if (process.platform !== 'win32' || !app.isPackaged) return
  const manifestUrl = new URL('descargas/escritorio.json', site).toString()
  let ready = null // { version, file }
  let busy = false
  let installOnQuit = false

  function install(relaunch) {
    if (!ready) return
    log(`instalando ${ready.version}${relaunch ? ' y reabriendo' : ' al cerrar'}`)
    const args = ['/S', ...(relaunch ? ['/RELANZAR'] : [])]
    spawn(ready.file, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  }

  async function check() {
    if (busy || ready) return
    busy = true
    try {
      const m = JSON.parse((await fetchBuffer(manifestUrl)).toString('utf8'))
      if (!m.version || !newer(m.version, app.getVersion())) return
      if (!/^[0-9a-f]{64}$/.test(m.sha256 ?? '')) throw new Error('aviso de versión sin huella válida')
      const url = new URL(m.file, manifestUrl)
      if (url.origin !== new URL(site).origin) throw new Error('el instalador no viene del sitio oficial')
      log(`versión nueva ${m.version}: descargando`)
      const data = await fetchBuffer(url.toString())
      const sum = crypto.createHash('sha256').update(data).digest('hex')
      if (sum !== m.sha256) throw new Error(`huella distinta (${sum})`)
      const file = path.join(app.getPath('temp'), `FerreteriaMonteMart-Setup-${m.version}.exe`)
      fs.writeFileSync(file, data)
      ready = { version: m.version, file }
      log(`versión ${m.version} lista para instalar`)
      const win = getWindow()
      const r = await dialog.showMessageBox(win ?? undefined, {
        type: 'info', title: 'Ferretería MonteMart', buttons: ['Instalar ahora', 'Al cerrar el programa'], defaultId: 1, cancelId: 1,
        message: `Hay una actualización del programa (versión ${m.version}).`,
        detail: 'Si está atendiendo una venta, elija «Al cerrar el programa». Con «Instalar ahora» el programa se cierra y vuelve a abrir en unos segundos. Las ventas guardadas no se pierden.',
      })
      if (r.response === 0) { install(true); app.quit() } else installOnQuit = true
    } catch (e) {
      log(`actualización: ${e.message}`)
    } finally { busy = false }
  }

  app.on('will-quit', () => { if (installOnQuit && ready) install(false) })
  setTimeout(check, 20_000)
  setInterval(check, 6 * 3600_000)
}

module.exports = { startUpdater, newer }
