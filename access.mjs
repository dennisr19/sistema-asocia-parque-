import { createRemoteJWKSet, jwtVerify } from 'jose'

let cachedIssuer
let cachedKeys

export async function checkAccess(request, env) {
  const issuer = env.ACCESS_ISSUER?.trim()
  const audience = env.ACCESS_AUD?.trim()
  const allowed = (env.ACCESS_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean)

  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '') || !audience || !allowed.length) {
    return 503
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!token) return 401

  if (cachedIssuer !== issuer) {
    cachedKeys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
    cachedIssuer = issuer
  }

  try {
    const { payload } = await jwtVerify(token, cachedKeys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp']
    })
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : ''
    return allowed.includes(email) ? 200 : 403
  } catch {
    return 401
  }
}
