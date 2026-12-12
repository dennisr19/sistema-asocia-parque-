const $ = (id) => document.getElementById(id)
const esc = (value) => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])
const money = (amount, currency) => new Intl.NumberFormat('es-CR', { style: 'currency', currency }).format(amount / 100)
const date = (value) => value.split('-').reverse().join('/')
let report
let action
let paymentGuide
let loadId = 0

async function api(path, values) {
  const options = values && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }
  const response = await fetch(path, options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}
async function load() {
  const id = ++loadId
  const data = await api('/api/report?' + new URLSearchParams({ month: $('month').value }))
  if (id !== loadId) return
  report = data
  $('month').value = report.month
  updateMonthShortcuts()
  for (const id of ['guide-filter', 'report-guide']) {
    const select = $(id)
    const value = select.value
    select.innerHTML = '<option value="">Todos</option>' + guideOptions()
    select.value = report.guides.some(guide => String(guide.id) === value) ? value : ''
  }
  dayOptions('report-day', report.bookings.filter(row => !row.cancelled))
  dayOptions('payment-day', monthPayments())
  render()
}
function dayOptions(id, rows) {
  const field = $(id)
  const selected = field.value
  const days = [...new Set(rows.map(row => row.day))].sort()
  field.innerHTML = '<option value="">Todo el mes</option>' + days.map(day => `<option value="${day}">${date(day)}</option>`).join('')
  field.value = days.includes(selected) ? selected : ''
}
function guideOptions() {
  return report.guides.map(guide => `<option value="${guide.id}">${esc(guide.name)}</option>`).join('')
}
function status(booking) {
  if (booking.cancelled) return 'Cancelado'
  if (booking.fee === booking.paid) return 'Pagado'
  return booking.paid ? 'Abonado' : 'Pendiente'
}
const balance = booking => booking.cancelled ? 0 : booking.fee - booking.paid
function bookingOrder(a, b, today) {
  const aPast = a.day < today
  const bPast = b.day < today
  if (aPast !== bPast) return Number(aPast) - Number(bPast)
  const byDate = aPast ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)
  return byDate || b.id - a.id
}
const visible = () => report.bookings.filter(booking =>
  (!$('status').value || status(booking) === $('status').value) &&
  (!$('guide-filter').value || String(booking.guide_id) === $('guide-filter').value))
  .sort((a, b) => bookingOrder(a, b, report.today))
