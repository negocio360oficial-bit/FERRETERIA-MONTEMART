package main

// Página /servidor/: estado del servidor de la tienda y vinculación con la nube.
const panelHTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ferretería MonteMart</title>
<style>
 body{font-family:system-ui,Segoe UI,Arial,sans-serif;background:#f4f5f9;color:#1f2340;margin:0}
 main{max-width:640px;margin:40px auto;padding:0 16px}
 h1{font-size:22px;margin:0 0 4px} p{line-height:1.5}
 .card{background:#fff;border-radius:12px;padding:20px;margin:16px 0;box-shadow:0 1px 3px #0001}
 .ok{color:#0a7a3d;font-weight:600} .warn{color:#b45309;font-weight:600} .err{color:#b91c1c}
 label{display:block;margin:10px 0 0;font-weight:600}
 .campo{font-size:17px!important;letter-spacing:0!important;text-transform:none!important;margin-top:4px;font-weight:400}
 select.campo{font:inherit;padding:10px;border:1px solid #c7cbe0;border-radius:8px;width:100%}
 input{font:inherit;font-size:22px;letter-spacing:3px;text-transform:uppercase;padding:10px;border:1px solid #c7cbe0;border-radius:8px;width:100%;box-sizing:border-box}
 button,a.btn{font:inherit;background:#262b4d;color:#fff;border:0;border-radius:8px;padding:10px 18px;cursor:pointer;text-decoration:none;display:inline-block;margin-top:12px}
 button:disabled{opacity:.5} code{background:#eef0f7;padding:2px 6px;border-radius:4px}
 li{margin:4px 0}
</style></head>
<body><main>
<h1>Ferretería MonteMart · Esta computadora</h1>
<p>Esta computadora guarda su propia copia del sistema para seguir vendiendo sin internet. Cuando hay internet se pone al día sola con el sistema en línea y con las demás computadoras de la tienda.</p>
<div class="card" id="estado">Cargando…</div>
<div class="card" id="primera" hidden>
 <h2 style="font-size:18px;margin-top:0">Primera configuración</h2>
 <p>Entre con el <b>usuario y la contraseña</b> de la dueña o de un administrador (los mismos del sistema en línea).
 Se copian los datos de la empresa a esta computadora y desde entonces se puede trabajar sin internet. Si la tienda
 ya tiene otras computadoras configuradas, esta se suma con su propia numeración. Solo esta primera vez se necesita internet.</p>
 <form id="form-primera" autocomplete="off">
  <label>Usuario o correo<input id="usuario" class="campo" autocomplete="username"></label>
  <label>Contraseña<input id="password" class="campo" type="password" autocomplete="current-password"></label>
  <div id="empresas" hidden><p>Elija la empresa de esta tienda:</p><select id="empresa" class="campo"></select></div>
  <button id="entrar" type="submit">Entrar y configurar</button>
 </form>
 <div id="reemplazo" hidden>
  <p class="warn" id="reemplazo-msg"></p>
  <p>Si es esta misma computadora (reinstalada o con los datos borrados), reemplácela: la configuración anterior deja de
  sincronizar con la nube y sus cajas quedan libres. Lo que no se haya enviado a la nube no pasará a esta.</p>
  <button id="reemplazar" type="button">Reemplazar: es esta misma computadora</button>
  <button id="cancelar" type="button" style="background:#667">Cancelar</button>
 </div>
 <p id="msg"></p>
 <details style="margin-top:12px"><summary style="cursor:pointer;color:#556">Tengo un código de vinculación</summary>
  <input id="codigo" placeholder="XXXXX-XXXXX" maxlength="11" autocomplete="off">
  <button id="btn" type="button">Vincular con el código</button>
 </details>
</div>
<script>
const LOCAL = {{LOCAL}};
const $ = (id) => document.getElementById(id);
let copiando = false;
async function cargar() {
  const r = await fetch('/servidor/api/estado', {cache: 'no-store'}).then(r => r.json()).catch(() => null);
  if (!r) { $('estado').innerHTML = '<span class="err">No se pudo leer el estado.</span>'; return; }
  const listo = r.vinculado && r.copia_inicial;
  let h = listo
    ? '<p class="ok">✔ Listo: ' + esc(r.empresa) + ' (' + esc(r.nodo) + ')</p><p>Copia de datos: ' + new Date(r.copia_inicial).toLocaleString('es-NI') + '</p>'
    : '<p class="warn">Falta la primera configuración de esta computadora.</p>';
  if (r.copiando) h += '<p>' + esc(r.copiando) + '</p>';
  if (listo) {
    h += '<p>Abrir el sistema en esta computadora: <a class="btn" href="/">Entrar al sistema</a></p>';
    h += '<p>Las cajas de la tienda (conectadas al mismo router) encuentran esta computadora solas al abrir el programa <b>Ferretería MonteMart</b>.</p>';
    if (r.sync) {
      const sy = r.sync;
      h += '<h2 style="font-size:16px;margin:16px 0 4px">Sincronización con la nube</h2>';
      if (sy.error) h += '<p class="warn">' + esc(sy.error) + '. La tienda sigue trabajando normalmente.</p>';
      else if (sy.pendientes > 0) h += '<p class="warn">Enviando cambios a la nube…</p>';
      else h += '<p class="ok">✔ Al día con la nube</p>';
      if (sy.ultimo_ok) h += '<p>Última sincronización: ' + new Date(sy.ultimo_ok).toLocaleString('es-NI') + '</p>';
      h += '<p>Cambios de la tienda por enviar: <b>' + sy.pendientes + '</b></p>';
      if (sy.conflictos > 0) h += '<p>Cambios de la nube descartados porque la tienda modificó lo mismo: <b>' + sy.conflictos + '</b></p>';
      if (sy.errores > 0) h += '<p class="err">Cambios que no se pudieron aplicar: <b>' + sy.errores + '</b> (ver registros del servidor)</p>';
      if (sy.fotos_pendientes > 0) h += '<p>Fotos de productos por igualar con la nube: <b>' + sy.fotos_pendientes + '</b>' + (sy.fotos_error > 0 ? ' (' + sy.fotos_error + ' con error, se reintentan solas)' : '') + '</p>';
    }
    if (r.respaldos) {
      const b = r.respaldos;
      h += '<h2 style="font-size:16px;margin:16px 0 4px">Respaldos</h2>';
      h += b.ultimo ? '<p class="ok">✔ Último respaldo: ' + new Date(b.ultimo).toLocaleString('es-NI') + ' (' + b.total + ' guardados)</p>' : '<p class="warn">Todavía no hay respaldos.</p>';
      if (b.error) h += '<p class="err">El último respaldo falló: ' + esc(b.error) + '</p>';
      h += '<p style="font-size:13px;color:#556">Se hace uno cada día automáticamente y antes de cada actualización. Carpeta: <code>' + esc(b.carpeta) + '</code></p>';
      if (b.copia_externa) h += '<p>Copia adicional en: <code>' + esc(b.copia_externa) + '</code></p>';
      if (b.error_copia_externa) h += '<p class="err">' + esc(b.error_copia_externa) + '</p>';
      if (LOCAL) {
        h += '<button id="respaldar">Hacer respaldo ahora</button> ';
        h += '<p style="margin-bottom:0">Copiar también los respaldos a (memoria USB u otro disco):</p><input id="externa" style="font-size:15px;letter-spacing:0;text-transform:none" placeholder="Ej.: E:\\" value="' + esc(b.copia_externa || '') + '"><button id="guardar-externa">Guardar carpeta</button>';
      }
    }
    if (r.actualizacion) {
      const a = r.actualizacion;
      h += '<h2 style="font-size:16px;margin:16px 0 4px">Actualizaciones</h2>';
      h += '<p>Versión instalada: <b>' + esc(a.instalada) + '</b>' + (a.disponible ? ' · publicada: <b>' + esc(a.disponible) + '</b>' : '') + '</p>';
      if (a.tarea && a.tarea.mensaje) h += '<p>' + esc(a.tarea.mensaje) + '</p>';
      if (a.tarea && a.tarea.error) h += '<p class="err">' + esc(a.tarea.error) + '</p>';
      if (a.hay_nueva) {
        h += a.pedida ? '<p class="warn">Actualización pedida: se instalará en los próximos 15 minutos.</p>'
                      : '<p class="warn">Hay una versión nueva. Se instala sola esta noche, con respaldo previo.</p>';
        if (LOCAL && !a.pedida) h += '<button id="actualizar">Actualizar ahora</button>';
      } else if (a.disponible) h += '<p class="ok">✔ Está al día</p>';
    }
  }
  h += '<p style="color:#667;font-size:13px">Versión ' + esc(r.version) + '</p>';
  $('estado').innerHTML = h;
  accion('respaldar', '/servidor/api/respaldar', null, 'Respaldando…');
  accion('actualizar', '/servidor/api/actualizar', null, 'Pidiendo…');
  accion('guardar-externa', '/servidor/api/copia-externa', () => ({carpeta: $('externa').value}), 'Guardando…');
  $('primera').hidden = !LOCAL || listo;
  if (!LOCAL && !listo) $('estado').innerHTML += '<p>La primera configuración se hace en esta misma computadora (no desde otra).</p>';
  if (!listo && !copiando) mostrarConfig(r.configuracion || {});
  if (listo && esperandoListo) location.href = '/';
}
let esperandoListo = false;
function mostrarConfig(c) {
  $('reemplazo').hidden = c.estado !== 'ya_hay_principal';
  $('form-primera').hidden = c.estado === 'ya_hay_principal';
  if (c.estado === 'ya_hay_principal') $('reemplazo-msg').textContent = (c.mensaje || '') + (c.ultimo_contacto ? ' (último contacto: ' + new Date(c.ultimo_contacto).toLocaleString('es-NI') + ')' : '');
  if (c.estado === 'elegir_empresa') {
    $('empresas').hidden = false;
    const actual = $('empresa').value;
    $('empresa').innerHTML = c.empresas.map(e => '<option value="' + esc(e.id) + '">' + esc(e.nombre) + '</option>').join('');
    if (actual) $('empresa').value = actual;
  }
  if (c.estado === 'esperando_internet') { esperandoListo = true; aviso(c.mensaje, 'warn'); }
  else if (c.estado === 'error' || c.estado === 'elegir_empresa') aviso(c.mensaje, c.estado === 'error' ? 'err' : '');
}
function aviso(t, cls) { $('msg').textContent = t || ''; $('msg').className = cls || ''; }
async function configurar(reemplazar) {
  if (copiando) return;
  copiando = true; $('entrar').disabled = true; $('reemplazar').disabled = true;
  aviso('Conectando con la nube y copiando los datos, no cierre esta ventana…');
  const t = setInterval(async () => {
    const r = await fetch('/servidor/api/estado', {cache: 'no-store'}).then(r => r.json()).catch(() => null);
    if (r && r.copiando) aviso(r.copiando);
  }, 1500);
  const body = {usuario: $('usuario').value, password: $('password').value, empresa: $('empresas').hidden ? '' : $('empresa').value, reemplazar};
  const r = await fetch('/servidor/api/configurar', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
    .then(r => r.json()).catch(() => ({ok: false, configuracion: {estado: 'error', mensaje: 'Sin respuesta del programa'}}));
  clearInterval(t); copiando = false; $('entrar').disabled = false; $('reemplazar').disabled = false;
  if (r.ok) { aviso('Listo. Abriendo el sistema…', 'ok'); location.href = '/'; return; }
  const c = r.configuracion || {};
  if (c.estado !== 'esperando_internet') $('password').value = c.estado === 'error' ? '' : $('password').value;
  mostrarConfig(c);
}
$('form-primera').onsubmit = (e) => { e.preventDefault(); configurar(false); };
$('reemplazar').onclick = () => configurar(true);
$('cancelar').onclick = () => { $('reemplazo').hidden = true; $('form-primera').hidden = false; $('password').value = ''; aviso(''); };
function accion(id, url, body, espera) {
  const b = $(id); if (!b) return;
  b.onclick = async () => {
    b.disabled = true; const t = b.textContent; b.textContent = espera;
    const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body ? body() : {})})
      .then(r => r.json()).catch(() => ({ok: false, message: 'Sin respuesta del servidor'}));
    b.textContent = t; b.disabled = false;
    if (!r.ok) alert(r.message || 'No se pudo');
    cargar();
  };
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
$('btn').onclick = async () => {
  if (copiando) return;
  copiando = true; $('btn').disabled = true; aviso('Copiando datos, no cierre esta ventana…');
  const t = setInterval(cargar, 1500);
  const r = await fetch('/servidor/api/vincular', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({codigo: $('codigo').value})})
    .then(r => r.json()).catch(() => ({ok: false, message: 'Sin respuesta del servidor'}));
  clearInterval(t); copiando = false; $('btn').disabled = false;
  if (r.ok) { aviso('Listo. Abriendo el sistema…', 'ok'); location.href = '/'; return; } else aviso(r.message, 'err');
  cargar();
};
cargar();
setInterval(() => { if (!copiando && !['externa', 'usuario', 'password', 'empresa', 'codigo'].includes(document.activeElement?.id)) cargar(); }, 5000);
</script>
</main></body></html>`
