import type { ReactNode } from 'react'
import { BrandLogo } from '@/components/BrandLogo'

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-brand-900 via-brand-800 to-black p-4">
      <div className="w-full max-w-sm rounded-2xl border-t-4 border-accent-500 bg-white p-6 shadow-2xl">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <div className="rounded-xl bg-black px-4 py-3"><BrandLogo dark className="h-16 w-auto text-2xl" /></div>
          <p className="text-sm text-slate-500">{title}</p>
        </div>
        {children}
      </div>
    </div>
  )
}
