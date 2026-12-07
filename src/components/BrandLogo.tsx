import { useState } from 'react'
import { cx } from './ui'

/**
 * Logo de la marca. Usa public/brand/logo.svg (logo vectorial); si no, muestra el
 * nombre en texto con los colores de la marca.
 */
export function BrandLogo({ className, dark }: { className?: string; dark?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (!failed) {
    return <img src="./brand/logo.svg" alt="Ferretería MonteMart" className={cx('object-contain', className)} onError={() => setFailed(true)} />
  }
  return (
    <span className={cx('inline-flex flex-col items-center justify-center font-black leading-none tracking-tight', className)}>
      <span className="text-[0.55em] text-accent-500">FERRETERÍA</span>
      <span className={dark ? 'text-white' : 'text-brand-700'}>MONTEMART</span>
    </span>
  )
}
