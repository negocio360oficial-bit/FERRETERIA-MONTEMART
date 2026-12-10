import{X as e,Y as t,Z as n,et as r}from"./index-PszcET_o.js";var i=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),a=e=>Number.isInteger(Number(e))?String(Number(e)):Number(e).toFixed(3).replace(/0+$/,``);async function o(e,t){let[n,i,a]=await Promise.all([r.from(`companies`).select(`name,legal_name,tax_id,address,phone,logo_url`).eq(`id`,e).single(),r.from(`branches`).select(`name,address,phone`).eq(`id`,t).single(),r.from(`company_settings`).select(`ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone`).eq(`company_id`,e).single()]);for(let e of[n,i,a])if(e.error)throw e.error;return{company:n.data??{},branch:i.data??{},settings:a.data??{}}}var s=`<div class="stars">********************************************************************</div>`,c=()=>new URL(`./brand/logo-ticket.svg`,window.location.href).href;function l(e,t,n){let r=Number(e.settings.ticket_width_mm)===58?58:80,a=e.branch.address||e.company.address,o=e.branch.phone||e.company.phone,l=[`<div class="c"><img class="logo" src="${i(/^https?:\/\//.test(e.company.logo_url??``)?e.company.logo_url:c())}" alt=""></div>`,s,`<div class="c">${i(e.company.name)}</div>`,e.company.legal_name?`<div class="c">${i(e.company.legal_name)}</div>`:``,e.company.tax_id?`<div class="c">RUC: ${i(e.company.tax_id)}</div>`:``,a?`<div class="c">${i(a)}</div>`:``,o?`<div class="c">${i(o)}</div>`:``,e.settings.ticket_header?`<div class="c pre">${i(e.settings.ticket_header)}</div>`:``,s].join(``);return`<!doctype html><html><head><meta charset="utf-8"><title>${i(t)}</title><style>
    @page { size: ${r}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${r-4}mm; font: ${r===58?10:11}px/1.35 "Courier New", monospace; color: #000; text-transform: uppercase; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .pre { white-space: pre-wrap; }
    .logo { width: 78%; max-height: 28mm; object-fit: contain; margin: 0 auto 2px; display: block; }
    .stars { overflow: hidden; white-space: nowrap; letter-spacing: 1px; margin: 2px 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 3px 0; }
    table { width: 100%; border-collapse: collapse; } td, th { vertical-align: top; padding: 0; font-weight: normal; }
    .grand td { font-weight: bold; font-size: 1.1em; padding-top: 2px; }
    .sign { margin-top: 12mm; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
  </style></head><body>${l}${n}</body></html>`}function u(e){let t=document.createElement(`iframe`);t.setAttribute(`aria-hidden`,`true`),t.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0`,document.body.appendChild(t);let n=t.contentDocument;n.open(),n.write(e),n.close();let r=Array.from(n.images),i=Promise.all(r.map(e=>e.complete?Promise.resolve():new Promise(t=>{e.onload=e.onerror=()=>t(null)})));Promise.race([i,new Promise(e=>setTimeout(e,1500))]).then(()=>setTimeout(()=>{t.contentWindow.focus(),t.contentWindow.print(),setTimeout(()=>t.remove(),2e3)},100))}function d(e,t){return`<hr><table>
    <tr><td colspan="3">NOMBRE DE ARTÍCULO</td></tr>
    <tr><td>CANT</td><td class="r">|PRECIO UNIT|</td><td class="r">IMPORTE</td></tr></table><hr>
    <table>${e.map(e=>`
    <tr><td colspan="3">${i(e.description)}</td></tr>
    <tr><td class="r" style="width:22%">${a(e.quantity)}</td><td class="r">${n(e.unit_price,t)}</td><td class="r">${n(Number(e.line_total)+Number(e.discount_amount),t)}</td></tr>
    ${Number(e.discount_amount)>0?`<tr><td></td><td class="r">DESC.</td><td class="r">-${n(e.discount_amount,t)}</td></tr>`:``}`).join(``)}</table><hr>`}function f(r,o,c,u,f={}){let p=String(r.settings.timezone??`America/Managua`),m=[...o.sale_items].sort((e,t)=>e.line_no-t.line_no),h=o.sale_payments,g=h.some(e=>e.kind===`credito`),_=Array.isArray(o.accounts_receivable)?o.accounts_receivable[0]:o.accounts_receivable,v=h.map(e=>e.payment_methods?.name).filter(Boolean).join(` + `),y=m.reduce((e,t)=>e+Number(t.quantity),0),b=`
    ${f.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${o.status===`anulada`?`<div class="c b">*** ANULADA ***</div>`:``}
    <div>${o.doc_type===`factura`?`FACTURA`:`TICKET`} # ${i(o.number)}</div>
    <div>CAJA # ${i(o.registers?.code)}</div>
    <div>CAJERO: ${i(c?.full_name||c?.email||``)}</div>
    <div>FECHA: ${i(e(o.created_at,p))}</div>
    <div>F. PAGO: ${i(v)}</div>
    <div>CLIENTE: ${i(o.customer_name)}</div>
    ${o.customer_tax_id?`<div>RUC/CÉD.: ${i(o.customer_tax_id)}</div>`:``}
    ${d(m,u)}
    <table>
      ${Number(o.discount_total)>0?`<tr><td>DESCUENTO</td><td class="r">-${n(o.discount_total,u)}</td></tr>`:``}
      <tr><td>SUBTOTAL</td><td class="r">${n(o.subtotal,u)}</td></tr>
      <tr><td>IVA</td><td class="r">${n(o.tax_total,u)}</td></tr>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${n(o.total,u)}</td></tr>
      ${h.map(e=>`<tr><td>${i(e.payment_methods?.name)}${e.reference?` (${i(e.reference)})`:``}</td><td class="r">${n(e.amount,u)}</td></tr>`).join(``)}
      <tr><td>CAMBIO</td><td class="r">${n(o.change_amount,u)}</td></tr>
    </table>
    ${g&&_?.due_date?`<div class="b">VENCE EL CRÉDITO: ${i(t(_.due_date))}</div>`:``}
    <br><div>ARTÍCULOS VENDIDOS: ${a(y)}</div><br>
    ${s}${s}
    ${r.settings.fiscal_notes?`<div class="c pre">${i(r.settings.fiscal_notes)}</div>`:``}
    <div class="c pre">${i(r.settings.ticket_footer||`GRACIAS POR SU COMPRA`)}</div>
    ${o.doc_type===`factura`||g?`<div class="sign">FIRMA DEL CLIENTE</div>`:``}`;return l(r,`${o.number}`,b)}async function p(e,t,n={}){let{data:i,error:a}=await r.from(`sales`).select(`*, sale_items(*), sale_payments(amount, reference, kind, payment_methods(name)), registers(code), accounts_receivable(due_date)`).eq(`id`,e).single();if(a)throw a;let s=await o(i.company_id,i.branch_id),{data:c}=await r.from(`profiles`).select(`full_name,email`).eq(`id`,i.user_id).maybeSingle();u(f(s,i,c,t,n))}async function m(t,a){let{data:s,error:c}=await r.from(`quotations`).select(`*`).eq(`id`,t).single();if(c)throw c;let f=await o(s.company_id,s.branch_id),p=String(f.settings.timezone??`America/Managua`),m=`
    <div class="c b">COTIZACIÓN ${i(s.number)}</div>
    <div>Fecha: ${i(e(s.created_at,p))}</div>
    <div>Válida hasta: ${i(s.valid_until)}</div>
    <div>Cliente: ${i(s.customer_name)}</div>
    ${d(s.items,a)}
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${n(s.subtotal,a)}</td></tr>
      ${Number(s.discount_total)>0?`<tr><td>Descuento</td><td class="r">-${n(s.discount_total,a)}</td></tr>`:``}
      <tr><td>IVA</td><td class="r">${n(s.tax_total,a)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${n(s.total,a)}</td></tr>
    </table><hr>
    <div class="c">Precios sujetos a cambio y a existencia.</div>`;u(l(f,s.number,m))}async function h(t,a){let{data:s,error:c}=await r.from(`cash_sessions`).select(`*, registers(code,name)`).eq(`id`,t).single();if(c)throw c;let d=await o(s.company_id,s.branch_id),f=String(d.settings.timezone??`America/Managua`),p=s.summary??(await r.rpc(`cash_session_summary`,{p_session:t})).data,{data:m}=await r.from(`profiles`).select(`full_name,email`).eq(`id`,s.user_id).maybeSingle(),h=(e,t)=>`<tr><td>${i(e)}</td><td class="r">${n(Number(t??0),a)}</td></tr>`,g=`
    <div class="c b">CORTE DE CAJA · TURNO ${s.number}</div>
    <div>Caja: ${i(s.registers?.code)} · ${i(m?.full_name||m?.email||``)}</div>
    <div>Apertura: ${i(e(s.opened_at,f))}</div>
    ${s.closed_at?`<div>Cierre: ${i(e(s.closed_at,f))}</div>`:`<div class="b">TURNO ABIERTO (corte parcial)</div>`}
    <hr><table>
      ${h(`Fondo inicial`,p.opening_amount)}
      ${h(`Ventas en efectivo (neto)`,p.cash_sales)}
      ${h(`Entradas de efectivo`,p.entradas)}
      ${h(`Salidas de efectivo`,-p.salidas)}
      ${h(`Devoluciones`,-p.devoluciones)}
      ${Number(p.abonos_cash??0)>0?h(`Abonos de clientes (efectivo)`,p.abonos_cash):``}
      ${Number(p.apartados_cash??0)>0?h(`Apartados (efectivo)`,p.apartados_cash):``}
      ${Number(p.ingresos_caja??0)>0?h(`Ingresos generales`,p.ingresos_caja):``}
      ${Number(p.gastos_caja??0)>0?h(`Gastos pagados de caja`,-p.gastos_caja):``}
      ${Number(p.pagos_proveedores??0)>0?h(`Pagos a proveedores`,-p.pagos_proveedores):``}
      <tr class="grand"><td>Efectivo esperado</td><td class="r">${n(p.expected_cash,a)}</td></tr>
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
    ${s.notes?`<hr><div class="pre">${i(s.notes)}</div>`:``}
    <br><br><div class="c">_______________________<br>Firma</div>`;u(l(d,`Corte ${s.number}`,g))}async function g(t,a,c={}){let{data:d,error:f}=await r.from(`customer_payments`).select(`*, customers(name, tax_id), payment_methods(name), payment_allocations(amount, accounts_receivable(number, balance))`).eq(`id`,t).single();if(f)throw f;let p=await o(d.company_id,d.branch_id),m=String(p.settings.timezone??`America/Managua`),{data:h}=await r.from(`profiles`).select(`full_name,email`).eq(`id`,d.user_id).maybeSingle(),{data:g}=await r.rpc(`customer_credit`,{p_customer:d.customer_id}),_=d.payment_allocations??[],v=`
    ${c.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${d.status===`anulado`?`<div class="c b">*** ANULADO ***</div>`:``}
    <div class="c b">RECIBO DE ABONO # ${i(d.number)}</div>
    <div>FECHA: ${i(e(d.created_at,m))}</div>
    <div>RECIBIÓ: ${i(h?.full_name||h?.email||``)}</div>
    <div>CLIENTE: ${i(d.customers?.name)}</div>
    ${d.customers?.tax_id?`<div>RUC/CÉD.: ${i(d.customers.tax_id)}</div>`:``}
    <div>F. PAGO: ${i(d.payment_methods?.name)}${d.reference?` (${i(d.reference)})`:``}</div>
    <hr><div class="b">APLICADO A</div><table>
      ${_.map(e=>`<tr><td>${i(e.accounts_receivable?.number)}</td><td class="r">${n(e.amount,a)}</td></tr>`).join(``)}
      <tr class="grand"><td>ABONO.........</td><td class="r">${n(d.amount,a)}</td></tr>
      ${g?`<tr><td>SALDO ACTUAL</td><td class="r">${n(g.balance,a)}</td></tr>`:``}
    </table>
    ${d.notes?`<div class="pre">${i(d.notes)}</div>`:``}
    <br>${s}
    <div class="c pre">${i(p.settings.ticket_footer||`GRACIAS POR SU PAGO`)}</div>
    <div class="sign">FIRMA DE QUIEN RECIBE</div>`;u(l(p,d.number,v))}async function _(a,c,f={}){let{data:p,error:m}=await r.from(`layaways`).select(`*, layaway_items(*), layaway_payments(number, amount, reference, created_at, payment_methods(name)), customers(tax_id, phone)`).eq(`id`,a).single();if(m)throw m;let h=await o(p.company_id,p.branch_id),g=String(h.settings.timezone??`America/Managua`),{data:_}=await r.from(`profiles`).select(`full_name,email`).eq(`id`,p.user_id).maybeSingle(),v=[...p.layaway_items].sort((e,t)=>e.line_no-t.line_no),y=[...p.layaway_payments].sort((e,t)=>e.created_at.localeCompare(t.created_at)),b=y.reduce((e,t)=>e+Number(t.amount),0),x=`
    ${f.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${p.status===`cancelado`?`<div class="c b">*** CANCELADO ***</div>`:``}
    ${p.status===`liquidado`?`<div class="c b">*** LIQUIDADO ***</div>`:``}
    <div class="c b">APARTADO # ${i(p.number)}</div>
    <div>FECHA: ${i(e(p.created_at,g))}</div>
    <div>ATENDIÓ: ${i(_?.full_name||_?.email||``)}</div>
    <div>CLIENTE: ${i(p.customer_name)}</div>
    ${p.customers?.phone?`<div>TEL.: ${i(p.customers.phone)}</div>`:``}
    ${d(v,c)}
    <table>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${n(p.total,c)}</td></tr>
    </table><hr><div class="b">PAGOS</div><table>
      ${y.map(e=>`<tr><td>${i(t(e.created_at))} ${i(e.payment_methods?.name)}</td><td class="r">${n(e.amount,c)}</td></tr>`).join(``)}
      <tr><td>PAGADO</td><td class="r">${n(b,c)}</td></tr>
      <tr class="grand"><td>SALDO</td><td class="r">${n(Math.max(0,Number(p.total)-b),c)}</td></tr>
    </table>
    ${p.status===`vigente`?`<div class="b">LIQUIDAR A MÁS TARDAR: ${i(t(p.due_date))}</div>`:``}
    ${p.status===`cancelado`&&Number(p.refund_amount)>0?`<div>REEMBOLSADO: ${n(p.refund_amount,c)}</div>`:``}
    ${p.notes?`<div class="pre">${i(p.notes)}</div>`:``}
    <br>${s}
    <div class="c">CONSERVE ESTE COMPROBANTE PARA RETIRAR SU MERCANCÍA</div>
    <div class="sign">FIRMA DEL CLIENTE</div>`;u(l(h,p.number,x))}export{p as a,m as i,g as n,_ as r,h as t};