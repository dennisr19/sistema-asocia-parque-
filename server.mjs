import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const data = new URL('./data/', import.meta.url)
mkdirSync(data, { recursive: true })
const db = new DatabaseSync(new URL('parque.sqlite', data))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS guides (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY, tour TEXT NOT NULL, day TEXT NOT NULL,
    customer TEXT NOT NULL, people INTEGER NOT NULL CHECK(people > 0),
    guide_id INTEGER NOT NULL REFERENCES guides(id), currency TEXT NOT NULL,
    fee INTEGER NOT NULL CHECK(fee > 0), cancelled INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id),
    day TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0),
    reference TEXT NOT NULL, UNIQUE(booking_id, reference)
  );
`)

const guideColumns = new Set(db.prepare('PRAGMA table_info(guides)').all().map(column => column.name))
for (const column of ['code', 'phone', 'email']) {
  if (!guideColumns.has(column)) db.exec(`ALTER TABLE guides ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`)
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS guides_code ON guides(code COLLATE NOCASE) WHERE code <> ''")
const bookingColumns = new Set(db.prepare('PRAGMA table_info(bookings)').all().map(column => column.name))
for (const column of ['group_name', 'customer_phone', 'customer_email', 'customer_currency', 'pickup_point']) {
  if (!bookingColumns.has(column)) db.exec(`ALTER TABLE bookings ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`)
}
if (!bookingColumns.has('customer_price')) db.exec('ALTER TABLE bookings ADD COLUMN customer_price INTEGER')
db.exec(`
  CREATE TABLE IF NOT EXISTS travelers (
    id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id),
    name TEXT NOT NULL, passport TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customer_payments (
    id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id),
    day TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), reference TEXT NOT NULL,
    UNIQUE(booking_id, reference)
  );
`)

const report = db.prepare(`
  SELECT b.*, g.name AS guide, COALESCE(SUM(p.amount), 0) AS paid,
    COALESCE((SELECT SUM(amount) FROM customer_payments WHERE booking_id=b.id),0) AS customer_paid
  FROM bookings b JOIN guides g ON g.id = b.guide_id
  LEFT JOIN payments p ON p.booking_id = b.id
  WHERE substr(b.day,1,7) = ?
  GROUP BY b.id ORDER BY b.day DESC, b.id DESC
