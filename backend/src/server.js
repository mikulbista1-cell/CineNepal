import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { db, formatMovie } from './db.js'
import {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  isAdmin,
  isAdminEmail,
  verifyGoogleToken,
} from './auth.js'
import {
  buildEsewaPayload,
  verifyEsewaResponse,
  buildSimulatedEsewaData,
  parseEsewaAmount,
  fetchEsewaStatus,
} from './esewa.js'
import { canSendEmail, sendOtpEmail } from './mailer.js'
import { initiateKhaltiPayment, lookupKhaltiPayment } from './khalti.js'
import { VALID_SHOWTIMES, parseShowDateTime, getShowError } from './showtime.js'

const app = express()
app.disable('x-powered-by')
const PORT = process.env.PORT || 5000
// Websites allowed to call this API. CORS_ORIGIN may hold several, comma separated.
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean)

// In development the Vite site may be opened by localhost or by this PC's Wi-Fi
// address, which changes from network to network.
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}):(5173|4173)$/

function isAllowedOrigin(origin) {
  if (ALLOWED_ORIGINS.includes(origin)) return true
  return process.env.NODE_ENV !== 'production' && DEV_ORIGIN.test(origin)
}

// The website address the customer is using, so payment gateways send them back to it
function getSiteUrl(req) {
  const origin = req.headers.origin
  return origin && isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0]
}

app.use(cors({
  origin: (origin, done) => done(null, Boolean(origin) && isAllowedOrigin(origin)),
  credentials: true,
}))
app.use(express.json())

// Lightweight gzip compression for larger JSON responses (zero extra deps)
app.use((req, res, next) => {
  const acceptEncoding = req.headers['accept-encoding'] || ''
  if (!acceptEncoding.includes('gzip')) return next()

  const originalJson = res.json.bind(res)
  res.json = (body) => {
    const json = JSON.stringify(body)
    if (json.length < 1024) {
      return originalJson(body)
    }

    const etag = `W/"${crypto.createHash('sha1').update(json).digest('base64url')}"`
    res.setHeader('ETag', etag)
    res.setHeader('Vary', 'Accept-Encoding')
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end()
    }

    const compressed = zlib.gzipSync(Buffer.from(json))
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Content-Encoding', 'gzip')
    res.setHeader('Content-Length', compressed.length)
    return res.end(compressed)
  }
  next()
})

// Reusable prepared statements & lightweight movies cache
const stmtAllMovies = db.prepare('SELECT * FROM movies WHERE isActive = 1 ORDER BY id ASC')
const stmtMovieById = db.prepare('SELECT * FROM movies WHERE id = ? AND isActive = 1')
const stmtSeatHolders = db.prepare(`
  SELECT bookingId, userId, status, seats FROM bookings
  WHERE movieId = ? AND showDate = ? AND showTime = ?
    AND (
      status = 'paid'
      OR (status = 'pending' AND hold_expires_at IS NOT NULL AND hold_expires_at > ?)
    )
`)
const stmtUserIdByEmail = db.prepare('SELECT id FROM users WHERE email = ?')
const stmtSignupById = db.prepare('SELECT * FROM signups WHERE id = ?')
const stmtBookingById = db.prepare('SELECT * FROM bookings WHERE bookingId = ?')

let moviesCache = null
function getCachedMovies() {
  if (!moviesCache) {
    moviesCache = stmtAllMovies.all().map(formatMovie)
  }
  return moviesCache
}
function invalidateMoviesCache() {
  moviesCache = null
}

// ─── HELPERS ──────────────────────────────────────────────
const VALID_ROWS = ['A', 'B', 'C', 'D', 'E']
const GOLD_ROWS = new Set(['D', 'E'])
const HOLD_MINUTES = 10
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD_LENGTH = 6

const OTP_MINUTES = 10
const OTP_MAX_ATTEMPTS = 5
const OTP_RESEND_SECONDS = 60
const OTP_MAX_PER_HOUR = 5
const OTP_SEND_ERROR = 'We could not send the code to this email. Please check the address and try again.'
const SIGNUP_ENDED_ERROR = 'This sign-up has ended. Please fill in the form again.'

function holdExpiry() {
  return new Date(Date.now() + HOLD_MINUTES * 60 * 1000).toISOString()
}

function createOtp() {
  return String(crypto.randomInt(1_000_000)).padStart(6, '0')
}

function otpExpiry() {
  return Date.now() + OTP_MINUTES * 60 * 1000
}

// What the website needs to show the "enter your code" step
function otpInfo(email) {
  return { email, emailed: canSendEmail, expiresInMinutes: OTP_MINUTES, resendInSeconds: OTP_RESEND_SECONDS }
}

