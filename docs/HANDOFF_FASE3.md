# Handoff: Fase 3 (punto de venta, caja e imágenes de productos)

Rama: `claude/fase-3-pos-caja`. El código está completo, compila y pasa todas las pruebas (`npx tsc -b`, `npm test`, `npm run build`, `npm run test:db`).
`main` sigue en la Fase 2. **No hacer merge a `main` antes de aplicar la migración**: si se publica primero, el punto de venta en línea falla.

## Pasos que faltan
1. **Aplicar** `supabase/migrations/20261209000001_pos_caja.sql` en Supabase (proyecto `tygpjsdbferfkohjsyji`) de una de estas formas:
   - herramienta MCP `apply_migration` con el texto completo, nombre `pos_caja`;
   - o pegar el archivo en el editor SQL de Supabase.
   Después:
   - ejecutar `get_advisors` (seguridad);
   - comprobar que existen el bucket `product-images`, la forma de pago EFE y el cliente PUBLICO de la empresa.
2. Probar en el navegador:
   - abrir turno, vender en efectivo con cambio, imprimir el ticket;
   - anular, devolver, cotizar, poner una venta en espera;
   - entradas y salidas de efectivo, corte de caja;
   - subir la imagen de un producto.
3. Documentación: agregar la sección 4.3 (Fase 3) en `docs/ARQUITECTURA.md` y marcar la Fase 3 ✅ en `README.md`.
4. Publicar:
   - `npm run build`;
   - commit;
   - `git checkout main && git merge --ff-only claude/fase-3-pos-caja`;
   - push de `main` y de la rama;
   - confirmar que GitHub Pages sirve el nuevo `assets/index-*.js`.

## Mejoras pendientes (opcionales)
- Mostrar miniaturas (`productImageUrl`) en `ProductosPage` y `ChecadorPage`.
- Lista propia de devoluciones. Hoy la sección «Devoluciones» es `/ventas?devolver=1`.
- Fase 4: crédito a clientes, cuentas por cobrar y abonos, apartados y promociones.
