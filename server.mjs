import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { createApi } from './api.mjs'

const data = new URL('./data/', import.meta.url)
mkdirSync(data, { recursive: true })
const db = new DatabaseSync(new URL('parque.sqlite', data))
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
const api = createApi(db, operation => {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
})

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/manuel-antonio.jpg', ['manuel-antonio.jpg', 'image/jpeg']],
  ['/reportes-manuel-antonio.jpg', ['reportes-manuel-antonio.jpg', 'image/jpeg']],
  ['/guias-manuel-antonio.jpg', ['guias-manuel-antonio.jpg', 'image/jpeg']]
])
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (req.method === 'GET' && assets.has(url.pathname)) {
    const [file, type] = assets.get(url.pathname)
    res.writeHead(200, { 'Content-Type': type.startsWith('image/') ? type : type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
    res.end(readFileSync(new URL('./public/' + file, import.meta.url)))
    return
  }

  const options = { method: req.method, headers: req.headers }
  if (req.method === 'POST') {
    options.body = Readable.toWeb(req)
    options.duplex = 'half'
  }
  const response = await api(new Request(url, options))
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(await response.text())
}).listen(Number(process.env.PORT || 3000), '127.0.0.1', function () {
  console.log('Sistema local en http://127.0.0.1:' + this.address().port)
})
