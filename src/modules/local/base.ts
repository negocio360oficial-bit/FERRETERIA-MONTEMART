// Crea la base de datos local (PostgreSQL dentro del programa, con PGlite).
// En el programa se guarda en el almacenamiento del navegador (idb://…); en las pruebas, en una carpeta o en memoria.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

export function crearBase(lugar?: string) {
  return PGlite.create(lugar, { extensions: { pgcrypto } })
}
