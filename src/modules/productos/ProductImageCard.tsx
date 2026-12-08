import { useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { friendlyError } from '@/lib/errors'
import { productImageUrl, removeProductImage, uploadProductImage } from '@/lib/images'
import { Button, Card, ErrorBox, useConfirm, useToast } from '@/components/ui'

/** Foto del producto: se comprime en el navegador (800 px, WebP) antes de subirla. */
export function ProductImageCard({ companyId, productId, path, canEdit, onChange }: {
  companyId: string; productId: string | null; path: string | null; canEdit: boolean; onChange: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const toast = useToast()
  const confirm = useConfirm()
  const url = productImageUrl(path)

  async function pick(file: File | undefined) {
    if (!file || !productId) return
    setBusy(true); setErr(null)
    try {
      const r = await uploadProductImage(companyId, productId, file)
      toast.success(`Imagen guardada (${Math.max(1, Math.round(r.size / 1024))} KB; original ${Math.round(file.size / 1024)} KB)`)
      onChange()
    } catch (e) {
      setErr(friendlyError(e))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    if (!productId || !(await confirm({ title: 'Quitar imagen', message: '¿Quitar la imagen de este producto?', danger: true, confirmText: 'Quitar' }))) return
    setBusy(true); setErr(null)
    try { await removeProductImage(productId); onChange() } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Card title="Imagen">
      <ErrorBox error={err} />
      <div className="flex flex-col items-center gap-3">
        <div className="flex aspect-square w-full max-w-56 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          {url ? <img src={url} alt="Imagen del producto" className="size-full object-contain" loading="lazy" />
            : <ImagePlus className="size-12 text-slate-300" />}
        </div>
        {!productId ? (
          <p className="text-center text-xs text-slate-500">Guarde el producto para poder agregarle una imagen.</p>
        ) : canEdit ? (
          <div className="flex flex-wrap justify-center gap-2">
            <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
            <Button type="button" variant="secondary" loading={busy} icon={<ImagePlus className="size-4" />} onClick={() => input.current?.click()}>
              {url ? 'Cambiar' : 'Agregar imagen'}
            </Button>
            {url && <Button type="button" variant="ghost" disabled={busy} icon={<Trash2 className="size-4" />} onClick={() => void remove()}>Quitar</Button>}
          </div>
        ) : null}
        <p className="text-center text-xs text-slate-500">Se reduce a 800 px y se comprime automáticamente para ahorrar espacio.</p>
      </div>
    </Card>
  )
}