// Limits codes per email, so nobody can flood an inbox or keep guessing. Returns null if allowed.
function getOtpLimitError(email) {
  const now = Date.now()
  db.prepare('DELETE FROM signups WHERE sentAt < ?').run(now - 60 * 60 * 1000)

  const { lastSentAt, total } = db
    .prepare('SELECT MAX(sentAt) AS lastSentAt, SUM(sendCount) AS total FROM signups WHERE email = ?')
    .get(email)
  if (!lastSentAt) return null
  if (total >= OTP_MAX_PER_HOUR) {
    return 'Too many codes were sent to this email. Please try again in an hour.'
  }
  const wait = Math.ceil((lastSentAt + OTP_RESEND_SECONDS * 1000 - now) / 1000)
  return wait > 0 ? `Please wait ${wait} seconds before asking for another code` : null
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)
}

function formatBooking(row) {
  if (!row) return null
  return {
    ...row,
    seats: JSON.parse(row.seats),
  }
}

function isValidSeat(seat) {
  if (typeof seat !== 'string') return false
  const match = seat.trim().toUpperCase().match(/^([A-E])([1-8])$/)
  return Boolean(match)
}

function calculateTotal(seats, is3D) {
  return seats.reduce((sum, seat) => {
    const row = seat.trim().toUpperCase()[0]
    const isGold = GOLD_ROWS.has(row)
    if (is3D) return sum + (isGold ? 550 : 450)
    return sum + (isGold ? 500 : 400)
  }, 0)
}

// Bookings that currently occupy seats for one show
function getSeatHolders(movieId, showDate, showTime) {
  return stmtSeatHolders
    .all(Number(movieId), showDate, showTime, new Date().toISOString())
    .map(formatBooking)
}

function getTakenSeats(movieId, showDate, showTime, excludeBookingId = null) {
  const holders = getSeatHolders(movieId, showDate, showTime)
  return [...new Set(holders.filter((b) => b.bookingId !== excludeBookingId).flatMap((b) => b.seats))]
}

// Checks shared by online and counter bookings. Sends the error itself and returns null.
function readBookingRequest(req, res) {
  const { movieId, showDate, seats } = req.body
  const showTime = req.body.time || req.body.showTime

  if (!movieId || !showDate || !showTime || !Array.isArray(seats) || seats.length === 0) {
    res.status(400).json({ error: 'movieId, showDate, time, and seats are required' })
    return null
  }

  const normalizedSeats = [...new Set(seats.map((s) => String(s).trim().toUpperCase()))].sort()
  if (!normalizedSeats.every(isValidSeat)) {
    res.status(400).json({ error: 'Invalid seat code (allowed: A1–E8)' })
    return null
  }

  const movie = stmtMovieById.get(Number(movieId))
  if (!movie) {
    res.status(404).json({ error: 'Movie not found' })
    return null
  }

  const showError = getShowError(movie, showDate, showTime)
  if (showError) {
    res.status(400).json({ error: showError })
    return null
  }

  return { movie, showDate, showTime, seats: normalizedSeats }
}

function ensureBookingPayable(booking, user, res) {
  if (!booking) {
    res.status(404).json({ error: 'Booking not found' })
    return false
  }

  const isOwner = booking.userId === user.id || booking.userEmail === user.email
  if (!isOwner) {
    res.status(403).json({ error: 'You can only pay for your own booking' })
    return false
  }

  if (booking.status !== 'pending') {
    res.status(400).json({ error: `Cannot pay for booking with status '${booking.status}'` })
    return false
  }

  const showStart = parseShowDateTime(booking.showDate, booking.showTime)
  if (!showStart || showStart <= new Date()) {
    res.status(400).json({ error: 'This show has already started, so it can no longer be paid for' })
    return false
  }

  const seats = JSON.parse(booking.seats)
  const taken = new Set(getTakenSeats(booking.movieId, booking.showDate, booking.showTime, booking.bookingId))
  const conflicts = seats.filter((s) => taken.has(s))
  if (conflicts.length > 0) {
    res.status(409).json({
      error: 'One or more seats from this booking are no longer available',
      conflicts,
    })
    return false
  }

  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE bookingId = ?').run(
    holdExpiry(),
    booking.bookingId
  )
  return true
}

function recordPaymentAttempt(booking, gateway, transactionUuid) {
  db.prepare(`
    INSERT INTO payments (bookingId, gateway, transactionUuid, amount) VALUES (?, ?, ?, ?)
  `).run(booking.bookingId, gateway, transactionUuid, booking.totalAmount)
  db.prepare('UPDATE bookings SET transactionUuid = ?, paymentMethod = ? WHERE bookingId = ?').run(
    transactionUuid,
    gateway,
    booking.bookingId
  )
}

function findPayment(transactionUuid) {
  return db.prepare('SELECT * FROM payments WHERE transactionUuid = ?').get(String(transactionUuid))
}

