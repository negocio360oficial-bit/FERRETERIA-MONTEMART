# Videos de capacitación

Se graban con la aplicación real (misma compilación, mismas RPC y políticas RLS) contra una
base PostgreSQL local nueva con datos **ficticios**. El navegador no puede salir a ningún otro
servidor, así que nunca se tocan los datos del cliente.

| Guion | Contenido | Datos de partida |
|---|---|---|
| `primeros_pasos.mjs` | Entrar, datos de la empresa, configuración (IVA, dólares, crédito, tipo de cambio), cajas, crear una cajera, primer producto, inventario inicial, cliente con crédito, primera venta en dólares y corte de caja | `seed_base.sql` (empresa recién creada) |
| `recorrido.mjs` | Cada módulo del sistema explicado | `seed_base.sql` + `seed_demo.sql` (negocio con productos, compras y ventas del día) |
| `tutorial_completo.mjs` | Tutorial completo de principio a fin: cómo está armado, programa para Windows, configuración, usuarios y roles (crea un cajero), productos e inventario, compras, turno abierto con el usuario del cajero, venta, venta sin internet y su envío, corte de caja, revisión del administrador, crédito, reportes, bitácora y respaldos | igual que `recorrido.mjs` |
| `totales_inventario.mjs` | Totales del inventario al pie del Catálogo de productos (costo, ventas y ganancia esperadas) y que la cajera no los ve | igual que `recorrido.mjs` |
| `abono_caja.mjs` | Abonos de clientes a crédito desde el punto de venta (F7): estado de cuenta, abono en efectivo y su línea en el corte | igual que `recorrido.mjs` |

Cada paso del guion tiene `voz` (narración y subtítulo), `texto` opcional (subtítulo distinto)
y `accion` (lo que ocurre en pantalla mientras se narra). El video se arma con capturas nítidas
del navegador, cursor visible, voz en español generada sin conexión (Piper) y subtítulos.

```bash
PGHOST=/tmp PGPORT=5433 PGUSER=postgres POSTGREST_BIN=/ruta/postgrest \
PIPER_VOICE=/ruta/es_MX-claude-high.onnx VIDEO_OUT=videos-capacitacion \
bash e2e/videos/run_local.sh primeros_pasos
```

- `DRY=1`: ensayo rápido sin voz ni video; guarda una captura por paso para revisar.
- `E2E_DB` y `PGRST_PORT`: base y puerto propios para grabar dos videos a la vez.
- Requiere PostgreSQL 16, PostgREST v12, Playwright con Chromium, ffmpeg y `pip install piper-tts`
  con una voz en español (`rhasspy/piper-voices`, `es/es_MX/claude/high`).
