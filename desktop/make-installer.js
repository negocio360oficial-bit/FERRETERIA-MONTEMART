// Compila el instalador con makensis nativo (Linux/macOS/Windows), sin Wine.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const version = require('./package.json').version
const cache = process.env.ELECTRON_BUILDER_CACHE ?? path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache', 'electron-builder')
const nsisDir = fs.readdirSync(cache).filter((d) => d.startsWith('nsis-3')).map((d) => path.join(cache, d))
  .flatMap((d) => fs.readdirSync(d).map((x) => path.join(d, x))).find((d) => fs.existsSync(path.join(d, 'Include', 'MUI2.nsh')))
if (!nsisDir) throw new Error('No se encontró NSIS en la caché de electron-builder')
const bin = process.platform === 'win32' ? path.join(nsisDir, 'makensis.exe') : path.join(nsisDir, process.platform === 'darwin' ? 'mac' : 'linux', 'makensis')
const src = path.join(__dirname, 'release', 'win-unpacked')
if (!fs.existsSync(path.join(src, 'FerreteriaMonteMart.exe'))) throw new Error('Falta release/win-unpacked (ejecute electron-builder --win dir primero)')
execFileSync(bin, ['-V2', `-DVERSION=${version}`, `-DSRC=${src}`, 'installer.nsi'], { cwd: __dirname, stdio: 'inherit', env: { ...process.env, NSISDIR: nsisDir } })
const out = path.join(__dirname, 'release', 'FerreteriaMonteMart-Setup.exe')
const sha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(out)).digest('hex')
// Aviso de versión que lee el actualizador del programa (se publica junto al instalador).
fs.writeFileSync(path.join(__dirname, 'release', 'escritorio.json'), JSON.stringify({ version, file: 'FerreteriaMonteMart-Setup.exe', sha256 }, null, 2) + '\n')
console.log(`Instalador listo: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`)
