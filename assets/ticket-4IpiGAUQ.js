import{K as e,X as t,q as n}from"./index-DVu6XoUg.js";var r=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),i=e=>Number.isInteger(Number(e))?String(Number(e)):Number(e).toFixed(3).replace(/0+$/,``);async function a(e,n){let[r,i,a]=await Promise.all([t.from(`companies`).select(`name,legal_name,tax_id,address,phone,logo_url`).eq(`id`,e).single(),t.from(`branches`).select(`name,address,phone`).eq(`id`,n).single(),t.from(`company_settings`).select(`ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone`).eq(`company_id`,e).single()]);for(let e of[r,i,a])if(e.error)throw e.error;return{company:r.data??{},branch:i.data??{},settings:a.data??{}}}var o=`<div class="stars">********************************************************************</div>`,s=()=>new URL(`./brand/logo-ticket.svg`,window.location.href).href;function c(e,t,n){let i=Number(e.settings.ticket_width_mm)===58?58:80,a=e.branch.address||e.company.address,c=e.branch.phone||e.company.phone,l=[`<div class="c"><img class="logo" src="${r(/^https?:\/\//.test(e.company.logo_url??``)?e.company.logo_url:s())}" alt=""></div>`,o,`<div class="c">${r(e.company.name)}</div>`,e.company.legal_name?`<div class="c">${r(e.company.legal_name)}</div>`:``,e.company.tax_id?`<div class="c">RUC: ${r(e.company.tax_id)}</div>`:``,a?`<div class="c">${r(a)}</div>`:``,c?`<div class="c">${r(c)}</div>`:``,e.settings.ticket_header?`<div class="c pre">${r(e.settings.ticket_header)}</div>`:``,o].join(``);return`<!doctype html><html><head><meta charset="utf-8"><title>${r(t)}</title><style>
    @page { size: ${i}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${i-4}mm; font: ${i===58?10:11}px/1.35 "Courier New", monospace; color: #000; text-transform: uppercase; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .pre { white-space: pre-wrap; }
    .logo { width: 78%; max-height: 28mm; object-fit: contain; margin: 0 auto 2px; display: block; }
    .stars { overflow: hidden; white-space: nowrap; letter-spacing: 1px; margin: 2px 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 3px 0; }
    table { width: 100%; border-collapse: collapse; } td, th { vertical-align: top; padding: 0; font-weight: normal; }
    .grand td { font-weight: bold; font-size: 1.1em; padding-top: 2px; }
    .sign { margin-top: 12mm; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
  </style></head><body>${l}${n}</body></html>`}function l(e){let t=document.createElement(`iframe`);t.setAttribute(`aria-hidden`,`true`),t.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0`,document.body.appendChild(t);let n=t.contentDocument;n.open(),n.write(e),n.close();let r=Array.from(n.images),i=Promise.all(r.map(e=>e.complete?Promise.resolve():new Promise(t=>{e.onload=e.onerror=()=>t(null)})));Promise.race([i,new Promise(e=>setTimeout(e,1500))]).then(()=>setTimeout(()=>{t.contentWindow.focus(),t.contentWindow.print(),setTimeout(()=>t.remove(),2e3)},100))}function u(e,t){return`<hr><table>
    <tr><td colspan="3">NOMBRE DE ARTÍCULO</td></tr>
    <tr><td>CANT</td><td class="r">|PRECIO UNIT|</td><td class="r">IMPORTE</td></tr></table><hr>
    <table>${e.map(e=>`
    <tr><td colspan="3">${r(e.description)}</td></tr>
    <tr><td class="r" style="width:22%">${i(e.quantity)}</td><td class="r">${n(e.unit_price,t)}</td><td class="r">${n(Number(e.line_total)+Number(e.discount_amount),t)}</td></tr>
    ${Number(e.discount_amount)>0?`<tr><td></td><td class="r">DESC.</td><td class="r">-${n(e.discount_amount,t)}</td></tr>`:``}`).join(``)}</table><hr>`}function d(t,a,s,l,d={}){let f=String(t.settings.timezone??`America/Managua`),p=[...a.sale_items].sort((e,t)=>e.line_no-t.line_no),m=a.sale_payments,h=m.map(e=>e.payment_methods?.name).filter(Boolean).join(` + `),g=p.reduce((e,t)=>e+Number(t.quantity),0),_=`
    ${d.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${a.status===`anulada`?`<div class="c b">*** ANULADA ***</div>`:``}
    <div>${a.doc_type===`factura`?`FACTURA`:`TICKET`} # ${r(a.number)}</div>
    <div>CAJA # ${r(a.registers?.code)}</div>
    <div>CAJERO: ${r(s?.full_name||s?.email||``)}</div>
    <div>FECHA: ${r(e(a.created_at,f))}</div>
    <div>F. PAGO: ${r(h)}</div>
    <div>CLIENTE: ${r(a.customer_name)}</div>
    ${a.customer_tax_id?`<div>RUC/CÉD.: ${r(a.customer_tax_id)}</div>`:``}
    ${u(p,l)}
    <table>
      ${Number(a.discount_total)>0?`<tr><td>DESCUENTO</td><td class="r">-${n(a.discount_total,l)}</td></tr>`:``}
      <tr><td>SUBTOTAL</td><td class="r">${n(a.subtotal,l)}</td></tr>
      <tr><td>IVA</td><td class="r">${n(a.tax_total,l)}</td></tr>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${n(a.total,l)}</td></tr>
      ${m.map(e=>`<tr><td>${r(e.payment_methods?.name)}${e.reference?` (${r(e.reference)})`:``}</td><td class="r">${n(e.amount,l)}</td></tr>`).join(``)}
      <tr><td>CAMBIO</td><td class="r">${n(a.change_amount,l)}</td></tr>
    </table>
    <br><div>ARTÍCULOS VENDIDOS: ${i(g)}</div><br>
    ${o}${o}
    ${t.settings.fiscal_notes?`<div class="c pre">${r(t.settings.fiscal_notes)}</div>`:``}
    <div class="c pre">${r(t.settings.ticket_footer||`GRACIAS POR SU COMPRA`)}</div>
    ${a.doc_type===`factura`?`<div class="sign">FIRMA DEL CLIENTE</div>`:``}`;return c(t,`${a.number}`,_)}async function f(e,n,r={}){let{data:i,error:o}=await t.from(`sales`).select(`*, sale_items(*), sale_payments(amount, reference, kind, payment_methods(name)), registers(code)`).eq(`id`,e).single();if(o)throw o;let s=await a(i.company_id,i.branch_id),{data:c}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,i.user_id).maybeSingle();l(d(s,i,c,n,r))}async function p(i,o){let{data:s,error:d}=await t.from(`quotations`).select(`*`).eq(`id`,i).single();if(d)throw d;let f=await a(s.company_id,s.branch_id),p=String(f.settings.timezone??`America/Managua`),m=`
    <div class="c b">COTIZACIÓN ${r(s.number)}</div>
    <div>Fecha: ${r(e(s.created_at,p))}</div>
    <div>Válida hasta: ${r(s.valid_until)}</div>
    <div>Cliente: ${r(s.customer_name)}</div>
    ${u(s.items,o)}
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${n(s.subtotal,o)}</td></tr>
      ${Number(s.discount_total)>0?`<tr><td>Descuento</td><td class="r">-${n(s.discount_total,o)}</td></tr>`:``}
      <tr><td>IVA</td><td class="r">${n(s.tax_total,o)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${n(s.total,o)}</td></tr>
    </table><hr>
    <div class="c">Precios sujetos a cambio y a existencia.</div>`;l(c(f,s.number,m))}async function m(i,o){let{data:s,error:u}=await t.from(`cash_sessions`).select(`*, registers(code,name)`).eq(`id`,i).single();if(u)throw u;let d=await a(s.company_id,s.branch_id),f=String(d.settings.timezone??`America/Managua`),p=s.summary??(await t.rpc(`cash_session_summary`,{p_session:i})).data,{data:m}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,s.user_id).maybeSingle(),h=(e,t)=>`<tr><td>${r(e)}</td><td class="r">${n(Number(t??0),o)}</td></tr>`,g=`
    <div class="c b">CORTE DE CAJA · TURNO ${s.number}</div>
    <div>Caja: ${r(s.registers?.code)} · ${r(m?.full_name||m?.email||``)}</div>
    <div>Apertura: ${r(e(s.opened_at,f))}</div>
    ${s.closed_at?`<div>Cierre: ${r(e(s.closed_at,f))}</div>`:`<div class="b">TURNO ABIERTO (corte parcial)</div>`}
    <hr><table>
      ${h(`Fondo inicial`,p.opening_amount)}
      ${h(`Ventas en efectivo (neto)`,p.cash_sales)}
      ${h(`Entradas de efectivo`,p.entradas)}
      ${h(`Salidas de efectivo`,-p.salidas)}
      ${h(`Devoluciones`,-p.devoluciones)}
      <tr class="grand"><td>Efectivo esperado</td><td class="r">${n(p.expected_cash,o)}</td></tr>
      ${s.counted_cash==null?``:h(`Efectivo contado`,s.counted_cash)+h(`Diferencia`,s.difference)}
    </table><hr>
    <div class="b">Ventas por forma de pago</div><table>
      ${p.methods.map(e=>h(e.name,e.amount)).join(``)}
    </table><hr><table>
      <tr><td>Ventas</td><td class="r">${p.sales_count}</td></tr>
      ${h(`Total vendido`,p.sales_total)}
      <tr><td>Anuladas</td><td class="r">${p.voided_count}</td></tr>
      <tr><td>Devoluciones</td><td class="r">${p.returns_count}</td></tr>
    </table>
    ${s.notes?`<hr><div class="pre">${r(s.notes)}</div>`:``}
    <br><br><div class="c">_______________________<br>Firma</div>`;l(c(d,`Corte ${s.number}`,g))}export{p as n,f as r,m as t};