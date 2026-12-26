// Esquema de la base de datos local (dentro del programa / navegador).
// Es exactamente el de la nube: las mismas migraciones de supabase/migrations,
// más lo mínimo que en la nube provee Supabase (servidor/sql/base) y las
// funciones internas de la copia de la tienda (servidor/sql/post).
import type { PGliteInterface } from '@electric-sql/pglite'

const base = import.meta.glob('../../../servidor/sql/base/*.sql', { query: '?raw', import: 'default' })
const migraciones = import.meta.glob('../../../supabase/migrations/*.sql', { query: '?raw', import: 'default' })
const post = import.meta.glob('../../../servidor/sql/post/*.sql', { query: '?raw', import: 'default' })

export type Script = { nombre: string; sql: string }

async function cargar(g: Record<string, () => Promise<unknown>>): Promise<Script[]> {
  const nombres = Object.keys(g).sort()
  return Promise.all(nombres.map(async (k) => ({ nombre: k.split('/').pop()!, sql: String(await g[k]()) })))
}

export async function scripts() {
  const [b, m, p] = await Promise.all([cargar(base), cargar(migraciones), cargar(post)])
  return { base: b, migraciones: m, post: p }
}

/**
 * Prepara la base: lo básico y lo interno se vuelven a ejecutar en cada arranque
 * (son idempotentes); cada migración se aplica una sola vez, dentro de una transacción.
 * Devuelve las migraciones aplicadas en esta llamada.
 */
export async function prepararBase(db: PGliteInterface, s?: Awaited<ReturnType<typeof scripts>>) {
  const sc = s ?? (await scripts())
  if (!sc.migraciones.length) throw new Error('El programa no trae las migraciones de la base de datos')
  for (const f of sc.base) await db.exec(f.sql)
  const hechas = new Set((await db.query<{ nombre: string }>('select nombre from local_srv.migraciones')).rows.map((r) => r.nombre))
  const aplicadas: string[] = []
  for (const f of sc.migraciones) {
    if (hechas.has(f.nombre)) continue
    try {
      await db.transaction(async (tx) => {
        await tx.exec(f.sql)
        await tx.query('insert into local_srv.migraciones(nombre) values ($1)', [f.nombre])
      })
    } catch (e) {
      throw new Error(`Migración ${f.nombre}: ${(e as Error).message}`)
    }
    aplicadas.push(f.nombre)
  }
  for (const f of sc.post) await db.exec(f.sql)
  await db.exec(`
    create table if not exists local_srv.config (clave text primary key, valor jsonb not null);
    revoke all on local_srv.config from public, anon, authenticated;`)
  // La configuración por base de datos solo aplica a sesiones nuevas: esta sesión la toma aquí.
  await db.query("select set_config('app.sync_role', 'tienda', false)")
  return aplicadas
}