// Called once a gateway has confirmed the money. Safe to call twice (page refresh).
function settlePayment(payment, refId, res) {
  const booking = stmtBookingById.get(payment.bookingId)

  if (payment.status !== 'completed') {
    db.prepare(`
      UPDATE payments SET status = 'completed', refId = ?, completed_at = datetime('now') WHERE id = ?
    `).run(refId, payment.id)
  }

  // Refreshing the success page must never bring a cancelled or refunded ticket back
  if (booking.status === 'cancelled' || booking.status === 'refunded') {
    return res.status(409).json({ error: `This booking is already ${booking.status}` })
  }

  if (booking.status === 'pending') {
    const seats = JSON.parse(booking.seats)
    const taken = getTakenSeats(booking.movieId, booking.showDate, booking.showTime, booking.bookingId)
    const seatsLost = seats.some((s) => taken.includes(s))

    db.prepare(`
      UPDATE bookings
      SET status = ?, refId = ?, transactionUuid = ?, paymentMethod = ?, hold_expires_at = NULL
      WHERE bookingId = ?
    `).run(
      seatsLost ? 'cancelled' : 'paid',
      refId,
      payment.transactionUuid,
      payment.gateway,
      booking.bookingId
    )

    if (seatsLost) {
      return res.status(409).json({
        error:
          'Your payment arrived after the seat hold ended and the seats were sold. ' +
          'The booking is cancelled and the cinema will refund you.',
      })
    }
  }

  res.json({ verified: true, booking: formatBooking(stmtBookingById.get(booking.bookingId)) })
}

// ─── HEALTH ───────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'CineNepal backend is running' })
})

// ─── AUTH ─────────────────────────────────────────────────
app.post('/api/auth/google', async (req, res) => {
  const { credential, idToken } = req.body
  const tokenToVerify = credential || idToken
  if (!tokenToVerify) {
    return res.status(400).json({ error: 'Google ID token is required' })
  }

  try {
    const profile = await verifyGoogleToken(tokenToVerify)
    const role = isAdminEmail(profile.email) ? 'admin' : 'user'

    let row = db.prepare('SELECT * FROM users WHERE email = ?').get(profile.email)
    if (!row) {
      const result = db.prepare(`
        INSERT INTO users (name, email, picture, role) VALUES (?, ?, ?, ?)
      `).run(profile.name, profile.email, profile.picture, role)
      row = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)
    } else if (row.role !== role || row.picture !== profile.picture) {
      db.prepare('UPDATE users SET role = ?, picture = ? WHERE id = ?').run(role, profile.picture, row.id)
      row = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id)
    }

    const user = { id: row.id, name: row.name, email: row.email, picture: row.picture, role: row.role }
    const token = signToken(user)
    res.json({ user, token })
  } catch (err) {
    res.status(401).json({ error: 'Invalid Google token', details: err.message })
  }
})

// Step 1 of sign-up: check the details and email a code. No account exists yet.
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body
  if (!isText(name) || !isText(email) || !isText(password)) {
    return res.status(400).json({ error: 'Name, email, and password are required' })
  }

  const normalizedEmail = email.trim().toLowerCase()
  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' })
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` })
  }
  // Admin access is only handed out through Google Sign-In
  if (isAdminEmail(normalizedEmail)) {
    return res.status(403).json({ error: 'This email cannot be registered here. Use Google Sign-In.' })
  }
  if (stmtUserIdByEmail.get(normalizedEmail)) {
    return res.status(409).json({ error: 'Email is already registered' })
  }
  const limitError = getOtpLimitError(normalizedEmail)
  if (limitError) return res.status(429).json({ error: limitError })

  const signupId = crypto.randomUUID()
  const code = createOtp()
  // Saved before sending, so two quick requests cannot both pass the limit
  db.prepare(`
    INSERT INTO signups (id, name, email, password, codeHash, expiresAt, sentAt) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(signupId, name.trim(), normalizedEmail, hashPassword(password), hashPassword(code), otpExpiry(), Date.now())

  try {
    await sendOtpEmail(normalizedEmail, code, OTP_MINUTES)
  } catch (err) {
    console.error('Could not send the sign-up code:', err.message)
    db.prepare('DELETE FROM signups WHERE id = ?').run(signupId)
    return res.status(502).json({ error: OTP_SEND_ERROR })
  }
  res.status(202).json({ signupId, ...otpInfo(normalizedEmail) })
})

