import { DurableObject } from 'cloudflare:workers'
import { createApi } from './api.mjs'
import { checkAccess } from './access.mjs'

export class ParkDatabase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    const { storage } = ctx
    const sql = storage.sql
    const database = {
      exec: query => sql.exec(query),
      prepare(query) {
        return {
          get: (...parameters) => sql.exec(query, ...parameters).next().value,
          all: (...parameters) => sql.exec(query, ...parameters).toArray(),
          run: (...parameters) => { sql.exec(query, ...parameters) }
        }
      }
    }
    this.api = storage.transactionSync(() =>
      createApi(database, operation => storage.transactionSync(operation)))
  }

  fetch(request) {
    return this.api(request)
  }
}

export default {
  async fetch(request, env) {
    const status = await checkAccess(request, env)
    if (status !== 200) {
      const error = status === 503 ? 'El acceso web aún no está configurado.' :
        status === 403 ? 'Este correo no está autorizado.' : 'Inicia sesión con Cloudflare Access.'
      return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
    }

    if (new URL(request.url).pathname.startsWith('/api/')) {
      return env.DATABASE.getByName('association').fetch(request)
    }
    const asset = await env.ASSETS.fetch(request)
    const headers = new Headers(asset.headers)
    headers.set('Cache-Control', 'private, no-store')
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers })
  }
}
