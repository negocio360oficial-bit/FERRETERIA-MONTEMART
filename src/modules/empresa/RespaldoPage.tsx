import { useState } from 'react'
import { DatabaseBackup } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { Button, Card, ErrorBox, PageHeader, useToast } from '@/components/ui'

type Start = { ok: true; generated_at: string; tables: Array<{ table: string; rows: number }> }
const PAGE = 1000

/**
 * Respaldo de la empresa: descarga un archivo JSON con todas las tablas de la
 * empresa. El servidor valida el permiso respaldo.ejecutar en cada página y
 * deja constancia en la bitácora.
 */
export default function RespaldoPage() {
  const { companyId, company, timezone } = useActiveCompany()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number; table: string } | null>(null)
  const [last, setLast] = useState<{ at: string; rows: number; tables: number; bytes: number } | null>(null)

  async function run() {
    setBusy(true); setErr(null); setProgress(null)
    try {
      const { data, error } = await supabase.rpc('backup_start', { p_company: companyId })
      if (error) throw error
      assertRpcOk(data)
      const start = data as Start
      const total = start.tables.reduce((t, x) => t + Number(x.rows), 0)
      const out: Record<string, unknown[]> = {}
      let done = 0
      for (const t of start.tables) {
        out[t.table] = []
        for (let offset = 0; offset < Number(t.rows); offset += PAGE) {
          setProgress({ done, total, table: t.table })
          const r = await supabase.rpc('backup_table', { p_company: companyId, p_table: t.table, p_offset: offset, p_limit: PAGE })
          if (r.error) throw r.error
          const rows = (r.data as { rows: unknown[] }).rows
          out[t.table].push(...rows)
          done += rows.length
          if (rows.length < PAGE) break
        }
      }
      setProgress({ done, total, table: '' })
      const file = JSON.stringify({
        format: 'montemart-respaldo', version: 1, company_id: companyId, company_name: company.company_name,
        generated_at: start.generated_at, counts: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])), tables: out,
      })
      const blob = new Blob([file], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `respaldo_${company.company_name.replace(/[^A-Za-z0-9]+/g, '-')}_${start.generated_at.slice(0, 19).replace(/[:T]/g, '-')}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
      setLast({ at: start.generated_at, rows: done, tables: start.tables.length, bytes: blob.size })
      toast.success('Respaldo descargado')
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0
  return (
    <>
      <PageHeader title="Respaldar base de datos" subtitle="Descarga una copia completa de los datos de la empresa en un archivo JSON" />
      <Card className="max-w-2xl">
        <div className="flex flex-col gap-3 text-sm">
          <p>Incluye productos, existencias, ventas, compras, clientes, proveedores, caja, finanzas, configuración y la bitácora. No incluye contraseñas ni datos de otras empresas.</p>
          <p className="text-slate-600">Guarde el archivo en un lugar seguro (por ejemplo, una memoria USB y una carpeta en la nube). Supabase además mantiene sus copias automáticas del servidor. La restauración la realiza el técnico en un proyecto nuevo, con el procedimiento verificado de <code>docs/RESTAURACION.md</code>; nunca sobrescribe datos existentes.</p>
          <ErrorBox error={err} />
          <div><Button icon={<DatabaseBackup className="size-4" />} loading={busy} onClick={() => void run()}>Generar y descargar respaldo</Button></div>
          {progress && busy && (
            <div>
              <div className="h-2 overflow-hidden rounded bg-slate-200"><div className="h-2 bg-blue-600 transition-all" style={{ width: `${pct}%` }} /></div>
              <p className="mt-1 text-xs text-slate-500">{pct} % · {progress.done} de {progress.total} registros{progress.table ? ` · ${progress.table}` : ''}</p>
            </div>
          )}
          {last && (
            <p className="rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-800">
              Respaldo del {formatDateTime(last.at, timezone)}: {last.tables} tablas, {last.rows} registros, {(last.bytes / 1024 / 1024).toFixed(2)} MB. Quedó registrado en la bitácora.
            </p>
          )}
        </div>
      </Card>
    </>
  )
}
