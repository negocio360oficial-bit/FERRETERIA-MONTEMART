import { supabase } from '@/lib/supabase'

export const IMAGE_BUCKET = 'product-images'
/** Lado mayor de la imagen guardada, en píxeles. */
export const IMAGE_MAX_SIDE = 800
const MAX_BYTES = 480 * 1024

/** Calcula el tamaño final conservando la proporción. */
export function fitSize(w: number, h: number, max = IMAGE_MAX_SIDE): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 }
  const s = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob | null>((res) => c.toBlob(res, type, q))

/**
 * Comprime una foto en el navegador: la reduce a 800 px como máximo y la guarda en WebP
 * (o JPEG si el navegador no sabe generar WebP), bajando la calidad hasta quedar bajo ~480 KB.
 * Una foto de celular de 3–5 MB suele quedar entre 40 y 120 KB.
 */
export async function compressImage(file: File): Promise<{ blob: Blob; ext: 'webp' | 'jpg'; width: number; height: number }> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen')
  if (file.size > 25 * 1024 * 1024) throw new Error('La imagen es demasiado grande (máximo 25 MB)')
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('No se pudo leer la imagen') })
  const { w, h } = fitSize(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff' // fondo blanco para PNG transparentes al pasar a JPEG
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  for (const q of [0.8, 0.7, 0.6, 0.5, 0.4]) {
    let blob = await toBlob(canvas, 'image/webp', q)
    let ext: 'webp' | 'jpg' = 'webp'
    if (!blob || blob.type !== 'image/webp') { blob = await toBlob(canvas, 'image/jpeg', q); ext = 'jpg' }
    if (!blob) throw new Error('No se pudo comprimir la imagen')
    if (blob.size <= MAX_BYTES || q === 0.4) return { blob, ext, width: w, height: h }
  }
  throw new Error('No se pudo comprimir la imagen')
}

export function productImageUrl(path: string | null | undefined): string | null {
  if (!path) return null
  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl
}

/** Sube la imagen comprimida, la asigna al producto (RPC con permisos) y borra la anterior. */
export async function uploadProductImage(companyId: string, productId: string, file: File) {
  const { blob, ext } = await compressImage(file)
  const path = `${companyId}/${productId}-${Date.now().toString(36)}.${ext}`
  const up = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, {
    contentType: ext === 'webp' ? 'image/webp' : 'image/jpeg', cacheControl: '31536000', upsert: false,
  })
  if (up.error) throw up.error
  const { data, error } = await supabase.rpc('set_product_image', { p_product: productId, p_path: path })
  if (error || (data as { ok?: boolean })?.ok === false) {
    await supabase.storage.from(IMAGE_BUCKET).remove([path])
    if (error) throw error
    throw new Error((data as { message?: string }).message ?? 'No se pudo asignar la imagen')
  }
  const previous = (data as { previous?: string | null }).previous
  if (previous && previous !== path) await supabase.storage.from(IMAGE_BUCKET).remove([previous])
  return { path, size: blob.size }
}

export async function removeProductImage(productId: string) {
  const { data, error } = await supabase.rpc('set_product_image', { p_product: productId, p_path: null })
  if (error) throw error
  if ((data as { ok?: boolean })?.ok === false) throw new Error((data as { message?: string }).message ?? 'Operación rechazada')
  const previous = (data as { previous?: string | null }).previous
  if (previous) await supabase.storage.from(IMAGE_BUCKET).remove([previous])
}
