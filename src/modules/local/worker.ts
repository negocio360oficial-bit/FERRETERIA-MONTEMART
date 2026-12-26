// Hilo aparte donde vive la base de datos local (así la pantalla no se traba).
// Si hay varias pestañas abiertas, una sola tiene la base y las demás le piden a ella.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { worker } from '@electric-sql/pglite/worker'

void worker({
  async init() {
    // Almacenamiento del navegador (IndexedDB). Cada operación se escribe en el disco apenas
    // termina, sin hacer esperar a la pantalla (relaxedDurability).
    return PGlite.create('idb://montemart-copia', { extensions: { pgcrypto }, relaxedDurability: true })
  },
})