const empty = (columns, message) => `<tr><td class="empty" colspan="${columns}">${message}</td></tr>`
const monthPayments = () => report.payments.filter(payment => payment.day.startsWith(report.month))
function render() {
  const selected = $('operation-day').value
  $('operation-day').value = selected.startsWith(report.month) ? selected :
    report.today.startsWith(report.month) ? report.today : report.month + '-01'
  $('hero-date').dateTime = $('operation-day').value
  $('hero-date').textContent = new Intl.DateTimeFormat('es-CR', { dateStyle: 'long', timeZone: 'UTC' })
    .format(new Date($('operation-day').value))
  const agenda = report.bookings.filter(row => row.day === $('operation-day').value)
  const active = agenda.filter(row => !row.cancelled)
  const summary = [
    ['Reservas activas', active.length],
    ['Guías asignados', new Set(active.map(row => row.guide_id)).size],
    ['Personas reservadas', active.reduce((sum, row) => sum + row.people, 0)],
    ['Reservas pagadas', active.filter(row => !balance(row)).length],
    ['Reservas con saldo', active.filter(balance).length]
  ]
  $('metrics').innerHTML = summary.map(([label, value]) => `<div class="card"><span>${label}</span><strong>${value}</strong></div>`).join('')
  $('agenda').innerHTML = agenda.map(row => `<tr><td>#${row.id}</td>
    <td>${esc(row.tour)}<small>${esc(row.group_name || row.customer)}</small></td>
    <td class="pickup-cell">${row.pickup_point ? `<span>${esc(row.pickup_point)}</span>` : '<span class="pickup-empty">Sin definir</span>'}
      ${row.cancelled ? '' : `<button class="pickup-link" data-action="pickup" data-id="${row.id}"
        aria-label="${row.pickup_point ? 'Editar' : 'Agregar'} punto de recogida de la reserva ${row.id}">${row.pickup_point ? 'Editar' : 'Agregar'}</button>`}</td>
    <td>${esc(row.guide)}</td>
    <td>${row.people}</td><td>${money(balance(row),row.currency)}</td><td>${stateTag(status(row))}</td>
    <td><button class="secondary" data-action="detail" data-id="${row.id}">Ver reserva</button></td></tr>`).join('') ||
    empty(8, 'No hay tours programados para esta fecha.')
  renderDirectory()
  $('bookings').innerHTML = visible().map(row => {
    const state = status(row)
    return `<tr><td>${date(row.day)}</td><td>${esc(row.tour)}<small>#${row.id} · ${esc(row.group_name || row.customer)}</small></td>
      <td>${row.people}</td><td>${esc(row.guide)}</td><td>${money(row.fee, row.currency)}</td><td>${money(balance(row), row.currency)}</td>
      <td><span class="tag ${state.toLowerCase()}">${state}</span></td><td>
        <button class="secondary" data-action="detail" data-id="${row.id}">Ver reserva</button>
        ${balance(row) ? `<button data-action="payments" data-id="${row.id}">Pagar al guía</button>` : ''}
        ${row.paid ? `<button class="secondary" data-action="history" data-id="${row.id}">Historial</button>` : ''}
        ${!row.cancelled && !row.paid && !row.customer_paid ? `<button class="secondary" data-action="cancel" data-id="${row.id}">Cancelar</button>` : ''}
      </td></tr>`
  }).join('') || empty(8, 'No hay reservas para esta selección.')
  renderReport()
}
function open(type, title, fields, submit = 'Guardar') {
  action = type
  paymentGuide = undefined
  $('form-title').textContent = title
  $('fields').innerHTML = fields
  $('form-error').textContent = ''
  $('save').textContent = submit
  $('save').hidden = !type
  $('editor').classList.toggle('wide', type === 'bookings')
  $('editor').classList.remove('reservation-detail')
  $('editor').showModal()
}
const field = (label, name, options = 'maxlength="160"') => `<label>${label}<input name="${name}" required ${options}></label>`
const optionalField = (label, name, type = 'text', value = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="160"></label>`
function openGuideEditor(guide) {
  open(guide ? 'edit-guide' : 'guides', guide ? 'Editar guía' : 'Nuevo guía',
    (guide ? `<input type="hidden" name="guide_id" value="${guide.id}">` : '') +
    field('Nombre completo','name',`maxlength="160" value="${esc(guide?.name || '')}"`) +
    optionalField('Código interno','code','text',guide?.code) +
    optionalField('Teléfono','phone','tel',guide?.phone) +
    optionalField('Correo','email','email',guide?.email))
}
$('new-guide').onclick = () => openGuideEditor()
const currencyField = (label, name) => `<label>${label}<select name="${name}"><option>CRC</option><option>USD</option></select></label>`
const amountOptions = 'type="number" min="0.01" max="999999999.99" step="0.01"'
const travelerFields = `<fieldset><legend>Viajeros y pasaportes</legend><div id="traveler-list"></div>
  <button type="button" class="secondary" id="add-traveler">Agregar viajero</button></fieldset>`
function configureTravelers(travelers = []) {
  function addTraveler(person = {}) {
    $('traveler-list').insertAdjacentHTML('beforeend', `<div class="form-grid traveler">
      ${field('Nombre del viajero','traveler_name',`maxlength="160" value="${esc(person.name || '')}"`)}
      ${field('Número de pasaporte','traveler_passport',`maxlength="160" value="${esc(person.passport || '')}"`)}
      <button type="button" class="secondary remove-traveler">Quitar</button></div>`)
  }
  travelers.forEach(addTraveler)
  $('add-traveler').onclick = () => {
    addTraveler()
    $('traveler-list').lastElementChild.querySelector('input').focus()
  }
  $('traveler-list').onclick = event => event.target.closest('.remove-traveler')?.closest('.traveler').remove()
}
function openBooking(assignedGuide) {
  if (!report) return
  if (!report.guides.length) {
    openGuideEditor()
    return
  }
  const day = $('operation-day').value || report.today
  open('bookings',assignedGuide ? 'Asignar grupo al guía' : 'Nueva reserva',
    `<fieldset><legend>Tour y grupo</legend><div class="form-grid">` +
    field('Tour','tour') + field('Fecha del tour','day',`type="date" value="${day}"`) +
    (assignedGuide ? field('Nombre o código del grupo','group_name') : optionalField('Nombre o código del grupo','group_name')) +
    field('Cantidad de personas','people','type="number" min="1" max="999999999" value="1"') +
    optionalField('Punto de recogida','pickup_point') +
    `</div></fieldset><fieldset><legend>Asignación y honorarios del guía</legend><div class="form-grid">
      <label>Guía<select name="guide_id" required><option value="">Selecciona un guía</option>${guideOptions()}</select></label>` +
    field('Honorarios del guía','fee',amountOptions) + currencyField('Moneda de honorarios','currency') +
    `</div></fieldset><fieldset><legend>Cliente y precio</legend><div class="form-grid">` +
    field('Titular de la reserva','customer') + optionalField('Teléfono del cliente','customer_phone','tel') +
    optionalField('Correo del cliente','customer_email','email') +
    `<label>Precio total al cliente<input name="customer_price" ${amountOptions}></label>` +
    currencyField('Moneda del precio','customer_currency') +
    `</div></fieldset><fieldset><legend>Pago inicial del cliente (opcional)</legend><div class="form-grid">
      <label>Monto abonado<input name="customer_amount" ${amountOptions}></label>
      <label>Fecha del pago<input name="customer_day" type="date" max="${report.today}"></label>` +
    optionalField('Referencia del pago','customer_reference') +
    '</div></fieldset>' + travelerFields)
  if (assignedGuide) $('form').elements.guide_id.value = String(assignedGuide)
  configureTravelers()
}
$('new-booking').onclick = () => openBooking()
$('close').onclick = () => $('editor').close()
function bookingAction(event) {
  const button = event.target.closest('button[data-action]')
  if (!button) return
  const row = report.bookings.find(booking => booking.id === Number(button.dataset.id))
  const id = `<input type="hidden" name="booking_id" value="${row.id}">`
  if (button.dataset.action === 'detail') {
    openBookingDetail(row).catch(showError)
  } else if (button.dataset.action === 'pickup') {
    openPickupEditor(row)
  } else if (button.dataset.action === 'cancel') {
    open('cancel','Cancelar reserva',`${id}<p>Confirma la cancelación de la reserva #${row.id}.</p>`,'Cancelar reserva')
  } else if (button.dataset.action === 'history') {
    open(null,'Historial de pagos',`<p>Reserva #${row.id} · ${esc(row.guide)}</p><ul>${report.payments.filter(item => item.booking_id === row.id).map(item =>
      `<li>${date(item.day)} · ${money(item.amount,item.currency)} · ${esc(item.reference)}</li>`).join('')}</ul>`)
  } else {
    openGuidePayment(row)
  }
}
function openGuidePayment(row, guide) {
  const due = balance(row)
  open('payments','Registrar pago al guía',
    `<input type="hidden" name="booking_id" value="${row.id}">
    <p><strong>${esc(guide?.name || row.guide)}</strong><br>
    Reserva #${row.id} · ${esc(row.group_name || row.customer)} · ${date(row.day)}<br>
    Saldo por pagar: ${money(due,row.currency)}</p>` +
    field('Fecha de pago','day',`type="date" value="${report.today}" max="${report.today}"`) +
    field('Monto','amount',`type="number" min="0.01" max="${due/100}" step="0.01" value="${decimal(due)}"`) +
    field('Referencia o número de recibo','reference'))
  paymentGuide = guide
}
$('bookings').onclick = $('agenda').onclick = bookingAction
function openPickupEditor(row) {
  open('pickup', 'Punto de recogida', `<input type="hidden" name="booking_id" value="${row.id}">
    <p>Reserva #${row.id} · ${esc(row.group_name || row.customer)}</p>` +
    optionalField('Lugar de recogida','pickup_point','text',row.pickup_point))
}
async function openBookingDetail(row) {
  open(null,`Reserva #${row.id}`,'<p>Cargando la reserva…</p>')
  $('editor').classList.add('wide', 'reservation-detail')
  const details = await api('/api/booking?id=' + row.id)
  if (!$('editor').open || $('form-title').textContent !== `Reserva #${row.id}`) return
  const hasPrice = row.customer_price !== null
  const due = row.cancelled || !hasPrice ? 0 : row.customer_price - row.customer_paid
  const clientState = row.cancelled ? 'Cancelado' : !hasPrice ? 'Sin precio' :
    due === 0 ? 'Pagado' : row.customer_paid ? 'Abonado' : 'Pendiente'
  const guidePayments = report.payments.filter(payment => payment.booking_id === row.id)
  const tourDate = new Intl.DateTimeFormat('es-CR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(row.day))
  $('fields').innerHTML = `
    <section class="reservation-overview">
      <div class="reservation-section-heading"><h3>${esc(row.tour)}</h3>${stateTag(row.cancelled ? 'Cancelado' : 'Activa')}</div>
      <dl class="reservation-facts">
        <div><dt>Fecha del tour</dt><dd>${tourDate}</dd></div>
        <div><dt>Grupo</dt><dd>${esc(row.group_name || row.customer)} · ${row.people} personas</dd></div>
        <div><dt>Guía asignado</dt><dd>${esc(row.guide)}</dd></div>
        <div><dt>Punto de recogida</dt><dd>${esc(row.pickup_point || 'Sin definir')}
        ${row.cancelled ? '' : '<button type="button" class="pickup-link" id="edit-pickup">Editar</button>'}</dd></div>
      </dl>
    </section>
    <div class="reservation-finances">
      <section class="reservation-section">
        <div class="reservation-section-heading"><h3>Pago del cliente</h3>${stateTag(clientState)}</div>
        <p class="reservation-contact">${esc(row.customer)}
          ${[row.customer_phone,row.customer_email].filter(Boolean).map(value => '<small>' + esc(value) + '</small>').join('')}</p>
        <dl class="reservation-amounts">
          <div><dt>Precio total</dt><dd>${hasPrice ? money(row.customer_price,row.customer_currency) : 'Sin registrar'}</dd></div>
          <div><dt>Cobrado</dt><dd>${hasPrice ? money(row.customer_paid,row.customer_currency) : '—'}</dd></div>
          <div><dt>Por cobrar</dt><dd>${hasPrice ? money(due,row.customer_currency) : '—'}</dd></div>
        </dl>
        ${due > 0 ? '<button type="button" id="customer-payment">Registrar abono</button>' : ''}
        ${paymentHistory(details.payments,row.customer_currency)}
      </section>
      <section class="reservation-section">
        <div class="reservation-section-heading"><h3>Pago al guía</h3>${stateTag(status(row))}</div>
        <p class="reservation-contact">${esc(row.guide)}</p>
        <dl class="reservation-amounts">
          <div><dt>Honorarios</dt><dd>${money(row.fee,row.currency)}</dd></div>
          <div><dt>Pagado</dt><dd>${money(row.paid,row.currency)}</dd></div>
          <div><dt>Por pagar</dt><dd>${money(balance(row),row.currency)}</dd></div>
        </dl>
        ${paymentHistory(guidePayments,row.currency)}
      </section>
    </div>
    <section class="reservation-section">
      <div class="reservation-section-heading"><h3>Viajeros y pasaportes</h3>
        ${row.cancelled ? '' : '<button type="button" class="secondary" id="edit-booking-details">Editar cliente y viajeros</button>'}
      </div>
      <p class="reservation-contact">${details.travelers.length} de ${row.people} viajeros con pasaporte registrado</p>
      ${details.travelers.length ? `<details><summary>Ver pasaportes</summary><div class="scroll">
        <table><thead><tr><th>Viajero</th><th>Número de pasaporte</th></tr></thead><tbody>${details.travelers.map(person =>
          `<tr><td>${esc(person.name)}</td><td>${esc(person.passport)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    </section>`
  if ($('edit-pickup')) $('edit-pickup').onclick = () => {
    $('editor').close()
    openPickupEditor(row)
  }
  if ($('edit-booking-details')) $('edit-booking-details').onclick = () => {
    $('editor').close()
    open('booking-details',`Editar reserva #${row.id}`,`<input type="hidden" name="booking_id" value="${row.id}"><div class="form-grid">` +
      field('Titular de la reserva','customer',`maxlength="160" value="${esc(row.customer)}"`) +
      optionalField('Nombre o código del grupo','group_name','text',row.group_name) +
      optionalField('Teléfono del cliente','customer_phone','tel',row.customer_phone) +
      optionalField('Correo del cliente','customer_email','email',row.customer_email) +
      `<label>Precio total al cliente<input name="customer_price" ${amountOptions} value="${row.customer_price === null ? '' : decimal(row.customer_price)}"></label>` +
      currencyField('Moneda del precio','customer_currency') + '</div>' + travelerFields)
    $('editor').classList.add('wide')
    $('form').elements.customer_currency.value = row.customer_currency || row.currency
    configureTravelers(details.travelers)
  }
  if ($('customer-payment')) $('customer-payment').onclick = () => {
    $('editor').close()
    open('customer-payment','Registrar abono del cliente',`<input type="hidden" name="booking_id" value="${row.id}">
      <p>Por cobrar: ${money(due,row.customer_currency)}</p>` +
      field('Fecha del pago','day',`type="date" value="${report.today}" max="${report.today}"`) +
      field('Monto','amount',`type="number" min="0.01" step="0.01" max="${due/100}"`) +
      field('Referencia','reference'))
  }
}
function paymentHistory(payments, currency) {
  if (!payments.length) return '<p class="reservation-contact">Sin pagos registrados.</p>'
  return `<details><summary>Historial de pagos (${payments.length})</summary><ul class="reservation-payment-list">${payments.map(payment =>
    `<li><strong>${money(payment.amount,currency)}</strong><span>${date(payment.day)} · ${esc(payment.reference)}</span></li>`).join('')}</ul></details>`
}
$('form').onsubmit = async event => {
  event.preventDefault()
  if (!action || $('save').disabled) return
  const operation = action
  const returnGuide = paymentGuide
  $('save').disabled = true
  const data = new FormData(event.currentTarget)
  const values = Object.fromEntries(data)
  if (operation === 'bookings' || operation === 'booking-details') {
    const passports = data.getAll('traveler_passport')
    values.travelers = data.getAll('traveler_name').map((name, index) => ({ name, passport: passports[index] }))
    delete values.traveler_name
    delete values.traveler_passport
  }
  try {
    await api('/api/' + operation, values)
    if (operation === 'bookings') {
      $('operation-day').value = values.day
      $('month').value = values.day.slice(0,7)
      location.hash = 'reservas'
    }
    $('editor').close()
    $('notice').textContent = 'Cambios guardados.'
    await load().catch(showError)
    if (returnGuide) {
      await guideHistory(returnGuide).catch(showError)
    } else if (operation === 'customer-payment' || operation === 'booking-details') {
      const row = report.bookings.find(row => String(row.id) === values.booking_id)
      if (row) await openBookingDetail(row).catch(showError)
    }
  } catch (error) {
    $('form-error').textContent = error.message
  } finally {
    $('save').disabled = false
  }
}
function showError(error) { $('notice').textContent = error.message }
$('month').onchange = () => load().catch(showError)
$('status').onchange = $('guide-filter').onchange = () => { if (report) render() }

const currencies = ['CRC', 'USD']
const decimal = amount => (amount / 100).toFixed(2)
const currencyTotals = (rows, amount) => currencies.map(currency =>
  rows.reduce((sum, row) => sum + (row.currency === currency ? amount(row) : 0), 0))
const visualTotals = amounts => amounts.map((amount, index) => money(amount, currencies[index])).join('<br>')
const stateTag = state => `<span class="tag ${state.split(' ')[0].toLowerCase()}">${state}</span>`

const pages = {
  inicio: ['Operación diaria', ''],
  reservas: ['Reservas', 'Registra los tours, asigna guías y controla los pagos.'],
  guias: ['Guías', 'Consulta el directorio de guías de la asociación.'],
  reportes: ['Reportes', 'Consulta pagos, saldos pendientes y actividad por periodo.']
}
const reportViews = {
  resumen: ['Resumen', ''],
  guias: ['Reporte por guía', 'Saldo pendiente de las reservas del periodo seleccionado.'],
  dias: ['Reporte por día', 'Los guías se cuentan una vez por fecha de tour. Los saldos reflejan los abonos registrados a la fecha.'],
  pagos: ['Pagos realizados', 'Movimientos por fecha de pago, incluidos los correspondientes a tours de otros meses.']
}
let reportType = 'resumen'
let reportCsv = []
const costaRicaHour = new Intl.DateTimeFormat('es-CR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Costa_Rica' })
function updateGreeting() {
  if ($('view-inicio').hidden) return
  const hour = Number(costaRicaHour.format(new Date()))
  $('page-title').textContent = hour < 5 || hour >= 18 ? 'Buenas noches' : hour < 12 ? 'Buenos días' : 'Buenas tardes'
}
function route() {
  const [page, type] = location.hash.slice(1).split('/')
  const current = Object.hasOwn(pages, page) ? page : 'inicio'
  reportType = Object.hasOwn(reportViews, type) ? type : 'resumen'
  for (const key of Object.keys(pages)) {
    $('view-' + key).hidden = current !== key
    const link = document.querySelector(`.sidebar nav a[href="#${key}"]`)
    if (current === key) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  $('page-title').textContent = pages[current][0]
  $('page-description').textContent = pages[current][1]
  $('page-description').hidden = !pages[current][1]
  $('page-header').classList.toggle('park-header', current === 'inicio')
  document.body.dataset.page = current
  $('hero-date').hidden = current !== 'inicio'
  updateGreeting()
  $('period').hidden = current === 'guias' || current === 'inicio'
  $('month-shortcuts').hidden = current !== 'reportes'
  $('new-booking').hidden = current === 'guias' || current === 'reportes'
  if (report) renderReport()
}

function groupBy(rows, key) {
  const groups = new Map()
  for (const row of rows) {
    const id = key(row)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(row)
  }
  return groups
}
function groupStatus(rows) {
  if (!rows.some(balance)) return 'Pagado'
  return rows.some(row => row.paid > 0) ? 'Abonado' : 'Pendiente'
}
function guideGroups(rows) {
  return [...groupBy(rows, row => row.guide_id).values()].map(bookings => ({
    guide: bookings[0].guide,
    state: groupStatus(bookings),
    bookings,
    due: currencyTotals(bookings, balance)
  })).sort((a, b) => a.guide.localeCompare(b.guide, 'es'))
}
function ranking(groups, score = rows => rows.length) {
  return [...groups].map(([label, rows]) => ({ label, value: score(rows) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)
}
function renderRanking(id, entries, label, format = value => value) {
  $(id).innerHTML = entries.length ? `<ul class="rank-list">${entries.map(entry => `
    <li><div class="rank-label"><span>${esc(format(entry.label))}</span><strong>${entry.value} <small>${label(entry.value)}</small></strong></div>
      <progress aria-label="${esc(format(entry.label))}" value="${entry.value}" max="${entries[0].value}"></progress></li>`).join('')}</ul>` :
    '<p class="rank-empty">Sin actividad en este periodo.</p>'
}
function renderOverview() {
  const active = report.bookings.filter(row => !row.cancelled)
  const payments = monthPayments()
  const tourRanks = ranking(groupBy(active, row => row.tour))
  const guideRanks = ranking(groupBy(active, row => row.guide_id))
  const dayRanks = ranking(groupBy(active, row => row.day), rows => new Set(rows.map(row => row.guide_id)).size)
  const moneyLines = amounts => amounts.map((amount, index) =>
    `<span>${money(amount, currencies[index])}</span>`).join('')
  const metrics = [
    ['Reservas activas', active.length, 'reservas'],
    ['Guías asignados', new Set(active.map(row => row.guide_id)).size, 'guias'],
    ['Pagado durante el mes', moneyLines(currencyTotals(payments, row => row.amount)), 'pagos'],
    ['Por pagar a guías', moneyLines(currencyTotals(active, balance)), 'saldo']
  ]
  $('report-kpis').innerHTML = metrics.map(([label, value, key]) =>
    `<div class="report-kpi panel" data-metric="${key}"><span>${label}</span><strong>${value}</strong></div>`).join('')
  const settled = active.filter(row => !balance(row)).length
  $('report-highlight').hidden = !active.length
  $('report-highlight').innerHTML = active.length ? `<strong>${settled} de ${active.length} reservas activas están liquidadas.</strong>
    <span>El tour con más reservas es <strong>${esc(tourRanks[0].label)}</strong> (${tourRanks[0].value}).</span>` : ''
  const reservationLabel = n => n === 1 ? 'reserva' : 'reservas'
  const guideNames = new Map(report.guides.map(guide => [guide.id, guide.name]))
  renderRanking('rank-tours', tourRanks, reservationLabel)
  renderRanking('rank-guides', guideRanks, reservationLabel, id => guideNames.get(id))
  renderRanking('rank-days', dayRanks, n => n === 1 ? 'guía' : 'guías', date)
  const followup = [
    ['Reservas canceladas', report.bookings.filter(row => row.cancelled).length],
    ['Reservas sin pago', active.filter(row => !row.paid).length],
    ['Reservas con abono', active.filter(row => row.paid && balance(row)).length],
    ['Personas reservadas', active.reduce((sum, row) => sum + row.people, 0)]
  ]
  $('report-followup').innerHTML = followup.map(([label, value]) => `<div><strong>${value}</strong><span>${label}</span></div>`).join('')
  $('report-all').innerHTML = `Ver reservas del periodo (${report.bookings.length}) <span aria-hidden="true">→</span>`
}
function drawReport(headers, rows, csvHeaders, csvRows) {
  $('report-head').innerHTML = '<tr>' + headers.map(label => `<th scope="col">${label}</th>`).join('') + '</tr>'
  $('report-body').innerHTML = rows.map(row => '<tr>' + row.map(value => `<td>${value}</td>`).join('') + '</tr>').join('') ||
    empty(headers.length, 'No hay resultados para este periodo y los filtros seleccionados.')
  reportCsv = [csvHeaders, ...csvRows]
}
function renderReport() {
  const overview = reportType === 'resumen'
  const daily = reportType === 'dias'
  const cash = reportType === 'pagos'
  $('report-title').textContent = reportViews[reportType][0]
  $('report-description').textContent = reportViews[reportType][1]
  $('report-day-field').hidden = !daily
  $('payment-day-field').hidden = !cash
  $('report-status-field').hidden = !daily
  $('guide-payment-field').hidden = reportType !== 'guias'
  $('report-overview').hidden = !overview
  $('report-table').hidden = overview
  $('report-detail').hidden = !daily
  for (const link of document.querySelectorAll('[data-report]')) {
    if (link.dataset.report === reportType) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  if (overview) {
    renderOverview()
    return
  }
  const guide = $('report-guide').value
  const state = $('report-status').value
  const day = $('report-day').value
  const matchesGuide = row => !guide || String(row.guide_id) === guide
  if (cash) {
    const paymentDay = $('payment-day').value
    const payments = monthPayments().filter(row => matchesGuide(row) && (!paymentDay || row.day === paymentDay))
    const headers = ['Fecha de pago', 'Guía', 'Reserva', 'Tour', 'Fecha del tour', 'Referencia', 'Moneda', 'Monto']
    drawReport(headers, payments.map(row => [
      date(row.day), esc(row.guide), '#' + row.booking_id, esc(row.tour), date(row.tour_day), esc(row.reference), row.currency, money(row.amount, row.currency)
    ]), headers, payments.map(row => [
      row.day, row.guide, row.booking_id, row.tour, row.tour_day, row.reference, row.currency, decimal(row.amount)
    ]))
    return
  }
  const bookings = report.bookings.filter(row => !row.cancelled && matchesGuide(row) && (!daily || !day || row.day === day))
  if (!daily) {
    const filter = $('guide-payment').value
    const groups = guideGroups(bookings).map(group => ({ ...group, pending: group.due.some(Boolean) }))
      .filter(group => !filter || group.pending === (filter === 'pending'))
    const paymentState = group => group.pending ? 'Pendiente de pago' : 'Pagado'
    drawReport(
      ['Guía', 'Monto a pagar', 'Estado de pago'],
      groups.map(group => [
        `<strong>${esc(group.guide)}</strong>`,
        group.due.map((amount, index) => amount ? money(amount, currencies[index]) : '').filter(Boolean).join('<br>') || '0',
        stateTag(paymentState(group))
      ]),
      ['Guía', 'Monto a pagar CRC', 'Monto a pagar USD', 'Estado de pago'],
      groups.map(group => [group.guide, ...group.due.map(decimal), paymentState(group)])
    )
    return
  }
  const moneyHeaders = ['Pagado CRC', 'Pagado USD', 'Por pagar CRC', 'Por pagar USD']
  const daySummaries = [...groupBy(bookings, row => row.day)].map(([day, rows]) => {
    const groups = guideGroups(rows).filter(group => !state || group.state === state)
    const included = groups.flatMap(group => group.bookings)
    return {
      day, groups, included,
      paid: currencyTotals(included, row => row.paid),
      due: currencyTotals(included, balance)
    }
  }).filter(entry => entry.groups.length)
  const states = ['Pagado', 'Abonado', 'Pendiente']
  const names = (entry, state) => entry.groups.filter(group => group.state === state).map(group => group.guide)
  drawReport(
    ['Fecha del tour', 'Guías', 'Guías liquidados', 'Guías con abono', 'Guías sin pago', 'Pagado a la fecha', 'Por pagar'],
    daySummaries.map(entry => [
      `<button class="secondary" data-day="${entry.day}">${date(entry.day)}</button>`, entry.groups.length,
      ...states.map(state => names(entry, state).map(esc).join('<br>') || '—'),
      visualTotals(entry.paid), visualTotals(entry.due)
    ]),
    ['Fecha del tour', 'Total de guías', 'Guías liquidados', 'Guías con abono', 'Guías sin pago', ...moneyHeaders],
    daySummaries.map(entry => [
      entry.day, entry.groups.length, ...states.map(state => names(entry, state).join(' / ')),
      ...entry.paid.map(decimal), ...entry.due.map(decimal)
    ])
  )
  const detail = daySummaries.flatMap(entry => entry.included)
  $('detail-title').textContent = day ? 'Reservas del ' + date(day) : 'Detalle de reservas del reporte'
  $('detail-body').innerHTML = detail.map(row => `<tr>
    <td>${date(row.day)}</td><td>#${row.id}${row.group_name ? '<small>' + esc(row.group_name) + '</small>' : ''}</td><td>${esc(row.tour)}</td><td>${esc(row.guide)}</td>
    <td>${money(row.fee, row.currency)}</td><td>${money(row.paid, row.currency)}</td>
    <td>${money(balance(row), row.currency)}</td><td>${stateTag(status(row))}</td></tr>`).join('') ||
    empty(8, 'No hay reservas para esta selección.')
}

function downloadCsv(filename, rows) {
  const csvCell = value => {
    const text = String(value)
    return '"' + (/^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"'
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

$('export').onclick = () => {
  if (!report) return
  downloadCsv(`reservas-${report.month}.csv`, [
    ['Reserva','Fecha','Tour','Grupo','Titular','Punto de recogida','Personas','Guía','Moneda','Honorarios','Pagado','Saldo','Estado'],
    ...visible().map(row => [row.id,row.day,row.tour,row.group_name,row.customer,row.pickup_point,row.people,row.guide,row.currency,
      decimal(row.fee),decimal(row.paid),decimal(balance(row)),status(row)])
  ])
}
$('report-export').onclick = () => {
  if (report) downloadCsv(`reporte-${reportType}-${report.month}.csv`, reportCsv)
}
for (const id of ['report-guide','report-status','report-day','payment-day','guide-payment']) {
  $(id).onchange = () => { if (report) renderReport() }
}
function renderDirectory() {
  const query = $('guide-search').value.trim().toLocaleLowerCase('es')
  $('directory').innerHTML = report.guides.filter(guide =>
    `${guide.name} ${guide.code}`.toLocaleLowerCase('es').includes(query)).map(guide =>
    `<tr><td><span class="guide-name"><span class="guide-initials" aria-hidden="true">${esc(guide.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('es'))}</span><strong>${esc(guide.name)}</strong></span></td><td>${esc(guide.code || '—')}</td>
    <td>${[guide.phone,guide.email].filter(Boolean).map(esc).join('<br>') || '—'}</td>
    <td><button data-guide="${guide.id}" data-task="assign">Asignar grupo</button>
    <button class="secondary" data-guide="${guide.id}" data-task="history">Ficha e historial</button>
    <button class="secondary" data-guide="${guide.id}" data-task="edit">Editar</button></td></tr>`).join('') ||
    empty(4, query ? 'No se encontraron guías.' : 'Todavía no hay guías registrados.')
}
async function guideHistory(guide) {
  open(null,guide.name,'<p>Cargando historial…</p>')
  $('editor').classList.add('wide')
  const result = await api('/api/guide?id=' + guide.id)
  if (!$('editor').open || $('form-title').textContent !== guide.name) return
  const contact = [guide.code,guide.phone,guide.email].filter(Boolean).map(esc).join(' · ')
  const payable = result.bookings.filter(balance).sort((a,b) => bookingOrder(a,b,report.today))
  const bookingById = new Map(result.bookings.map(row => [row.id,row]))
  const bookingLabel = row => `#${row.id} · ${row.group_name || row.customer}`
  const paymentControls = payable.length ? `<div class="guide-payment-controls">
      <label>Reserva con saldo<select id="guide-payment-booking">${payable.map(row =>
        `<option value="${row.id}">${esc(bookingLabel(row))} · ${date(row.day)} · ${money(balance(row),row.currency)}</option>`).join('')}</select></label>
      <button type="button" id="register-guide-payment">Registrar pago</button>
    </div>` : '<p class="reservation-contact">Este guía no tiene reservas con saldo pendiente.</p>'
  $('fields').innerHTML = `${contact ? '<p>' + contact + '</p>' : ''}
    <p><strong>Por pagar en todas sus reservas:</strong> ${visualTotals(currencyTotals(result.bookings,balance)).replace('<br>',' · ')}</p>
    <h3>Grupos y reservas</h3><div class="scroll"><table><thead><tr><th>Fecha</th><th>Reserva y grupo</th><th>Tour</th>
      <th>Personas</th><th>Honorarios</th><th>Pagado</th><th>Por pagar</th><th>Estado</th></tr></thead><tbody>` +
    (result.bookings.map(row => `<tr><td>${date(row.day)}</td><td>#${row.id} · ${esc(row.group_name || row.customer)}</td>
      <td>${esc(row.tour)}</td><td>${row.people}</td><td>${money(row.fee,row.currency)}</td>
      <td>${money(row.paid,row.currency)}</td><td>${money(balance(row),row.currency)}</td><td>${stateTag(status(row))}</td></tr>`).join('') ||
      empty(8,'Este guía aún no tiene reservas asignadas.')) + `</tbody></table></div>
    <h3>Pagos al guía</h3>${paymentControls}
    <div class="scroll"><table><thead><tr><th>Fecha de pago</th><th>Reserva y grupo</th><th>Tour</th><th>Referencia</th><th>Monto</th></tr></thead><tbody>` +
    (result.payments.map(row => `<tr><td>${date(row.day)}</td><td>${esc(bookingLabel(bookingById.get(row.booking_id)))}</td><td>${esc(row.tour)}</td>
      <td>${esc(row.reference)}</td><td>${money(row.amount,row.currency)}</td></tr>`).join('') || empty(5,'Sin pagos registrados.')) +
    '</tbody></table></div>'
  if ($('register-guide-payment')) $('register-guide-payment').onclick = () => {
    const row = bookingById.get(Number($('guide-payment-booking').value))
    if (!row || !balance(row)) return
    $('editor').close()
    openGuidePayment(row, guide)
  }
}
$('guide-search').oninput = () => { if (report) renderDirectory() }
$('directory').onclick = event => {
  const button = event.target.closest('button[data-guide]')
  if (!button) return
  const guide = report.guides.find(guide => String(guide.id) === button.dataset.guide)
  if (button.dataset.task === 'assign') openBooking(guide.id)
  else if (button.dataset.task === 'edit') openGuideEditor(guide)
  else guideHistory(guide).catch(showError)
}
function selectOperationDay(value) {
  if (!report || !value) return
  $('operation-day').value = value
  if (value.startsWith(report.month)) render()
  else changeMonth(value.slice(0,7))
}
$('operation-day').onchange = () => selectOperationDay($('operation-day').value)
$('operation-today').onclick = () => { if (report) selectOperationDay(report.today) }
$('report-body').onclick = event => {
  const button = event.target.closest('button[data-day]')
  if (!button) return
  $('report-day').value = button.dataset.day
  renderReport()
  $('report-day').focus()
}
addEventListener('hashchange', route)
function shiftedMonth(month, offset) {
  const [year, number] = month.split('-').map(Number)
  const index = year * 12 + number - 1 + offset
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`
}
function updateMonthShortcuts() {
  const current = report.today.slice(0, 7)
  $('current-month').setAttribute('aria-pressed', report.month === current)
  $('previous-month').setAttribute('aria-pressed', report.month === shiftedMonth(current, -1))
  $('month-back').disabled = report.month <= '0001-01'
  $('month-forward').disabled = report.month >= '9999-12'
}
function changeMonth(month) {
  $('month').value = month
  load().catch(showError)
}
$('current-month').onclick = () => { if (report) changeMonth(report.today.slice(0, 7)) }
$('previous-month').onclick = () => { if (report) changeMonth(shiftedMonth(report.today.slice(0, 7), -1)) }
$('month-back').onclick = () => { if (report) changeMonth(shiftedMonth($('month').value || report.month, -1)) }
$('month-forward').onclick = () => { if (report) changeMonth(shiftedMonth($('month').value || report.month, 1)) }
route()
setInterval(updateGreeting, 60_000)
load().catch(showError)