// Step 2 of sign-up: the correct code creates the account and logs the customer in
app.post('/api/auth/register/verify', (req, res) => {
  const { signupId, code } = req.body
  if (!isText(signupId) || !isText(code)) {
    return res.status(400).json({ error: 'Please enter the code from your email' })
  }

  const signup = stmtSignupById.get(signupId)
  if (!signup) return res.status(404).json({ error: SIGNUP_ENDED_ERROR })
  if (signup.expiresAt <= Date.now()) {
    return res.status(400).json({ error: 'This code has expired. Please ask for a new one.' })
  }
  if (signup.attempts >= OTP_MAX_ATTEMPTS) {
    return res.status(429).json({ error: 'Too many wrong tries. Please ask for a new code.' })
  }

  if (!verifyPassword(code.trim(), signup.codeHash)) {
    db.prepare('UPDATE signups SET attempts = attempts + 1 WHERE id = ?').run(signupId)
    const left = OTP_MAX_ATTEMPTS - signup.attempts - 1
    return res.status(400).json({
      error: left > 0
        ? `That code is not correct. Tries left: ${left}`
        : 'Too many wrong tries. Please ask for a new code.',
    })
  }

  // The email may have been registered (for example with Google) while the code was on its way
  if (stmtUserIdByEmail.get(signup.email)) {
    return res.status(409).json({ error: 'Email is already registered' })
  }

  const role = 'user'
  const result = db.prepare(`
    INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
  `).run(signup.name, signup.email, signup.password, role)
  db.prepare('DELETE FROM signups WHERE email = ?').run(signup.email)

  const user = { id: Number(result.lastInsertRowid), name: signup.name, email: signup.email, role }
  const token = signToken(user)
  res.status(201).json({ user, token })
})

app.post('/api/auth/register/resend', async (req, res) => {
  const { signupId } = req.body
  const signup = isText(signupId) && stmtSignupById.get(signupId)
  if (!signup) return res.status(404).json({ error: SIGNUP_ENDED_ERROR })

  const limitError = getOtpLimitError(signup.email)
  if (limitError) return res.status(429).json({ error: limitError })

  const code = createOtp()
  const saveCode = db.prepare(`
    UPDATE signups SET codeHash = ?, expiresAt = ?, attempts = ?, sentAt = ?, sendCount = ? WHERE id = ?
  `)
  saveCode.run(hashPassword(code), otpExpiry(), 0, Date.now(), signup.sendCount + 1, signupId)

  try {
    await sendOtpEmail(signup.email, code, OTP_MINUTES)
  } catch (err) {
    console.error('Could not send the sign-up code:', err.message)
    // The earlier code stays valid, with the tries it had left
    saveCode.run(signup.codeHash, signup.expiresAt, signup.attempts, signup.sentAt, signup.sendCount, signupId)
    return res.status(502).json({ error: OTP_SEND_ERROR })
  }
  res.json({ signupId, ...otpInfo(signup.email) })
})

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body
  if (!isText(email) || !isText(password)) {
    return res.status(400).json({ error: 'Email and password are required' })
  }

  const normalizedEmail = email.trim().toLowerCase()
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail)
  if (!row || !verifyPassword(password, row.password)) {
    return res.status(401).json({ error: 'Invalid email or password' })
  }

  const role = isAdminEmail(row.email) ? 'admin' : row.role
  const user = { id: row.id, name: row.name, email: row.email, role }
  const token = signToken(user)
  res.json({ user, token })
})

app.get('/api/auth/me', verifyToken, (req, res) => {
  res.json({ user: req.user })
})

// ─── MOVIES ───────────────────────────────────────────────
app.get('/api/movies', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
  res.json(getCachedMovies())
})

app.get('/api/movies/:id', (req, res) => {
  const movie = stmtMovieById.get(Number(req.params.id))
  if (!movie) return res.status(404).json({ error: 'Movie not found' })
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
  res.json(formatMovie(movie))
})

