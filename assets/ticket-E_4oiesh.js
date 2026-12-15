import{ct as e,lt as t,mt as n,nt as r,st as i}from"./index-CTuf7Buh.js";var a=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),o=e=>Number.isInteger(Number(e))?String(Number(e)):Number(e).toFixed(3).replace(/0+$/,``);async function s(e,t){let[r,i,a]=await Promise.all([n.from(`companies`).select(`name,legal_name,tax_id,address,phone,logo_url`).eq(`id`,e).single(),n.from(`branches`).select(`name,address,phone`).eq(`id`,t).single(),n.from(`company_settings`).select(`ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone`).eq(`company_id`,e).single()]);for(let e of[r,i,a])if(e.error)throw e.error;return{company:r.data??{},branch:i.data??{},settings:a.data??{}}}var c={symbol:`US$`,decimals:2},l=`<div class="stars">********************************************************************</div>`,u=e=>String(e??``).normalize(`NFD`).replace(/[\u0300-\u036f]/g,``).replace(/\s+/g,` `).trim().toUpperCase(),d=()=>new URL(`./brand/logo-ticket.svg`,window.location.href).href;function f(e,t,n){let r=Number(e.settings.ticket_width_mm)===58?58:80,i=e.branch.address||e.company.address,o=e.branch.phone||e.company.phone,s=new Set,c=e=>{let t=u(e);return!t||s.has(t)?!1:(s.add(t),!0)},f=c(e.company.name)?e.company.name:null,p=c(e.company.legal_name)?e.company.legal_name:null,m=String(e.settings.ticket_header??``).split(`
`).filter(e=>c(e)),h=[`<div class="c"><img class="logo" src="${a(/^https?:\/\//.test(e.company.logo_url??``)?e.company.logo_url:d())}" alt=""></div>`,l,f?`<div class="c b">${a(f)}</div>`:``,p?`<div class="c">${a(p)}</div>`:``,e.company.tax_id?`<div class="c">RUC: ${a(e.company.tax_id)}</div>`:``,i?`<div class="c">${a(i)}</div>`:``,o?`<div class="c">TEL.: ${a(o)}</div>`:``,m.length?`<div class="c pre">${a(m.join(`
`))}</div>`:``,l].join(``);return`<!doctype html><html><head><meta charset="utf-8"><title>${a(t)}</title><style>
    @page { size: ${r}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${r-4}mm; font: ${r===58?12:13.5}px/1.3 "Courier New", monospace; color: #000; text-transform: uppercase; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .pre { white-space: pre-wrap; }
    .logo { width: 82%; max-height: 26mm; object-fit: contain; margin: 0 auto 2px; display: block; }
    .stars { overflow: hidden; white-space: nowrap; letter-spacing: 1px; margin: 2px 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 3px 0; }
    table { width: 100%; border-collapse: collapse; } td, th { vertical-align: top; padding: 0; font-weight: normal; }
    .grand td { font-weight: bold; font-size: 1.1em; padding-top: 2px; }
    .sign { margin-top: 12mm; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
  </style></head><body>${h}${n}</body></html>`}function p(e){let t=document.createElement(`iframe`);t.setAttribute(`aria-hidden`,`true`),t.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0`,document.body.appendChild(t);let n=t.contentDocument;n.open(),n.write(e),n.close();let r=Array.from(n.images),i=Promise.all(r.map(e=>e.complete?Promise.resolve():new Promise(t=>{e.onload=e.onerror=()=>t(null)})));Promise.race([i,new Promise(e=>setTimeout(e,1500))]).then(()=>setTimeout(()=>{t.contentWindow.focus(),t.contentWindow.print(),setTimeout(()=>t.remove(),2e3)},100))}function m(e,n){return`<hr><table>
    <tr><td colspan="3">NOMBRE DE ARTÍCULO</td></tr>
    <tr><td>CANT</td><td class="r">|PRECIO UNIT|</td><td class="r">IMPORTE</td></tr></table><hr>
    <table>${e.map(e=>`
    <tr><td colspan="3">${a(e.description)}</td></tr>
    <tr><td class="r" style="width:22%">${o(e.quantity)}</td><td class="r">${t(e.unit_price,n)}</td><td class="r">${t(Number(e.line_total)+Number(e.discount_amount),n)}</td></tr>
    ${Number(e.discount_amount)>0?`<tr><td></td><td class="r">DESC.</td><td class="r">-${t(e.discount_amount,n)}</td></tr>`:``}`).join(``)}</table><hr>`}function h(n,s,u,d,p={}){let h=String(n.settings.timezone??`America/Managua`),g=[...s.sale_items].sort((e,t)=>e.line_no-t.line_no),_=s.sale_payments,v=_.some(e=>e.kind===`credito`),y=Array.isArray(s.accounts_receivable)?s.accounts_receivable[0]:s.accounts_receivable,b=_.map(e=>e.payment_methods?.name).filter(Boolean).join(` + `),x=g.reduce((e,t)=>e+Number(t.quantity),0),S=`
    ${p.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${s.status===`anulada`?`<div class="c b">*** ANULADA ***</div>`:``}
    <div>${s.doc_type===`factura`?`FACTURA`:`TICKET`} # ${a(s.number)}</div>
    <div>CAJA # ${a(s.registers?.code)}</div>
    <div>CAJERO: ${a(u?.full_name||r(u?.email))}</div>
    <div>FECHA: ${a(e(s.created_at,h))}</div>
    <div>F. PAGO: ${a(b)}</div>
    <div>CLIENTE: ${a(s.customer_name)}</div>
    ${s.customer_tax_id?`<div>RUC/CÉD.: ${a(s.customer_tax_id)}</div>`:``}
    ${m(g,d)}
    <table>
      ${Number(s.discount_total)>0?`<tr><td>DESCUENTO</td><td class="r">-${t(s.discount_total,d)}</td></tr>`:``}
      <tr><td>SUBTOTAL</td><td class="r">${t(s.subtotal,d)}</td></tr>
      <tr><td>IVA</td><td class="r">${t(s.tax_total,d)}</td></tr>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${t(s.total,d)}</td></tr>
      ${_.map(e=>e.currency===`USD`?`<tr><td>${a(e.payment_methods?.name)} ${t(e.foreign_amount,c)}</td><td class="r">${t(e.amount,d)}</td></tr><tr><td colspan="2">  T/C ${t(e.exchange_rate,d)} por US$1</td></tr>`:`<tr><td>${a(e.payment_methods?.name)}${e.reference?` (${a(e.reference)})`:``}</td><td class="r">${t(e.amount,d)}</td></tr>`).join(``)}
      <tr><td>CAMBIO</td><td class="r">${t(s.change_amount,d)}</td></tr>
    </table>
    ${v&&y?.due_date?`<div class="b">VENCE EL CRÉDITO: ${a(i(y.due_date))}</div>`:``}
    <br><div>ARTÍCULOS VENDIDOS: ${o(x)}</div><br>
    ${l}${l}
    ${n.settings.fiscal_notes?`<div class="c pre">${a(n.settings.fiscal_notes)}</div>`:``}
    <div class="c pre">${a(n.settings.ticket_footer||`GRACIAS POR SU COMPRA`)}</div>
    ${s.doc_type===`factura`||v?`<div class="sign">FIRMA DEL CLIENTE</div>`:``}`;return f(n,`${s.number}`,S)}async function g(e,t,r={}){let{data:i,error:a}=await n.from(`sales`).select(`*, sale_items(*), sale_payments(amount, reference, kind, currency, foreign_amount, exchange_rate, payment_methods(name)), registers(code), accounts_receivable(due_date)`).eq(`id`,e).single();if(a)throw a;let o=await s(i.company_id,i.branch_id),{data:c}=await n.from(`profiles`).select(`full_name,email`).eq(`id`,i.user_id).maybeSingle();p(h(o,i,c,t,r))}async function _(r,i){let{data:o,error:c}=await n.from(`quotations`).select(`*`).eq(`id`,r).single();if(c)throw c;let l=await s(o.company_id,o.branch_id),u=String(l.settings.timezone??`America/Managua`),d=`
    <div class="c b">COTIZACIÓN ${a(o.number)}</div>
    <div>Fecha: ${a(e(o.created_at,u))}</div>
    <div>Válida hasta: ${a(o.valid_until)}</div>
    <div>Cliente: ${a(o.customer_name)}</div>
    ${m(o.items,i)}
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${t(o.subtotal,i)}</td></tr>
      ${Number(o.discount_total)>0?`<tr><td>Descuento</td><td class="r">-${t(o.discount_total,i)}</td></tr>`:``}
      <tr><td>IVA</td><td class="r">${t(o.tax_total,i)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${t(o.total,i)}</td></tr>
    </table><hr>
    <div class="c">Precios sujetos a cambio y a existencia.</div>`;p(f(l,o.number,d))}async function v(i,o){let{data:l,error:u}=await n.from(`cash_sessions`).select(`*, registers(code,name)`).eq(`id`,i).single();if(u)throw u;let d=await s(l.company_id,l.branch_id),m=String(d.settings.timezone??`America/Managua`),h=l.summary??(await n.rpc(`cash_session_summary`,{p_session:i})).data,{data:g}=await n.from(`profiles`).select(`full_name,email`).eq(`id`,l.user_id).maybeSingle(),_=(e,n)=>`<tr><td>${a(e)}</td><td class="r">${t(Number(n??0),o)}</td></tr>`,v=(e,n)=>`<tr><td>${a(e)}</td><td class="r">${t(Number(n??0),c)}</td></tr>`,y=Number(h.opening_usd??0)!==0||Number(h.expected_usd??0)!==0||Number(h.usd_sales??0)!==0||l.counted_usd!=null&&Number(l.counted_usd)!==0,b=`
    <div class="c b">CORTE DE CAJA · TURNO ${l.number}</div>
    <div>Caja: ${a(l.registers?.code)} · ${a(g?.full_name||r(g?.email))}</div>
    <div>Apertura: ${a(e(l.opened_at,m))}</div>
    ${l.closed_at?`<div>Cierre: ${a(e(l.closed_at,m))}</div>`:`<div class="b">TURNO ABIERTO (corte parcial)</div>`}
    <hr><table>
      ${_(`Fondo inicial`,h.opening_amount)}
      ${y&&h.change_given!=null?_(`Ventas cobradas en C$`,Number(h.cash_sales)+Number(h.change_given))+_(`Cambio entregado`,-h.change_given):_(`Ventas en efectivo (neto)`,h.cash_sales)}
      ${_(`Entradas de efectivo`,h.entradas)}
      ${_(`Salidas de efectivo`,-h.salidas)}
      ${_(`Devoluciones`,-h.devoluciones)}
      ${Number(h.abonos_cash??0)>0?_(`Abonos de clientes (efectivo)`,h.abonos_cash):``}
      ${Number(h.apartados_cash??0)>0?_(`Apartados (efectivo)`,h.apartados_cash):``}
      ${Number(h.ingresos_caja??0)>0?_(`Ingresos generales`,h.ingresos_caja):``}
      ${Number(h.gastos_caja??0)>0?_(`Gastos pagados de caja`,-h.gastos_caja):``}
      ${Number(h.pagos_proveedores??0)>0?_(`Pagos a proveedores`,-h.pagos_proveedores):``}
      <tr class="grand"><td>${y?`Córdobas esperados`:`Efectivo esperado`}</td><td class="r">${t(h.expected_cash,o)}</td></tr>
      ${l.counted_cash==null?``:_(y?`Córdobas contados`:`Efectivo contado`,l.counted_cash)+_(`Diferencia`,l.difference)}
    </table><hr>
    ${y?`<div class="b">Dólares (US$)</div><table>
      ${v(`Fondo inicial`,h.opening_usd)}
      ${v(`Ventas en dólares`,h.usd_sales)}
      ${Number(h.usd_entradas??0)>0?v(`Entradas`,h.usd_entradas):``}
      ${Number(h.usd_salidas??0)>0?v(`Salidas`,-h.usd_salidas):``}
      <tr class="grand"><td>Dólares esperados</td><td class="r">${t(h.expected_usd,c)}</td></tr>
      ${l.counted_usd==null?``:v(`Dólares contados`,l.counted_usd)+v(`Diferencia`,l.difference_usd)}
    </table><hr>`:``}
    <div class="b">Ventas por forma de pago</div><table>
      ${h.methods.map(e=>_(e.name,e.amount)).join(``)}
    </table><hr><table>
      <tr><td>Ventas</td><td class="r">${h.sales_count}</td></tr>
      ${_(`Total vendido`,h.sales_total)}
      <tr><td>Anuladas</td><td class="r">${h.voided_count}</td></tr>
      <tr><td>Devoluciones</td><td class="r">${h.returns_count}</td></tr>
    </table>
    ${l.notes?`<hr><div class="pre">${a(l.notes)}</div>`:``}
    <br><br><div class="c">_______________________<br>Firma</div>`;p(f(d,`Corte ${l.number}`,b))}async function y(i,o,c={}){let{data:u,error:d}=await n.from(`customer_payments`).select(`*, customers(name, tax_id), payment_methods(name), payment_allocations(amount, accounts_receivable(number, balance))`).eq(`id`,i).single();if(d)throw d;let m=await s(u.company_id,u.branch_id),h=String(m.settings.timezone??`America/Managua`),{data:g}=await n.from(`profiles`).select(`full_name,email`).eq(`id`,u.user_id).maybeSingle(),{data:_}=await n.rpc(`customer_credit`,{p_customer:u.customer_id}),v=u.payment_allocations??[],y=`
    ${c.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${u.status===`anulado`?`<div class="c b">*** ANULADO ***</div>`:``}
    <div class="c b">RECIBO DE ABONO # ${a(u.number)}</div>
    <div>FECHA: ${a(e(u.created_at,h))}</div>
    <div>RECIBIÓ: ${a(g?.full_name||r(g?.email))}</div>
    <div>CLIENTE: ${a(u.customers?.name)}</div>
    ${u.customers?.tax_id?`<div>RUC/CÉD.: ${a(u.customers.tax_id)}</div>`:``}
    <div>F. PAGO: ${a(u.payment_methods?.name)}${u.reference?` (${a(u.reference)})`:``}</div>
    <hr><div class="b">APLICADO A</div><table>
      ${v.map(e=>`<tr><td>${a(e.accounts_receivable?.number)}</td><td class="r">${t(e.amount,o)}</td></tr>`).join(``)}
      <tr class="grand"><td>ABONO.........</td><td class="r">${t(u.amount,o)}</td></tr>
      ${_?`<tr><td>SALDO ACTUAL</td><td class="r">${t(_.balance,o)}</td></tr>`:``}
    </table>
    ${u.notes?`<div class="pre">${a(u.notes)}</div>`:``}
    <br>${l}
    <div class="c pre">${a(m.settings.ticket_footer||`GRACIAS POR SU PAGO`)}</div>
    <div class="sign">FIRMA DE QUIEN RECIBE</div>`;p(f(m,u.number,y))}async function b(o,c,u={}){let{data:d,error:h}=await n.from(`layaways`).select(`*, layaway_items(*), layaway_payments(number, amount, reference, created_at, payment_methods(name)), customers(tax_id, phone)`).eq(`id`,o).single();if(h)throw h;let g=await s(d.company_id,d.branch_id),_=String(g.settings.timezone??`America/Managua`),{data:v}=await n.from(`profiles`).select(`full_name,email`).eq(`id`,d.user_id).maybeSingle(),y=[...d.layaway_items].sort((e,t)=>e.line_no-t.line_no),b=[...d.layaway_payments].sort((e,t)=>e.created_at.localeCompare(t.created_at)),x=b.reduce((e,t)=>e+Number(t.amount),0),S=`
    ${u.copy?`<div class="c b">*** REIMPRESIÓN ***</div>`:``}
    ${d.status===`cancelado`?`<div class="c b">*** CANCELADO ***</div>`:``}
    ${d.status===`liquidado`?`<div class="c b">*** LIQUIDADO ***</div>`:``}
    <div class="c b">APARTADO # ${a(d.number)}</div>
    <div>FECHA: ${a(e(d.created_at,_))}</div>
    <div>ATENDIÓ: ${a(v?.full_name||r(v?.email))}</div>
    <div>CLIENTE: ${a(d.customer_name)}</div>
    ${d.customers?.phone?`<div>TEL.: ${a(d.customers.phone)}</div>`:``}
    ${m(y,c)}
    <table>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${t(d.total,c)}</td></tr>
    </table><hr><div class="b">PAGOS</div><table>
      ${b.map(e=>`<tr><td>${a(i(e.created_at))} ${a(e.payment_methods?.name)}</td><td class="r">${t(e.amount,c)}</td></tr>`).join(``)}
      <tr><td>PAGADO</td><td class="r">${t(x,c)}</td></tr>
      <tr class="grand"><td>SALDO</td><td class="r">${t(Math.max(0,Number(d.total)-x),c)}</td></tr>
    </table>
    ${d.status===`vigente`?`<div class="b">LIQUIDAR A MÁS TARDAR: ${a(i(d.due_date))}</div>`:``}
    ${d.status===`cancelado`&&Number(d.refund_amount)>0?`<div>REEMBOLSADO: ${t(d.refund_amount,c)}</div>`:``}
    ${d.notes?`<div class="pre">${a(d.notes)}</div>`:``}
    <br>${l}
    <div class="c">CONSERVE ESTE COMPROBANTE PARA RETIRAR SU MERCANCÍA</div>
    <div class="sign">FIRMA DEL CLIENTE</div>`;p(f(g,d.number,S))}export{_ as a,b as i,y as n,g as o,p as r,v as t};