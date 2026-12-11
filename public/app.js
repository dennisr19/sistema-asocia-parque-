const $ = (id) => document.getElementById(id)
const esc = (value) => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])
const money = (amount, currency) => new Intl.NumberFormat('es-CR', { style: 'currency', currency }).format(amount / 100)
const date = (value) => value.split('-').reverse().join('/')
let report
let action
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
  const guide = $('guide-filter').value
  $('guide-filter').innerHTML = '<option value="">Todos</option>' + guideOptions()
  $('guide-filter').value = guide
  render()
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
const visible = () => report.bookings.filter(booking =>
  (!$('status').value || status(booking) === $('status').value) &&
  (!$('guide-filter').value || String(booking.guide_id) === $('guide-filter').value))
const empty = (columns, message) => `<tr><td colspan="${columns}">${message}</td></tr>`
const monthPayments = () => report.payments.filter(payment => payment.day.startsWith(report.month))
function render() {
  const active = report.bookings.filter(booking => !booking.cancelled)
  const payments = monthPayments()
  const total = (rows, currency, amount) => rows.filter(row => row.currency === currency).reduce((sum, row) => sum + amount(row), 0)
  const paired = (rows, amount) => ['CRC', 'USD'].map(currency => money(total(rows, currency, amount), currency)).join(' · ')
  const summary = [
    ['Reservas activas', active.length],
    ['Personas reservadas', active.reduce((sum, row) => sum + row.people, 0)],
    ['Reservas pagadas', active.filter(row => !balance(row)).length],
    ['Reservas con saldo', active.filter(balance).length],
    ['Saldo de tours del mes', paired(active, balance)],
    ['Pagos efectuados en el mes', paired(payments, row => row.amount)]
  ]
  $('metrics').innerHTML = summary.map(([label, value]) => `<div class="card"><span>${label}</span><strong>${value}</strong></div>`).join('')
  $('bookings').innerHTML = visible().map(row => {
    const state = status(row)
    return `<tr><td>${date(row.day)}</td><td>${esc(row.tour)}<small>#${row.id} · ${esc(row.customer)}</small></td>
      <td>${row.people}</td><td>${esc(row.guide)}</td><td>${money(row.fee, row.currency)}</td><td>${money(balance(row), row.currency)}</td>
      <td><span class="tag ${state.toLowerCase()}">${state}</span></td><td>
        ${balance(row) ? `<button data-action="payments" data-id="${row.id}">Abonar</button>` : ''}
        ${row.paid ? `<button class="secondary" data-action="history" data-id="${row.id}">Historial</button>` : ''}
        ${!row.cancelled && !row.paid ? `<button class="secondary" data-action="cancel" data-id="${row.id}">Cancelar</button>` : ''}
      </td></tr>`
  }).join('') || empty(8, 'No hay reservas para esta selección.')
  const tourRows = [...new Set(active.map(row => row.tour))].sort((a,b) => a.localeCompare(b,'es')).map(tour => {
    const reservations = active.filter(row => row.tour === tour)
    return `<tr><td>${esc(tour)}</td><td>${reservations.length}</td><td>${reservations.reduce((sum,row) => sum + row.people,0)}</td><td>${reservations.filter(balance).length}</td></tr>`
  })
  $('tours').innerHTML = tourRows.join('') || empty(4, 'No hay tours con reservas activas en este mes.')
  const summaryRows = report.guides.flatMap(guide => ['CRC', 'USD'].map(currency => {
    const reservations = active.filter(row => row.guide_id === guide.id && row.currency === currency)
    const transactions = payments.filter(row => row.guide_id === guide.id && row.currency === currency)
    if (!reservations.length && !transactions.length) return ''
    return `<tr><td>${esc(guide.name)}</td><td>${currency}</td><td>${reservations.filter(row => !balance(row)).length}</td>
      <td>${reservations.filter(balance).length}</td><td>${money(total(reservations,currency,balance),currency)}</td>
      <td>${money(total(transactions,currency,row => row.amount),currency)}</td></tr>`
  }))
  $('guides').innerHTML = summaryRows.join('') || empty(6, 'No hay actividad de guías en este periodo.')
  $('payments').innerHTML = payments.map(row => `<tr><td>${date(row.day)}</td><td>${esc(row.guide)}</td><td>#${row.booking_id}</td>
    <td>${esc(row.tour)}</td><td>${esc(row.reference)}</td><td>${money(row.amount,row.currency)}</td></tr>`).join('') || empty(6, 'No hay pagos registrados en este mes.')
}
function open(type, title, fields, submit = 'Guardar') {
  action = type
  $('form-title').textContent = title
  $('fields').innerHTML = fields
  $('form-error').textContent = ''
  $('save').textContent = submit
  $('save').hidden = !type
  $('editor').showModal()
}
const field = (label, name, options = 'maxlength="160"') => `<label>${label}<input name="${name}" required ${options}></label>`
$('new-guide').onclick = () => open('guides','Nuevo guía',field('Nombre','name'))
$('new-booking').onclick = () => {
  if (!report) return
  if (!report.guides.length) {
    open('guides','Registra el primer guía',field('Nombre','name'))
    return
  }
  const day = report.today.startsWith(report.month) ? report.today : report.month + '-01'
  open('bookings','Nueva reserva',
    field('Tour','tour') + field('Fecha del tour','day',`type="date" value="${day}"`) +
    field('Titular de la reserva','customer') + field('Personas','people','type="number" min="1" max="999999999" value="1"') +
    `<label>Guía<select name="guide_id" required><option value="">Selecciona un guía</option>${guideOptions()}</select></label>
    <label>Moneda<select name="currency"><option>CRC</option><option>USD</option></select></label>` +
    field('Honorarios del guía','fee','type="number" min="0.01" max="999999999.99" step="0.01"'))
}
$('close').onclick = () => $('editor').close()
$('bookings').onclick = event => {
  const button = event.target.closest('button[data-action]')
  if (!button) return
  const row = report.bookings.find(booking => booking.id === Number(button.dataset.id))
  const id = `<input type="hidden" name="booking_id" value="${row.id}">`
  if (button.dataset.action === 'cancel') {
    open('cancel','Cancelar reserva',`${id}<p>Confirma la cancelación de la reserva #${row.id}.</p>`,'Cancelar reserva')
  } else if (button.dataset.action === 'history') {
    open(null,'Historial de pagos',`<p>Reserva #${row.id} · ${esc(row.guide)}</p><ul>${report.payments.filter(item => item.booking_id === row.id).map(item =>
      `<li>${date(item.day)} · ${money(item.amount,item.currency)} · ${esc(item.reference)}</li>`).join('')}</ul>`)
  } else {
    open('payments','Registrar pago al guía',`${id}<p>Reserva #${row.id} · ${esc(row.guide)}<br>Saldo disponible ${money(balance(row),row.currency)}</p>` +
      field('Fecha de pago','day',`type="date" value="${report.today}" max="${report.today}"`) +
      field('Monto','amount',`type="number" min="0.01" max="${balance(row)/100}" step="0.01" value="${(balance(row)/100).toFixed(2)}"`) +
      field('Referencia o número de recibo','reference'))
  }
}
$('form').onsubmit = async event => {
  event.preventDefault()
  if (!action || $('save').disabled) return
  $('save').disabled = true
  const values = Object.fromEntries(new FormData(event.currentTarget))
  try {
    await api('/api/' + action, values)
    if (action === 'bookings') $('month').value = values.day.slice(0,7)
    $('editor').close()
    $('notice').textContent = 'Cambios guardados.'
    await load().catch(showError)
  } catch (error) {
    $('form-error').textContent = error.message
  } finally {
    $('save').disabled = false
  }
}
function showError(error) { $('notice').textContent = error.message }
$('month').onchange = () => load().catch(showError)
$('status').onchange = $('guide-filter').onchange = () => { if (report) render() }
$('export').onclick = () => {
  if (!report) return
  const csvCell = value => {
    const text = String(value)
    return '"' + (/^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"'
  }
  const rows = [
    ['Reserva','Fecha','Tour','Titular','Personas','Guía','Moneda','Honorarios','Pagado','Saldo','Estado'],
    ...visible().map(row => [row.id,row.day,row.tour,row.customer,row.people,row.guide,row.currency,
      (row.fee/100).toFixed(2),(row.paid/100).toFixed(2),(balance(row)/100).toFixed(2),status(row)])
  ]
  const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `reservas-${report.month}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
}
load().catch(showError)
