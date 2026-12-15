// Pone el ícono y los datos del programa en el .exe sin necesitar Wine (se compila en Linux).
const fs = require('node:fs')
const path = require('node:path')

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return
  // Solo se quita el compilador de WebGPU (Direct3D 12), que el sistema no usa, para que el
  // instalador pese menos de 100 MB (límite de GitHub Pages). El dibujo por software
  // (vk_swiftshader, vulkan-1) se conserva: sin él la ventana queda en blanco en algunas PC.
  for (const f of ['dxcompiler.dll', 'dxil.dll']) {
    fs.rmSync(path.join(ctx.appOutDir, f), { force: true })
  }
  const ResEdit = await import('resedit')
  const { NtExecutable, NtExecutableResource, Resource, Data } = ResEdit
  const info = ctx.packager.appInfo
  const exe = path.join(ctx.appOutDir, `${info.productFilename === info.productName ? info.productFilename : ctx.packager.executableName ?? info.productFilename}.exe`)
  const file = fs.existsSync(exe) ? exe : fs.readdirSync(ctx.appOutDir).filter((f) => f.endsWith('.exe')).map((f) => path.join(ctx.appOutDir, f))[0]
  const pe = NtExecutable.from(fs.readFileSync(file), { ignoreCert: true })
  const res = NtExecutableResource.from(pe)
  const ico = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'build', 'icon.ico')))
  const groups = Resource.IconGroupEntry.fromEntries(res.entries)
  const groupId = groups.length ? groups[0].id : 1
  const lang = groups.length ? groups[0].lang : 1033
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data))
  const [vi] = Resource.VersionInfo.fromEntries(res.entries)
  if (vi) {
    const v = info.version.split('.').map(Number)
    vi.setFileVersion(v[0], v[1], v[2], 0, 1033)
    vi.setProductVersion(v[0], v[1], v[2], 0, 1033)
    vi.setStringValues({ lang: 1033, codepage: 1200 }, {
      FileDescription: info.productName, ProductName: info.productName, CompanyName: 'Ferretería MonteMart',
      LegalCopyright: `© ${new Date().getFullYear()} Ferretería MonteMart`, OriginalFilename: path.basename(file), InternalName: info.productName,
    })
    vi.outputToResourceEntries(res.entries)
  }
  res.outputResource(pe)
  fs.writeFileSync(file, Buffer.from(pe.generate()))
  console.log(`  • ícono y datos del programa aplicados a ${path.basename(file)}`)
}
