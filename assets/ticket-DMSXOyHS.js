import{K as e,X as t,q as n}from"./index-C8ACpG_U.js";var r=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),i=e=>Number.isInteger(Number(e))?String(Number(e)):Number(e).toFixed(3).replace(/0+$/,``);async function a(e,n){let[r,i,a]=await Promise.all([t.from(`companies`).select(`name,legal_name,tax_id,address,phone`).eq(`id`,e).single(),t.from(`branches`).select(`name,address,phone`).eq(`id`,n).single(),t.from(`company_settings`).select(`ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone`).eq(`company_id`,e).single()]);for(let e of[r,i,a])if(e.error)throw e.error;return{company:r.data??{},branch:i.data??{},settings:a.data??{}}}function o(e,t,n){let i=Number(e.settings.ticket_width_mm)===58?58:80,a=[`<div class="c b big">${r(e.company.name)}</div>`,e.company.legal_name?`<div class="c">${r(e.company.legal_name)}</div>`:``,e.company.tax_id?`<div class="c">RUC: ${r(e.company.tax_id)}</div>`:``,`<div class="c">${r(e.branch.name)}</div>`,e.branch.address||e.company.address?`<div class="c">${r(e.branch.address||e.company.address)}</div>`:``,e.branch.phone||e.company.phone?`<div class="c">Tel. ${r(e.branch.phone||e.company.phone)}</div>`:``,e.settings.ticket_header?`<div class="c pre">${r(e.settings.ticket_header)}</div>`:``].join(``);return`<!doctype html><html><head><meta charset="utf-8"><title>${r(t)}</title><style>
    @page { size: ${i}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${i-4}mm; font: ${i===58?10:11}px/1.3 "Courier New", monospace; color: #000; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .big { font-size: 1.3em; } .pre { white-space: pre-wrap; }
    hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 0; }
    .tot td { padding-top: 1px; } .grand td { font-size: 1.25em; font-weight: bold; }
  </style></head><body>${a}<hr>${n}</body></html>`}function s(e){let t=document.createElement(`iframe`);t.setAttribute(`aria-hidden`,`true`),t.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0`,document.body.appendChild(t);let n=t.contentDocument;n.open(),n.write(e),n.close(),setTimeout(()=>{t.contentWindow.focus(),t.contentWindow.print(),setTimeout(()=>t.remove(),2e3)},150)}function c(e,t){return`<table>${e.map(e=>`
    <tr><td colspan="2">${r(e.description)}</td></tr>
    <tr><td>${i(e.quantity)} ${r(e.unit_code)} x ${n(e.unit_price,t)}${Number(e.discount_amount)>0?` <br>desc. -${n(e.discount_amount,t)}`:``}</td>
        <td class="r">${n(e.line_total,t)}</td></tr>`).join(``)}</table>`}async function l(l,u,d={}){let{data:f,error:p}=await t.from(`sales`).select(`*, sale_items(*), sale_payments(amount, reference, kind, payment_methods(name)), registers(code)`).eq(`id`,l).single();if(p)throw p;let m=await a(f.company_id,f.branch_id),{data:h}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,f.user_id).maybeSingle(),g=String(m.settings.timezone??`America/Managua`),_=[...f.sale_items].sort((e,t)=>e.line_no-t.line_no),v=f.sale_payments,y=`
    <div class="c b">${f.doc_type===`factura`?`FACTURA`:`TICKET`} ${r(f.number)}</div>
    ${d.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${f.status===`anulada`?`<div class="c b">*** ANULADA ***</div>`:``}
    <div>Fecha: ${r(e(f.created_at,g))}</div>
    <div>Caja: ${r(f.registers?.code)} · Cajero: ${r(h?.full_name||h?.email||``)}</div>
    <div>Cliente: ${r(f.customer_name)}${f.customer_tax_id?`<br>RUC/Céd.: ${r(f.customer_tax_id)}`:``}</div>
    <hr>${c(_,u)}<hr>
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${n(f.subtotal,u)}</td></tr>
      ${Number(f.discount_total)>0?`<tr><td>Descuento</td><td class="r">-${n(f.discount_total,u)}</td></tr>`:``}
      <tr><td>IVA</td><td class="r">${n(f.tax_total,u)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${n(f.total,u)}</td></tr>
      ${v.map(e=>`<tr><td>${r(e.payment_methods?.name)}${e.reference?` (${r(e.reference)})`:``}</td><td class="r">${n(e.amount,u)}</td></tr>`).join(``)}
      <tr><td>Cambio</td><td class="r">${n(f.change_amount,u)}</td></tr>
    </table>
    <div>Artículos: ${i(_.reduce((e,t)=>e+Number(t.quantity),0))}</div>
    <hr>
    ${m.settings.fiscal_notes?`<div class="c pre">${r(m.settings.fiscal_notes)}</div>`:``}
    ${m.settings.ticket_footer?`<div class="c pre">${r(m.settings.ticket_footer)}</div>`:``}`;s(o(m,`${f.number}`,y))}async function u(i,l){let{data:u,error:d}=await t.from(`quotations`).select(`*`).eq(`id`,i).single();if(d)throw d;let f=await a(u.company_id,u.branch_id),p=String(f.settings.timezone??`America/Managua`),m=`
    <div class="c b">COTIZACIÓN ${r(u.number)}</div>
    <div>Fecha: ${r(e(u.created_at,p))}</div>
    <div>Válida hasta: ${r(u.valid_until)}</div>
    <div>Cliente: ${r(u.customer_name)}</div>
    <hr>${c(u.items,l)}<hr>
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${n(u.subtotal,l)}</td></tr>
      ${Number(u.discount_total)>0?`<tr><td>Descuento</td><td class="r">-${n(u.discount_total,l)}</td></tr>`:``}
      <tr><td>IVA</td><td class="r">${n(u.tax_total,l)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${n(u.total,l)}</td></tr>
    </table><hr>
    <div class="c">Precios sujetos a cambio y a existencia.</div>`;s(o(f,u.number,m))}async function d(i,c){let{data:l,error:u}=await t.from(`cash_sessions`).select(`*, registers(code,name)`).eq(`id`,i).single();if(u)throw u;let d=await a(l.company_id,l.branch_id),f=String(d.settings.timezone??`America/Managua`),p=l.summary??(await t.rpc(`cash_session_summary`,{p_session:i})).data,{data:m}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,l.user_id).maybeSingle(),h=(e,t)=>`<tr><td>${r(e)}</td><td class="r">${n(Number(t??0),c)}</td></tr>`,g=`
    <div class="c b">CORTE DE CAJA · TURNO ${l.number}</div>
    <div>Caja: ${r(l.registers?.code)} · ${r(m?.full_name||m?.email||``)}</div>
    <div>Apertura: ${r(e(l.opened_at,f))}</div>
    ${l.closed_at?`<div>Cierre: ${r(e(l.closed_at,f))}</div>`:`<div class="b">TURNO ABIERTO (corte parcial)</div>`}
    <hr><table>
      ${h(`Fondo inicial`,p.opening_amount)}
      ${h(`Ventas en efectivo (neto)`,p.cash_sales)}
      ${h(`Entradas de efectivo`,p.entradas)}
      ${h(`Salidas de efectivo`,-p.salidas)}
      ${h(`Devoluciones`,-p.devoluciones)}
      <tr class="grand"><td>Efectivo esperado</td><td class="r">${n(p.expected_cash,c)}</td></tr>
      ${l.counted_cash==null?``:h(`Efectivo contado`,l.counted_cash)+h(`Diferencia`,l.difference)}
    </table><hr>
    <div class="b">Ventas por forma de pago</div><table>
      ${p.methods.map(e=>h(e.name,e.amount)).join(``)}
    </table><hr><table>
      <tr><td>Ventas</td><td class="r">${p.sales_count}</td></tr>
      ${h(`Total vendido`,p.sales_total)}
      <tr><td>Anuladas</td><td class="r">${p.voided_count}</td></tr>
      <tr><td>Devoluciones</td><td class="r">${p.returns_count}</td></tr>
    </table>
    ${l.notes?`<hr><div class="pre">${r(l.notes)}</div>`:``}
    <br><br><div class="c">_______________________<br>Firma</div>`;s(o(d,`Corte ${l.number}`,g))}export{u as n,l as r,d as t};