function getMovieError({ title, duration, price, releaseDate, description, poster, bannerUrl }) {
  if (!isText(title) || !isText(description) || !isText(poster)) {
    return 'Title, description, and poster are required'
  }
  if (!Number.isInteger(Number(duration)) || Number(duration) <= 0) {
    return 'Duration must be a whole number of minutes'
  }
  if (!Number.isInteger(Number(price)) || Number(price) < 0) {
    return 'Price must be a whole number'
  }
  if (releaseDate && !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    return 'Release date must look like YYYY-MM-DD'
  }
  if (bannerUrl && !(isText(bannerUrl) && /^https?:\/\//i.test(bannerUrl) && URL.canParse(bannerUrl))) {
    return 'Banner image must be a link starting with http:// or https://'
  }
  return null
}

app.post('/api/movies', isAdmin, (req, res) => {
  const { title, duration, price = 400, releaseDate, description, poster, is3D, trailerUrl, bannerUrl } = req.body
  const movieError = getMovieError({ title, duration, price, releaseDate, description, poster, bannerUrl })
  if (movieError) return res.status(400).json({ error: movieError })

  const result = db.prepare(`
    INSERT INTO movies (title, duration, price, releaseDate, description, poster, is3D, trailerUrl, bannerUrl)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    title,
    Number(duration),
    Number(price),
    releaseDate || null,
    description,
    poster,
    is3D ? 1 : 0,
    trailerUrl || null,
    bannerUrl || null
  )

  invalidateMoviesCache()
  const created = stmtMovieById.get(result.lastInsertRowid)
  res.status(201).json(formatMovie(created))
})

app.put('/api/movies/:id', isAdmin, (req, res) => {
  const id = Number(req.params.id)
  const existing = stmtMovieById.get(id)
  if (!existing) return res.status(404).json({ error: 'Movie not found' })

  const hasReleaseDate = Object.prototype.hasOwnProperty.call(req.body, 'releaseDate')
  const hasTrailerUrl = Object.prototype.hasOwnProperty.call(req.body, 'trailerUrl')
  const hasBannerUrl = Object.prototype.hasOwnProperty.call(req.body, 'bannerUrl')

  const title = req.body.title ?? existing.title
  const duration = req.body.duration ?? existing.duration
  const price = req.body.price ?? existing.price
  const releaseDate = hasReleaseDate ? req.body.releaseDate : existing.releaseDate
  const description = req.body.description ?? existing.description
  const poster = req.body.poster ?? existing.poster
  const is3D = req.body.is3D !== undefined ? (req.body.is3D ? 1 : 0) : existing.is3D
  const trailerUrl = hasTrailerUrl ? req.body.trailerUrl : existing.trailerUrl
  const bannerUrl = hasBannerUrl ? req.body.bannerUrl : existing.bannerUrl

  const movieError = getMovieError({ title, duration, price, releaseDate, description, poster, bannerUrl })
  if (movieError) return res.status(400).json({ error: movieError })

  db.prepare(`
    UPDATE movies
    SET title = ?, duration = ?, price = ?, releaseDate = ?, description = ?, poster = ?, is3D = ?, trailerUrl = ?, bannerUrl = ?
    WHERE id = ?
  `).run(title, Number(duration), Number(price), releaseDate || null, description, poster, is3D, trailerUrl || null, bannerUrl || null, id)

  invalidateMoviesCache()
  const updated = stmtMovieById.get(id)
  res.json(formatMovie(updated))
})

app.delete('/api/movies/:id', isAdmin, (req, res) => {
  const id = Number(req.params.id)
  // Only hide the movie: its bookings and revenue history must stay
  const result = db.prepare('UPDATE movies SET isActive = 0 WHERE id = ? AND isActive = 1').run(id)
  if (result.changes === 0) return res.status(404).json({ error: 'Movie not found' })
  invalidateMoviesCache()
  res.json({ deleted: true, id })
})

// ─── SEATS ────────────────────────────────────────────────
app.get('/api/seats', (req, res) => {
  const { movieId, showDate, time } = req.query
  if (!movieId || !showDate || !time) {
    return res.status(400).json({ error: 'movieId, showDate, and time query params are required' })
  }

  const takenSeats = getTakenSeats(movieId, showDate, time)
  res.json({
    movieId: Number(movieId),
    showDate,
    time,
    rows: VALID_ROWS,
    seatsPerRow: 8,
    showtimes: VALID_SHOWTIMES,
    takenSeats,
  })
})

// ─── BOOKINGS ─────────────────────────────────────────────
app.post('/api/bookings', verifyToken, (req, res) => {
  if (req.user.role === 'admin' || isAdminEmail(req.user.email)) {
    return res.status(403).json({ error: 'Admins cannot create customer bookings' })
  }

  const request = readBookingRequest(req, res)
  if (!request) return
  const { movie, showDate, showTime, seats } = request
  const paymentMethod = req.body.paymentMethod === 'Khalti' ? 'Khalti' : 'eSewa'

  const overlapping = getSeatHolders(movie.id, showDate, showTime).filter((b) =>
    b.seats.some((s) => seats.includes(s))
  )
  const isOwnHold = (b) => b.status === 'pending' && b.userId === req.user.id
  const conflicts = overlapping
    .filter((b) => !isOwnHold(b))
    .flatMap((b) => b.seats.filter((s) => seats.includes(s)))
  if (conflicts.length > 0) {
    return res.status(409).json({ error: 'One or more seats are already taken', conflicts })
  }

  // The customer came back from the payment page: carry on with the same booking
  const sameBooking = overlapping.find((b) => [...b.seats].sort().join() === seats.join())
  if (sameBooking) {
    db.prepare('UPDATE bookings SET hold_expires_at = ?, paymentMethod = ? WHERE bookingId = ?').run(
      holdExpiry(),
      paymentMethod,
      sameBooking.bookingId
    )
    return res.json(formatBooking(stmtBookingById.get(sameBooking.bookingId)))
  }

  // They changed their seats: let go of their own older hold
  for (const old of overlapping) {
    db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE bookingId = ?').run(
      new Date().toISOString(),
      old.bookingId
    )
  }

  const totalAmount = calculateTotal(seats, Boolean(movie.is3D))
  const bookingId = `CN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`

  db.prepare(`
    INSERT INTO bookings (
      bookingId, userId, userEmail, userName, movieId, movieTitle,
      showDate, showTime, seats, totalAmount, status, paymentMethod, source, hold_expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 'online', ?)
  `).run(
    bookingId,
    req.user.id,
    req.user.email,
    req.user.name,
    movie.id,
    movie.title,
    showDate,
    showTime,
    JSON.stringify(seats),
    totalAmount,
    paymentMethod,
    holdExpiry()
  )

  const created = stmtBookingById.get(bookingId)
  res.status(201).json(formatBooking(created))
})

app.get('/api/bookings/mine', verifyToken, (req, res) => {
  const rows = db.prepare(`
    SELECT * FROM bookings
    WHERE (userId = ? OR userEmail = ?) AND status != 'refunded'
    ORDER BY created_at DESC
  `).all(req.user.id, req.user.email)

  res.json(rows.map(formatBooking))
})

app.get('/api/bookings/:id', verifyToken, (req, res) => {
  const booking = stmtBookingById.get(req.params.id)
  if (!booking) return res.status(404).json({ error: 'Booking not found' })

  const isOwner = booking.userId === req.user.id || booking.userEmail === req.user.email
  const userIsAdmin = req.user.role === 'admin' || isAdminEmail(req.user.email)
  if (!isOwner && !userIsAdmin) {
    return res.status(403).json({ error: 'Access denied' })
  }

  res.json(formatBooking(booking))
})

app.post('/api/bookings/:id/cancel', verifyToken, (req, res) => {
  const booking = stmtBookingById.get(req.params.id)
  if (!booking) return res.status(404).json({ error: 'Booking not found' })

  const isOwner = booking.userId === req.user.id || booking.userEmail === req.user.email
  if (!isOwner) return res.status(403).json({ error: 'You can only cancel your own booking' })

  if (booking.status !== 'paid') {
    return res.status(400).json({ error: 'Only paid bookings can be cancelled' })
  }

  const showDt = parseShowDateTime(booking.showDate, booking.showTime)
  if (!showDt) {
    return res.status(400).json({ error: 'Invalid show date/time on booking' })
  }

  const hoursUntilShow = (showDt.getTime() - Date.now()) / (1000 * 60 * 60)
  if (hoursUntilShow < 3) {
    return res.status(400).json({ error: 'Bookings can only be cancelled at least 3 hours before showtime' })
  }

  db.prepare("UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL WHERE bookingId = ?").run(booking.bookingId)
  const updated = stmtBookingById.get(booking.bookingId)
  res.json(formatBooking(updated))
})

// ─── ESEWA PAYMENT ────────────────────────────────────────
app.post('/api/esewa/mock-pay', express.urlencoded({ extended: true }), (req, res) => {
  if (process.env.PAYMENT_SIMULATE !== 'true') {
    return res.status(403).send('Simulated payments are disabled.')
  }

  const { total_amount, transaction_uuid, product_code, success_url, failure_url } = req.body
  const isOwnUrl = (url) => URL.canParse(url) && isAllowedOrigin(new URL(url).origin)
  if (!isOwnUrl(success_url) || !isOwnUrl(failure_url)) {
    return res.status(400).send('Invalid return address.')
  }

  const encodedData = buildSimulatedEsewaData({
    totalAmount: total_amount,
    transactionUuid: transaction_uuid,
    productCode: product_code,
  })

  const separator = success_url.includes('?') ? '&' : '?'
  const redirectSuccess = `${success_url}${separator}data=${encodeURIComponent(encodedData)}`

  res.send(`
    <!doctype html>
    <html>
      <head>
        <title>eSewa Sandbox (Local Fallback)</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>
          body { font-family: system-ui, sans-serif; background: #f4f6f8; display: grid; place-items: center; min-height: 100vh; margin: 0; }
          .card { background: #fff; padding: 28px; border-radius: 10px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); width: 340px; text-align: center; }
          .logo { color: #60bb46; font-size: 26px; font-weight: 800; margin-bottom: 4px; }
          .tag { font-size: 12px; color: #666; margin-bottom: 18px; }
          .details { text-align: left; background: #f9fafb; padding: 12px; border-radius: 6px; margin-bottom: 18px; font-size: 14px; }
          .btn { display: block; width: 100%; padding: 12px; border: none; border-radius: 6px; font-size: 15px; font-weight: 600; cursor: pointer; text-decoration: none; box-sizing: border-box; }
          .pay { background: #60bb46; color: #fff; margin-bottom: 10px; }
          .cancel { background: #e5e7eb; color: #333; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="logo">eSewa</div>
          <div class="tag">Local Sandbox Fallback (HMAC-SHA256 Signed)</div>
          <div class="details">
            <div><strong>Amount:</strong> Rs. ${escapeHtml(total_amount)}</div>
            <div><strong>Transaction:</strong> ${escapeHtml(transaction_uuid)}</div>
            <div><strong>Merchant:</strong> ${escapeHtml(product_code)}</div>
          </div>
          <a class="btn pay" href="${escapeHtml(redirectSuccess)}">Confirm &amp; Pay Rs. ${escapeHtml(total_amount)}</a>
          <a class="btn cancel" href="${escapeHtml(failure_url)}">Cancel Payment</a>
        </div>
      </body>
    </html>
  `)
})

app.post('/api/esewa/initiate', verifyToken, (req, res) => {
  const { bookingId } = req.body
  if (!bookingId) return res.status(400).json({ error: 'bookingId is required' })

  const booking = stmtBookingById.get(bookingId)
  if (!ensureBookingPayable(booking, req.user, res)) return

  const transactionUuid = `${bookingId}-${Date.now()}`
  recordPaymentAttempt(booking, 'eSewa', transactionUuid)
  const siteUrl = getSiteUrl(req)

  const payload = buildEsewaPayload({
    totalAmount: booking.totalAmount,
    transactionUuid,
    siteUrl,
    successUrl: `${siteUrl}/success?gateway=esewa&bookingId=${bookingId}`,
    failureUrl: `${siteUrl}/payment-failed?bookingId=${bookingId}`,
  })

  res.json(payload)
})

app.post('/api/esewa/verify', async (req, res) => {
  const { data } = req.body
  if (!data) return res.status(400).json({ error: 'Missing eSewa data payload' })

  let result
  try {
    result = verifyEsewaResponse(data)
  } catch (err) {
    return res.status(400).json({ error: 'Failed to decode eSewa response', details: err.message })
  }

  const { isValid, payload } = result
  if (!isValid) return res.status(400).json({ error: 'Invalid eSewa signature' })

  const payment = findPayment(payload.transaction_uuid)
  if (!payment) return res.status(404).json({ error: 'Booking not found for this transaction' })

  if (payload.status !== 'COMPLETE' || parseEsewaAmount(payload.total_amount) !== payment.amount) {
    return res.status(400).json({ verified: false, error: 'Payment not completed or amount mismatch' })
  }

  if (process.env.PAYMENT_SIMULATE !== 'true') {
    const status = await fetchEsewaStatus({
      totalAmount: payment.amount,
      transactionUuid: payment.transactionUuid,
    })
    if (status && status !== 'COMPLETE') {
      return res.status(400).json({ verified: false, status, error: 'eSewa has not completed this payment' })
    }
  }

  // Read the payment again: another request may have settled it while we waited
  settlePayment(findPayment(payment.transactionUuid), payload.transaction_code, res)
})

// ─── KHALTI PAYMENT ───────────────────────────────────────
app.post('/api/khalti/initiate', verifyToken, async (req, res) => {
  const { bookingId } = req.body
  if (!bookingId) return res.status(400).json({ error: 'bookingId is required' })

  const booking = stmtBookingById.get(bookingId)
  if (!ensureBookingPayable(booking, req.user, res)) return

  const siteUrl = getSiteUrl(req)
  try {
    const khaltiData = await initiateKhaltiPayment({
      amountRs: booking.totalAmount,
      purchaseOrderId: booking.bookingId,
      purchaseOrderName: `${booking.movieTitle} (${booking.showDate} ${booking.showTime})`,
      returnUrl: `${siteUrl}/success?gateway=khalti&bookingId=${booking.bookingId}`,
      websiteUrl: siteUrl,
      customerInfo: {
        name: req.user.name || 'CineNepal Customer',
        email: req.user.email || 'customer@cinenepal.com',
      },
    })

    recordPaymentAttempt(booking, 'Khalti', khaltiData.pidx)
    res.json({ pidx: khaltiData.pidx, payment_url: khaltiData.payment_url })
  } catch (err) {
    res.status(502).json({ error: 'Failed to initiate Khalti payment', details: err.message })
  }
})

app.post('/api/khalti/verify', async (req, res) => {
  const { pidx } = req.body
  if (!pidx) return res.status(400).json({ error: 'pidx is required' })

  const payment = findPayment(pidx)
  if (!payment) return res.status(404).json({ error: 'Booking not found for this pidx' })

  let lookup
  try {
    lookup = await lookupKhaltiPayment(pidx)
  } catch (err) {
    return res.status(502).json({ error: 'Failed to verify Khalti payment', details: err.message })
  }

  const expectedPaisa = Math.round(payment.amount * 100)
  if (lookup.status !== 'Completed' || lookup.refunded || Number(lookup.total_amount) !== expectedPaisa) {
    return res.status(400).json({ verified: false, status: lookup.status, error: 'Khalti payment not completed' })
  }

  settlePayment(findPayment(pidx), lookup.transaction_id || pidx, res)
})

// ─── ADMIN ────────────────────────────────────────────────
app.get('/api/admin/stats', isAdmin, (req, res) => {
  const movieCount = db.prepare('SELECT COUNT(*) as count FROM movies WHERE isActive = 1').get().count
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count
  const bookingCounts = db.prepare(`
    SELECT status, COUNT(*) as count FROM bookings GROUP BY status
  `).all()
  const revenueRow = db.prepare(`
    SELECT COALESCE(SUM(totalAmount), 0) as revenue FROM bookings WHERE status = 'paid'
  `).get()

  const byStatus = { pending: 0, paid: 0, cancelled: 0, refunded: 0 }
  for (const row of bookingCounts) {
    byStatus[row.status] = row.count
  }

  res.json({
    totalMovies: movieCount,
    totalUsers: userCount,
    totalRevenue: revenueRow.revenue,
    bookingsByStatus: byStatus,
  })
})

app.get('/api/admin/bookings', isAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM bookings ORDER BY created_at DESC').all()
  res.json(rows.map(formatBooking))
})

app.patch('/api/admin/bookings/:id/refund', isAdmin, (req, res) => {
  const booking = stmtBookingById.get(req.params.id)
  if (!booking) return res.status(404).json({ error: 'Booking not found' })

  if (booking.status !== 'cancelled') {
    return res.status(400).json({ error: 'Only cancelled bookings can be refunded' })
  }

  db.prepare("UPDATE bookings SET status = 'refunded' WHERE bookingId = ?").run(booking.bookingId)
  const updated = stmtBookingById.get(booking.bookingId)
  res.json(formatBooking(updated))
})

// Optional: Counter Booking (walk-in cash booking with no user)
app.post('/api/admin/bookings/counter', isAdmin, (req, res) => {
  const request = readBookingRequest(req, res)
  if (!request) return
  const { movie, showDate, showTime, seats } = request
  const customerName = isText(req.body.customerName) ? req.body.customerName.trim() : 'Walk-in Customer'

  const taken = getTakenSeats(movie.id, showDate, showTime)
  const conflicts = seats.filter((s) => taken.includes(s))
  if (conflicts.length > 0) {
    return res.status(409).json({ error: 'One or more seats are already taken', conflicts })
  }

  const totalAmount = calculateTotal(seats, Boolean(movie.is3D))
  const bookingId = `CN-CNT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`

  db.prepare(`
    INSERT INTO bookings (
      bookingId, userId, userEmail, userName, movieId, movieTitle,
      showDate, showTime, seats, totalAmount, status, paymentMethod, source, hold_expires_at
    ) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, 'paid', 'Cash', 'counter', NULL)
  `).run(
    bookingId,
    customerName,
    movie.id,
    movie.title,
    showDate,
    showTime,
    JSON.stringify(seats),
    totalAmount
  )

  const created = stmtBookingById.get(bookingId)
  res.status(201).json(formatBooking(created))
})

// ─── CONTACT MESSAGES ─────────────────────────────────────
function handleContactCreate(req, res) {
  const message = String(req.body.message || '').trim()
  const subject = req.body.subject ? String(req.body.subject).trim() : null

  if (!message) {
    return res.status(400).json({ error: 'Message is required' })
  }

  const dbUser = db
    .prepare('SELECT name, email FROM users WHERE id = ?')
    .get(req.user.id)

  const name = dbUser?.name || req.user.name || 'CineNepal User'
  const email = dbUser?.email || req.user.email

  if (!email) {
    return res.status(400).json({ error: 'Verified user email not found' })
  }

  const result = db.prepare(`
    INSERT INTO messages (name, email, subject, message) VALUES (?, ?, ?, ?)
  `).run(name, email, subject, message)

  const created = db.prepare('SELECT * FROM messages WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(created)
}

app.post('/api/contact', verifyToken, handleContactCreate)
app.post('/api/messages', verifyToken, handleContactCreate)
app.get('/api/messages', isAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM messages ORDER BY created_at DESC').all()
  res.json(rows)
})
app.delete('/api/messages/:id', isAdmin, (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid message id' })
  }

  const result = db.prepare('DELETE FROM messages WHERE id = ?').run(id)
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Message not found' })
  }
  res.json({ deleted: true, id })
})

// ─── ERRORS ───────────────────────────────────────────────
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' })
})

// Always answer with JSON and never show a stack trace to the browser
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status = err.status || 500
  if (status >= 500) console.error(err)
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : 'Invalid request' })
})

// The tests import the app and choose their own port
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`CineNepal backend running at http://localhost:${PORT}`)
  })
}

export default app
