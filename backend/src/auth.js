import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { OAuth2Client } from 'google-auth-library'

// Never fall back to a secret that is visible in the source code: anyone could
// sign their own admin token with it.
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex')
if (!process.env.JWT_SECRET) {
  console.warn('JWT_SECRET is not set: using a random one, so logins end when the server restarts.')
}
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false
  const [salt, key] = stored.split(':')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(hash, 'hex'))
}

export function isAdminEmail(email) {
  if (!email) return false
  const list = (process.env.ADMIN_EMAILS || 'admin@cinenepal.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  return list.includes(email.trim().toLowerCase())
}

export async function verifyGoogleToken(idToken) {
  const ticket = await googleClient.verifyIdToken({
    idToken,
    audience: process.env.GOOGLE_CLIENT_ID,
  })
  const payload = ticket.getPayload()
  if (!payload.email || !payload.email_verified) {
    throw new Error('Google account has no verified email')
  }
  return {
    name: payload.name || payload.email.split('@')[0],
    email: payload.email.trim().toLowerCase(),
    picture: payload.picture || null,
  }
}

export function signToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  )
}

export function verifyToken(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' })
  }

  try {
    req.user = jwt.verify(token, JWT_SECRET)
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
}

export function isAdmin(req, res, next) {
  verifyToken(req, res, () => {
    if (req.user.role !== 'admin' && !isAdminEmail(req.user.email)) {
      return res.status(403).json({ error: 'Admin access required' })
    }
    next()
  })
}