`)
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/manuel-antonio.jpg', ['manuel-antonio.jpg', 'image/jpeg']]
])
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Costa_Rica' }).format(new Date())
function requireValue(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 })
}
function label(value, field) {
  requireValue(typeof value === 'string' && value.trim() && value.trim().length <= 160, `Revisa el campo ${field}.`)
  return value.trim()
}
function optionalLabel(value, field) {
  return value === undefined || (typeof value === 'string' && !value.trim()) ? '' : label(value, field)
}
function date(value) {
  const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value) : null
  requireValue(parsed && !Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === value, 'Ingresa una fecha válida.')
  return value
}
function cents(value) {
  requireValue(typeof value === 'string' && /^\d{1,9}(\.\d{1,2})?$/.test(value) && Number(value) > 0, 'Ingresa un monto positivo con hasta dos decimales.')
  return Math.round(Number(value) * 100)
}
function integer(value) {
  requireValue(typeof value === 'string' && /^[1-9]\d{0,8}$/.test(value), 'Ingresa un número entero positivo.')
  return Number(value)
}
async function body(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    requireValue(raw.length <= 131072, 'La reserva supera el tamaño permitido.')
  }
  let value
  try { value = JSON.parse(raw) } catch { requireValue(false, 'Datos inválidos.') }
  requireValue(value && typeof value === 'object' && !Array.isArray(value), 'Datos inválidos.')
  return value
}
function store(action, input) {
  if (action === 'guides' || action === 'edit-guide') {
    const id = action === 'edit-guide' ? integer(input.guide_id) : 0
    const name = label(input.name, 'nombre')
    const code = optionalLabel(input.code, 'código interno')
    const phone = optionalLabel(input.phone, 'teléfono')
    const email = optionalLabel(input.email, 'correo')
    requireValue(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Ingresa un correo válido.')
    requireValue(!db.prepare(`
      SELECT 1 FROM guides WHERE id <> ? AND
      (name = ? COLLATE NOCASE OR (code <> '' AND code = ? COLLATE NOCASE))
    `).get(id, name, code), 'Ya existe un guía con ese nombre o código.')
    if (id) {
      requireValue(db.prepare('UPDATE guides SET name=?, code=?, phone=?, email=? WHERE id=?').run(name, code, phone, email, id).changes, 'El guía no existe.')
    } else {
      db.prepare('INSERT INTO guides(name,code,phone,email) VALUES (?,?,?,?)').run(name, code, phone, email)
    }
    return
  }
  if (action === 'bookings') {
    requireValue(['CRC', 'USD'].includes(input.currency), 'Selecciona una moneda.')
    const guide = integer(input.guide_id)
    requireValue(db.prepare('SELECT 1 FROM guides WHERE id=?').get(guide), 'Selecciona un guía registrado.')
    const people = integer(input.people)
    const customerPrice = input.customer_price ? cents(input.customer_price) : null
    const customerCurrency = input.customer_currency || input.currency
    requireValue(['CRC', 'USD'].includes(customerCurrency), 'Selecciona la moneda del cliente.')
    const email = optionalLabel(input.customer_email, 'correo del cliente')
    requireValue(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Ingresa un correo válido.')
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = db.prepare(`
        INSERT INTO bookings(tour,day,customer,people,guide_id,currency,fee,group_name,
          customer_phone,customer_email,customer_currency,customer_price,pickup_point) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(label(input.tour, 'tour'), date(input.day), label(input.customer, 'titular'), people, guide,
        input.currency, cents(input.fee), optionalLabel(input.group_name, 'grupo'),
        optionalLabel(input.customer_phone, 'teléfono del cliente'), email, customerCurrency, customerPrice,
        optionalLabel(input.pickup_point, 'punto de recogida'))
      const id = Number(result.lastInsertRowid)
      saveTravelers(id, people, input.travelers)
      if (input.customer_amount || input.customer_reference || input.customer_day) {
        recordCustomerPayment(id, input.customer_day, input.customer_amount, input.customer_reference)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return
  }
  const id = integer(input.booking_id)
  db.exec('BEGIN IMMEDIATE')
  try {
    const booking = db.prepare(`
      SELECT b.*, COALESCE(SUM(p.amount),0) AS paid FROM bookings b
      LEFT JOIN payments p ON p.booking_id=b.id WHERE b.id=? GROUP BY b.id
    `).get(id)
    requireValue(booking && !booking.cancelled, 'La reserva no está activa.')
    if (action === 'pickup') {
      db.prepare('UPDATE bookings SET pickup_point=? WHERE id=?')
        .run(optionalLabel(input.pickup_point, 'punto de recogida'), id)
    } else if (action === 'booking-details') {
      const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM customer_payments WHERE booking_id=?').get(id).total
      const price = input.customer_price ? cents(input.customer_price) : null
      requireValue(['CRC','USD'].includes(input.customer_currency), 'Selecciona la moneda del cliente.')
      requireValue(!paid || (price >= paid && input.customer_currency === booking.customer_currency),
        'Con abonos registrados, el precio debe cubrir lo abonado y conservar la moneda.')
      const email = optionalLabel(input.customer_email,'correo del cliente')
      requireValue(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Ingresa un correo válido.')
      db.prepare(`
        UPDATE bookings SET group_name=?,customer=?,customer_phone=?,customer_email=?,customer_currency=?,customer_price=? WHERE id=?
      `).run(optionalLabel(input.group_name,'grupo'),label(input.customer,'titular'),optionalLabel(input.customer_phone,'teléfono'),email,input.customer_currency,price,id)
      saveTravelers(id, booking.people, input.travelers)
    } else if (action === 'cancel') {
      requireValue(booking.paid === 0 && !db.prepare('SELECT 1 FROM customer_payments WHERE booking_id=?').get(id), 'Solo se pueden cancelar reservas sin pagos registrados.')
      db.prepare('UPDATE bookings SET cancelled=1 WHERE id=?').run(id)
    } else if (action === 'customer-payment') {
      recordCustomerPayment(id, input.day, input.amount, input.reference)
    } else {
      const day = date(input.day)
      const amount = cents(input.amount)
      const reference = label(input.reference, 'referencia')
      requireValue(day <= today(), 'La fecha del pago no puede ser futura.')
      requireValue(!db.prepare('SELECT 1 FROM payments WHERE booking_id=? AND reference=?').get(id, reference), 'Esa referencia ya está registrada para esta reserva.')
      requireValue(amount <= booking.fee - booking.paid, 'El monto supera el saldo pendiente.')
      db.prepare('INSERT INTO payments(booking_id, day, amount, reference) VALUES (?,?,?,?)').run(id, day, amount, reference)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
function saveTravelers(id, people, travelers = []) {
  requireValue(Array.isArray(travelers) && travelers.length <= people, 'Revisa la cantidad de viajeros con pasaporte.')
  db.prepare('DELETE FROM travelers WHERE booking_id=?').run(id)
  const insert = db.prepare('INSERT INTO travelers(booking_id,name,passport) VALUES (?,?,?)')
  for (const traveler of travelers) {
    requireValue(traveler && typeof traveler === 'object', 'Revisa los viajeros.')
    insert.run(id,label(traveler.name,'nombre del viajero'),label(traveler.passport,'pasaporte'))
  }
}
function recordCustomerPayment(id, dayValue, amountValue, referenceValue) {
  const paymentDay = date(dayValue)
  const amount = cents(amountValue)
  const reference = label(referenceValue, 'referencia del cliente')
  const booking = db.prepare(`
    SELECT customer_price, COALESCE((SELECT SUM(amount) FROM customer_payments WHERE booking_id=?),0) AS paid
    FROM bookings WHERE id=?
  `).get(id, id)
  requireValue(paymentDay <= today(), 'La fecha del pago no puede ser futura.')
  requireValue(booking.customer_price !== null && amount <= booking.customer_price - booking.paid, 'El abono supera el saldo del cliente o falta registrar su precio.')
  requireValue(!db.prepare('SELECT 1 FROM customer_payments WHERE booking_id=? AND reference=?').get(id, reference), 'Esa referencia ya está registrada para el cliente.')
  db.prepare('INSERT INTO customer_payments(booking_id,day,amount,reference) VALUES (?,?,?,?)').run(id,paymentDay,amount,reference)
}
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const send = (status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  try {
    if (req.method === 'GET' && assets.has(url.pathname)) {
      const [file, type] = assets.get(url.pathname)
      res.writeHead(200, { 'Content-Type': type.startsWith('image/') ? type : type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
      res.end(readFileSync(new URL('./public/' + file, import.meta.url)))
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/report') {
      const month = url.searchParams.get('month') || today().slice(0,7)
      requireValue(/^\d{4}-(0[1-9]|1[0-2])$/.test(month), 'Selecciona un mes válido.')
      return send(200, {
        month, today: today(), bookings: report.all(month),
        guides: db.prepare('SELECT * FROM guides ORDER BY name').all(),
        payments: db.prepare(`
          SELECT p.*, b.tour, b.currency, b.day AS tour_day, b.guide_id, g.name AS guide
          FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN guides g ON g.id=b.guide_id
          WHERE substr(p.day,1,7)=? OR substr(b.day,1,7)=? ORDER BY p.day DESC, p.id DESC
        `).all(month, month)
      })
    }
    if (req.method === 'GET' && url.pathname === '/api/guide') {
      const id = integer(url.searchParams.get('id'))
      const guide = db.prepare('SELECT * FROM guides WHERE id=?').get(id)
      if (!guide) return send(404, { error: 'El guía no existe.' })
      return send(200, {
        guide,
        bookings: db.prepare(`
          SELECT b.*, COALESCE(SUM(p.amount),0) AS paid FROM bookings b
          LEFT JOIN payments p ON p.booking_id=b.id WHERE b.guide_id=?
          GROUP BY b.id ORDER BY b.day DESC,b.id DESC
        `).all(id),
        payments: db.prepare(`
          SELECT p.*, b.tour, b.currency FROM payments p JOIN bookings b ON b.id=p.booking_id
          WHERE b.guide_id=? ORDER BY p.day DESC,p.id DESC
        `).all(id)
      })
    }
    if (req.method === 'GET' && url.pathname === '/api/booking') {
      const id = integer(url.searchParams.get('id'))
      const booking = db.prepare('SELECT id FROM bookings WHERE id=?').get(id)
      if (!booking) return send(404, { error: 'La reserva no existe.' })
      return send(200, {
        travelers: db.prepare('SELECT name, passport FROM travelers WHERE booking_id=? ORDER BY id').all(id),
        payments: db.prepare('SELECT * FROM customer_payments WHERE booking_id=? ORDER BY day DESC,id DESC').all(id)
      })
    }
    const action = url.pathname.slice(5)
    if (req.method === 'POST' && url.pathname.startsWith('/api/') && ['guides','edit-guide','bookings','booking-details','pickup','payments','customer-payment','cancel'].includes(action)) {
      requireValue(req.headers['content-type'] === 'application/json', 'Formato de datos inválido.')
      store(action, await body(req))
      return send(201, { ok: true })
    }
    send(404, { error: 'Página no encontrada.' })
  } catch (error) {
    if (!error.status) console.error(error)
    send(error.status || 500, { error: error.status ? error.message : 'No se pudo completar la operación.' })
  }
}).listen(Number(process.env.PORT || 3000), '127.0.0.1', function () {
  console.log(`Sistema local en http://127.0.0.1:${this.address().port}`)
})
