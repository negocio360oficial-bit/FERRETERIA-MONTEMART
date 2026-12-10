import{at as e,ct as t,it as n,rt as r}from"./index-CFMtFOFu.js";var i=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),a=e=>Number.isInteger(Number(e))?String(Number(e)):Number(e).toFixed(3).replace(/0+$/,``);async function o(e,n){let[r,i,a]=await Promise.all([t.from(`companies`).select(`name,legal_name,tax_id,address,phone,logo_url`).eq(`id`,e).single(),t.from(`branches`).select(`name,address,phone`).eq(`id`,n).single(),t.from(`company_settings`).select(`ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone`).eq(`company_id`,e).single()]);for(let e of[r,i,a])if(e.error)throw e.error;return{company:r.data??{},branch:i.data??{},settings:a.data??{}}}var s={symbol:`US$`,decimals:2},c=`<div class="stars">********************************************************************</div>`,l=()=>new URL(`./brand/logo-ticket.svg`,window.location.href).href;function u(e,t,n){let r=Number(e.settings.ticket_width_mm)===58?58:80,a=e.branch.address||e.company.address,o=e.branch.phone||e.company.phone,s=[`<div class="c"><img class="logo" src="${i(/^https?:\/\//.test(e.company.logo_url??``)?e.company.logo_url:l())}" alt=""></div>`,c,`<div class="c">${i(e.company.name)}</div>`,e.company.legal_name?`<div class="c">${i(e.company.legal_name)}</div>`:``,e.company.tax_id?`<div class="c">RUC: ${i(e.company.tax_id)}</div>`:``,a?`<div class="c">${i(a)}</div>`:``,o?`<div class="c">${i(o)}</div>`:``,e.settings.ticket_header?`<div class="c pre">${i(e.settings.ticket_header)}</div>`:``,c].join(``);return`<!doctype html><html><head><meta charset="utf-8"><title>${i(t)}</title><style>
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
  </style></head><body>${s}${n}</body></html>`}function d(e){let t=document.createElement(`iframe`);t.setAttribute(`aria-hidden`,`true`),t.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0`,document.body.appendChild(t);let n=t.contentDocument;n.open(),n.write(e),n.close();let r=Array.from(n.images),i=Promise.all(r.map(e=>e.complete?Promise.resolve():new Promise(t=>{e.onload=e.onerror=()=>t(null)})));Promise.race([i,new Promise(e=>setTimeout(e,1500))]).then(()=>setTimeout(()=>{t.contentWindow.focus(),t.contentWindow.print(),setTimeout(()=>t.remove(),2e3)},100))}function f(t,n){return`<hr><table>
    <tr><td colspan="3">NOMBRE DE ARTÍCULO</td></tr>
    <tr><td>CANT</td><td class="r">|PRECIO UNIT|</td><td class="r">IMPORTE</td></tr></table><hr>
    <table>${t.map(t=>`
    <tr><td colspan="3">${i(t.description)}</td></tr>
    <tr><td class="r" style="width:22%">${a(t.quantity)}</td><td class="r">${e(t.unit_price,n)}</td><td class="r">${e(Number(t.line_total)+Number(t.discount_amount),n)}</td></tr>
    ${Number(t.discount_amount)>0?`<tr><td></td><td class="r">DESC.</td><td class="r">-${e(t.discount_amount,n)}</td></tr>`:``}`).join(``)}</table><hr>`}function p(t,o,l,d,p={}){let m=String(t.settings.timezone??`America/Managua`),h=[...o.sale_items].sort((e,t)=>e.line_no-t.line_no),g=o.sale_payments,_=g.some(e=>e.kind===`credito`),v=Array.isArray(o.accounts_receivable)?o.accounts_receivable[0]:o.accounts_receivable,y=g.map(e=>e.payment_methods?.name).filter(Boolean).join(` + `),b=h.reduce((e,t)=>e+Number(t.quantity),0),x=`
    ${p.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${o.status===`anulada`?`<div class="c b">*** ANULADA ***</div>`:``}
    <div>${o.doc_type===`factura`?`FACTURA`:`TICKET`} # ${i(o.number)}</div>
    <div>CAJA # ${i(o.registers?.code)}</div>
    <div>CAJERO: ${i(l?.full_name||l?.email||``)}</div>
    <div>FECHA: ${i(n(o.created_at,m))}</div>
    <div>F. PAGO: ${i(y)}</div>
    <div>CLIENTE: ${i(o.customer_name)}</div>
    ${o.customer_tax_id?`<div>RUC/CÉD.: ${i(o.customer_tax_id)}</div>`:``}
    ${f(h,d)}
    <table>
      ${Number(o.discount_total)>0?`<tr><td>DESCUENTO</td><td class="r">-${e(o.discount_total,d)}</td></tr>`:``}
      <tr><td>SUBTOTAL</td><td class="r">${e(o.subtotal,d)}</td></tr>
      <tr><td>IVA</td><td class="r">${e(o.tax_total,d)}</td></tr>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${e(o.total,d)}</td></tr>
      ${g.map(t=>t.currency===`USD`?`<tr><td>${i(t.payment_methods?.name)} ${e(t.foreign_amount,s)}</td><td class="r">${e(t.amount,d)}</td></tr><tr><td colspan="2">  T/C ${e(t.exchange_rate,d)} por US$1</td></tr>`:`<tr><td>${i(t.payment_methods?.name)}${t.reference?` (${i(t.reference)})`:``}</td><td class="r">${e(t.amount,d)}</td></tr>`).join(``)}
      <tr><td>CAMBIO</td><td class="r">${e(o.change_amount,d)}</td></tr>
    </table>
    ${_&&v?.due_date?`<div class="b">VENCE EL CRÉDITO: ${i(r(v.due_date))}</div>`:``}
    <br><div>ARTÍCULOS VENDIDOS: ${a(b)}</div><br>
    ${c}${c}
    ${t.settings.fiscal_notes?`<div class="c pre">${i(t.settings.fiscal_notes)}</div>`:``}
    <div class="c pre">${i(t.settings.ticket_footer||`GRACIAS POR SU COMPRA`)}</div>
    ${o.doc_type===`factura`||_?`<div class="sign">FIRMA DEL CLIENTE</div>`:``}`;return u(t,`${o.number}`,x)}async function m(e,n,r={}){let{data:i,error:a}=await t.from(`sales`).select(`*, sale_items(*), sale_payments(amount, reference, kind, currency, foreign_amount, exchange_rate, payment_methods(name)), registers(code), accounts_receivable(due_date)`).eq(`id`,e).single();if(a)throw a;let s=await o(i.company_id,i.branch_id),{data:c}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,i.user_id).maybeSingle();d(p(s,i,c,n,r))}async function h(r,a){let{data:s,error:c}=await t.from(`quotations`).select(`*`).eq(`id`,r).single();if(c)throw c;let l=await o(s.company_id,s.branch_id),p=String(l.settings.timezone??`America/Managua`),m=`
    <div class="c b">COTIZACIÓN ${i(s.number)}</div>
    <div>Fecha: ${i(n(s.created_at,p))}</div>
    <div>Válida hasta: ${i(s.valid_until)}</div>
    <div>Cliente: ${i(s.customer_name)}</div>
    ${f(s.items,a)}
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${e(s.subtotal,a)}</td></tr>
      ${Number(s.discount_total)>0?`<tr><td>Descuento</td><td class="r">-${e(s.discount_total,a)}</td></tr>`:``}
      <tr><td>IVA</td><td class="r">${e(s.tax_total,a)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${e(s.total,a)}</td></tr>
    </table><hr>
    <div class="c">Precios sujetos a cambio y a existencia.</div>`;d(u(l,s.number,m))}async function g(r,a){let{data:c,error:l}=await t.from(`cash_sessions`).select(`*, registers(code,name)`).eq(`id`,r).single();if(l)throw l;let f=await o(c.company_id,c.branch_id),p=String(f.settings.timezone??`America/Managua`),m=c.summary??(await t.rpc(`cash_session_summary`,{p_session:r})).data,{data:h}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,c.user_id).maybeSingle(),g=(t,n)=>`<tr><td>${i(t)}</td><td class="r">${e(Number(n??0),a)}</td></tr>`,_=(t,n)=>`<tr><td>${i(t)}</td><td class="r">${e(Number(n??0),s)}</td></tr>`,v=Number(m.opening_usd??0)!==0||Number(m.expected_usd??0)!==0||Number(m.usd_sales??0)!==0||c.counted_usd!=null&&Number(c.counted_usd)!==0,y=`
    <div class="c b">CORTE DE CAJA · TURNO ${c.number}</div>
    <div>Caja: ${i(c.registers?.code)} · ${i(h?.full_name||h?.email||``)}</div>
    <div>Apertura: ${i(n(c.opened_at,p))}</div>
    ${c.closed_at?`<div>Cierre: ${i(n(c.closed_at,p))}</div>`:`<div class="b">TURNO ABIERTO (corte parcial)</div>`}
    <hr><table>
      ${g(`Fondo inicial`,m.opening_amount)}
      ${v&&m.change_given!=null?g(`Ventas cobradas en C$`,Number(m.cash_sales)+Number(m.change_given))+g(`Cambio entregado`,-m.change_given):g(`Ventas en efectivo (neto)`,m.cash_sales)}
      ${g(`Entradas de efectivo`,m.entradas)}
      ${g(`Salidas de efectivo`,-m.salidas)}
      ${g(`Devoluciones`,-m.devoluciones)}
      ${Number(m.abonos_cash??0)>0?g(`Abonos de clientes (efectivo)`,m.abonos_cash):``}
      ${Number(m.apartados_cash??0)>0?g(`Apartados (efectivo)`,m.apartados_cash):``}
      ${Number(m.ingresos_caja??0)>0?g(`Ingresos generales`,m.ingresos_caja):``}
      ${Number(m.gastos_caja??0)>0?g(`Gastos pagados de caja`,-m.gastos_caja):``}
      ${Number(m.pagos_proveedores??0)>0?g(`Pagos a proveedores`,-m.pagos_proveedores):``}
      <tr class="grand"><td>${v?`Córdobas esperados`:`Efectivo esperado`}</td><td class="r">${e(m.expected_cash,a)}</td></tr>
      ${c.counted_cash==null?``:g(v?`Córdobas contados`:`Efectivo contado`,c.counted_cash)+g(`Diferencia`,c.difference)}
    </table><hr>
    ${v?`<div class="b">Dólares (US$)</div><table>
      ${_(`Fondo inicial`,m.opening_usd)}
      ${_(`Ventas en dólares`,m.usd_sales)}
      ${Number(m.usd_entradas??0)>0?_(`Entradas`,m.usd_entradas):``}
      ${Number(m.usd_salidas??0)>0?_(`Salidas`,-m.usd_salidas):``}
      <tr class="grand"><td>Dólares esperados</td><td class="r">${e(m.expected_usd,s)}</td></tr>
      ${c.counted_usd==null?``:_(`Dólares contados`,c.counted_usd)+_(`Diferencia`,c.difference_usd)}
    </table><hr>`:``}
    <div class="b">Ventas por forma de pago</div><table>
      ${m.methods.map(e=>g(e.name,e.amount)).join(``)}
    </table><hr><table>
      <tr><td>Ventas</td><td class="r">${m.sales_count}</td></tr>
      ${g(`Total vendido`,m.sales_total)}
      <tr><td>Anuladas</td><td class="r">${m.voided_count}</td></tr>
      <tr><td>Devoluciones</td><td class="r">${m.returns_count}</td></tr>
    </table>
    ${c.notes?`<hr><div class="pre">${i(c.notes)}</div>`:``}
    <br><br><div class="c">_______________________<br>Firma</div>`;d(u(f,`Corte ${c.number}`,y))}async function _(r,a,s={}){let{data:l,error:f}=await t.from(`customer_payments`).select(`*, customers(name, tax_id), payment_methods(name), payment_allocations(amount, accounts_receivable(number, balance))`).eq(`id`,r).single();if(f)throw f;let p=await o(l.company_id,l.branch_id),m=String(p.settings.timezone??`America/Managua`),{data:h}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,l.user_id).maybeSingle(),{data:g}=await t.rpc(`customer_credit`,{p_customer:l.customer_id}),_=l.payment_allocations??[],v=`
    ${s.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${l.status===`anulado`?`<div class="c b">*** ANULADO ***</div>`:``}
    <div class="c b">RECIBO DE ABONO # ${i(l.number)}</div>
    <div>FECHA: ${i(n(l.created_at,m))}</div>
    <div>RECIBIÓ: ${i(h?.full_name||h?.email||``)}</div>
    <div>CLIENTE: ${i(l.customers?.name)}</div>
    ${l.customers?.tax_id?`<div>RUC/CÉD.: ${i(l.customers.tax_id)}</div>`:``}
    <div>F. PAGO: ${i(l.payment_methods?.name)}${l.reference?` (${i(l.reference)})`:``}</div>
    <hr><div class="b">APLICADO A</div><table>
      ${_.map(t=>`<tr><td>${i(t.accounts_receivable?.number)}</td><td class="r">${e(t.amount,a)}</td></tr>`).join(``)}
      <tr class="grand"><td>ABONO.........</td><td class="r">${e(l.amount,a)}</td></tr>
      ${g?`<tr><td>SALDO ACTUAL</td><td class="r">${e(g.balance,a)}</td></tr>`:``}
    </table>
    ${l.notes?`<div class="pre">${i(l.notes)}</div>`:``}
    <br>${c}
    <div class="c pre">${i(p.settings.ticket_footer||`GRACIAS POR SU PAGO`)}</div>
    <div class="sign">FIRMA DE QUIEN RECIBE</div>`;d(u(p,l.number,v))}async function v(a,s,l={}){let{data:p,error:m}=await t.from(`layaways`).select(`*, layaway_items(*), layaway_payments(number, amount, reference, created_at, payment_methods(name)), customers(tax_id, phone)`).eq(`id`,a).single();if(m)throw m;let h=await o(p.company_id,p.branch_id),g=String(h.settings.timezone??`America/Managua`),{data:_}=await t.from(`profiles`).select(`full_name,email`).eq(`id`,p.user_id).maybeSingle(),v=[...p.layaway_items].sort((e,t)=>e.line_no-t.line_no),y=[...p.layaway_payments].sort((e,t)=>e.created_at.localeCompare(t.created_at)),b=y.reduce((e,t)=>e+Number(t.amount),0),x=`
    ${l.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${p.status===`cancelado`?`<div class="c b">*** CANCELADO ***</div>`:``}
    ${p.status===`liquidado`?`<div class="c b">*** LIQUIDADO ***</div>`:``}
    <div class="c b">APARTADO # ${i(p.number)}</div>
    <div>FECHA: ${i(n(p.created_at,g))}</div>
    <div>ATENDIÓ: ${i(_?.full_name||_?.email||``)}</div>
    <div>CLIENTE: ${i(p.customer_name)}</div>
    ${p.customers?.phone?`<div>TEL.: ${i(p.customers.phone)}</div>`:``}
    ${f(v,s)}
    <table>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${e(p.total,s)}</td></tr>
    </table><hr><div class="b">PAGOS</div><table>
      ${y.map(t=>`<tr><td>${i(r(t.created_at))} ${i(t.payment_methods?.name)}</td><td class="r">${e(t.amount,s)}</td></tr>`).join(``)}
      <tr><td>PAGADO</td><td class="r">${e(b,s)}</td></tr>
      <tr class="grand"><td>SALDO</td><td class="r">${e(Math.max(0,Number(p.total)-b),s)}</td></tr>
    </table>
    ${p.status===`vigente`?`<div class="b">LIQUIDAR A MÁS TARDAR: ${i(r(p.due_date))}</div>`:``}
    ${p.status===`cancelado`&&Number(p.refund_amount)>0?`<div>REEMBOLSADO: ${e(p.refund_amount,s)}</div>`:``}
    ${p.notes?`<div class="pre">${i(p.notes)}</div>`:``}
    <br>${c}
    <div class="c">CONSERVE ESTE COMPROBANTE PARA RETIRAR SU MERCANCÍA</div>
    <div class="sign">FIRMA DEL CLIENTE</div>`;d(u(h,p.number,x))}export{h as a,v as i,_ as n,m as o,d as r,g as t};