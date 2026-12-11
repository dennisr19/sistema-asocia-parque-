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

const report = db.prepare(`
  SELECT b.*, g.name AS guide, COALESCE(SUM(p.amount), 0) AS paid
  FROM bookings b JOIN guides g ON g.id = b.guide_id
  LEFT JOIN payments p ON p.booking_id = b.id
  WHERE substr(b.day,1,7) = ?
  GROUP BY b.id ORDER BY b.day DESC, b.id DESC
`)
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']]
])
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Costa_Rica' }).format(new Date())
function requireValue(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 })
}
function label(value, field) {
  requireValue(typeof value === 'string' && value.trim() && value.trim().length <= 160, `Revisa el campo ${field}.`)
  return value.trim()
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
    if (raw.length > 8192) break
  }
  let value
  try { value = JSON.parse(raw) } catch { requireValue(false, 'Datos inválidos.') }
  requireValue(value && typeof value === 'object' && !Array.isArray(value), 'Datos inválidos.')
  return value
}
function store(action, input) {
  if (action === 'guides') {
    db.prepare('INSERT INTO guides(name) VALUES (?) ON CONFLICT DO NOTHING').run(label(input.name, 'nombre'))
    return
  }
  if (action === 'bookings') {
    requireValue(['CRC', 'USD'].includes(input.currency), 'Selecciona una moneda.')
    const guide = integer(input.guide_id)
    requireValue(db.prepare('SELECT 1 FROM guides WHERE id=?').get(guide), 'Selecciona un guía registrado.')
    db.prepare('INSERT INTO bookings(tour, day, customer, people, guide_id, currency, fee) VALUES (?,?,?,?,?,?,?)')
      .run(label(input.tour, 'tour'), date(input.day), label(input.customer, 'titular'), integer(input.people), guide, input.currency, cents(input.fee))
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
    if (action === 'cancel') {
      requireValue(booking.paid === 0, 'Solo se pueden cancelar reservas sin abonos.')
      db.prepare('UPDATE bookings SET cancelled=1 WHERE id=?').run(id)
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
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const send = (status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  try {
    if (req.method === 'GET' && assets.has(url.pathname)) {
      const [file, type] = assets.get(url.pathname)
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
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
    const action = url.pathname.slice(5)
    if (req.method === 'POST' && url.pathname.startsWith('/api/') && ['guides','bookings','payments','cancel'].includes(action)) {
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
