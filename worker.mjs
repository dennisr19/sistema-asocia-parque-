import { DurableObject } from 'cloudflare:workers'
import { createApi } from './api.mjs'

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
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) {
      return env.DATABASE.getByName('association').fetch(request)
    }
    return env.ASSETS.fetch(request)
  }
}
