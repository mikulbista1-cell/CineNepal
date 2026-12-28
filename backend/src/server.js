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
} from './esewa.js'
import { initiateKhaltiPayment, lookupKhaltiPayment } from './khalti.js'

const app = express()
app.disable('x-powered-by')
const PORT = process.env.PORT || 5000
const FRONTEND_URL = process.env.CORS_ORIGIN || 'http://localhost:5173'

app.use(cors({
  origin: FRONTEND_URL,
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
const stmtAllMovies = db.prepare('SELECT * FROM movies ORDER BY id ASC')
const stmtMovieById = db.prepare('SELECT * FROM movies WHERE id = ?')
const stmtTakenSeats = db.prepare(`
  SELECT seats FROM bookings
  WHERE movieId = ? AND showDate = ? AND showTime = ?
    AND (
      status = 'paid'
      OR (status = 'pending' AND hold_expires_at IS NOT NULL AND hold_expires_at > ?)
    )
`)
const stmtTakenSeatsExcluding = db.prepare(`
  SELECT seats FROM bookings
  WHERE movieId = ? AND showDate = ? AND showTime = ?
    AND bookingId != ?
    AND (
      status = 'paid'
      OR (status = 'pending' AND hold_expires_at IS NOT NULL AND hold_expires_at > ?)
    )
`)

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
const VALID_SHOWTIMES = ['10:00 AM', '1:30 PM', '5:00 PM', '8:30 PM']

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

function parseShowDateTime(showDate, showTime) {
  const match = String(showTime).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = Number(match[2])
  const period = match[3].toUpperCase()
  if (period === 'PM' && hours !== 12) hours += 12
  if (period === 'AM' && hours === 12) hours = 0
  const hh = String(hours).padStart(2, '0')
  const mm = String(minutes).padStart(2, '0')
  return new Date(`${showDate}T${hh}:${mm}:00`)
}

function getTakenSeats(movieId, showDate, showTime, excludeBookingId = null) {
  const nowIso = new Date().toISOString()
  const rows = excludeBookingId
    ? stmtTakenSeatsExcluding.all(Number(movieId), showDate, showTime, excludeBookingId, nowIso)
    : stmtTakenSeats.all(Number(movieId), showDate, showTime, nowIso)

  const taken = new Set()
  for (const r of rows) {
    for (const s of JSON.parse(r.seats)) {
      taken.add(s)
    }
  }
  return Array.from(taken)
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

  const refreshedHold = new Date(Date.now() + 10 * 60 * 1000).toISOString()
  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE bookingId = ?').run(
    refreshedHold,
    booking.bookingId
  )
  return true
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

app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' })
  }

  const normalizedEmail = email.trim().toLowerCase()
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)
  if (existing) {
    return res.status(409).json({ error: 'Email is already registered' })
  }

  const role = isAdminEmail(normalizedEmail) ? 'admin' : 'user'
  const result = db.prepare(`
    INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
  `).run(name.trim(), normalizedEmail, hashPassword(password), role)

  const user = { id: Number(result.lastInsertRowid), name: name.trim(), email: normalizedEmail, role }
  const token = signToken(user)
  res.status(201).json({ user, token })
})

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body
  if (!email || !password) {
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

app.post('/api/movies', isAdmin, (req, res) => {
  const { title, duration, price = 400, releaseDate, description, poster, is3D, trailerUrl } = req.body
  if (!title || !duration || !description || !poster) {
    return res.status(400).json({ error: 'Missing required movie fields' })
  }

  const result = db.prepare(`
    INSERT INTO movies (title, duration, price, releaseDate, description, poster, is3D, trailerUrl)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    title,
    Number(duration),
    Number(price),
    releaseDate ?? null,
    description,
    poster,
    is3D ? 1 : 0,
    trailerUrl ?? null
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

  const title = req.body.title ?? existing.title
  const duration = req.body.duration ?? existing.duration
  const price = req.body.price ?? existing.price
  const releaseDate = hasReleaseDate ? req.body.releaseDate : existing.releaseDate
  const description = req.body.description ?? existing.description
  const poster = req.body.poster ?? existing.poster
  const is3D = req.body.is3D !== undefined ? (req.body.is3D ? 1 : 0) : existing.is3D
  const trailerUrl = hasTrailerUrl ? req.body.trailerUrl : existing.trailerUrl

  db.prepare(`
    UPDATE movies
    SET title = ?, duration = ?, price = ?, releaseDate = ?, description = ?, poster = ?, is3D = ?, trailerUrl = ?
    WHERE id = ?
  `).run(title, Number(duration), Number(price), releaseDate, description, poster, is3D, trailerUrl, id)

  invalidateMoviesCache()
  const updated = stmtMovieById.get(id)
  res.json(formatMovie(updated))
})

app.delete('/api/movies/:id', isAdmin, (req, res) => {
  const id = Number(req.params.id)
  const result = db.prepare('DELETE FROM movies WHERE id = ?').run(id)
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

  const { movieId, showDate, time, showTime, seats, paymentMethod = 'eSewa' } = req.body
  const finalTime = time || showTime

  if (!movieId || !showDate || !finalTime || !Array.isArray(seats) || seats.length === 0) {
    return res.status(400).json({ error: 'movieId, showDate, time, and seats are required' })
  }

  const normalizedSeats = [...new Set(seats.map((s) => String(s).trim().toUpperCase()))]
  if (!normalizedSeats.every(isValidSeat)) {
    return res.status(400).json({ error: 'Invalid seat code (allowed: A1–E8)' })
  }

  const movie = db.prepare('SELECT * FROM movies WHERE id = ?').get(Number(movieId))
  if (!movie) return res.status(404).json({ error: 'Movie not found' })

  const taken = new Set(getTakenSeats(movie.id, showDate, finalTime))
  const conflicts = normalizedSeats.filter((s) => taken.has(s))
  if (conflicts.length > 0) {
    return res.status(409).json({ error: 'One or more seats are already taken', conflicts })
  }

  const totalAmount = calculateTotal(normalizedSeats, Boolean(movie.is3D))
  const bookingId = `CN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const holdExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString()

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
    finalTime,
    JSON.stringify(normalizedSeats),
    totalAmount,
    paymentMethod,
    holdExpiresAt
  )

  const created = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(bookingId)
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
  const booking = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(req.params.id)
  if (!booking) return res.status(404).json({ error: 'Booking not found' })

  const isOwner = booking.userId === req.user.id || booking.userEmail === req.user.email
  const userIsAdmin = req.user.role === 'admin' || isAdminEmail(req.user.email)
  if (!isOwner && !userIsAdmin) {
    return res.status(403).json({ error: 'Access denied' })
  }

  res.json(formatBooking(booking))
})

app.post('/api/bookings/:id/cancel', verifyToken, (req, res) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(req.params.id)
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
  const updated = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(booking.bookingId)
  res.json(formatBooking(updated))
})

// ─── ESEWA PAYMENT ────────────────────────────────────────
app.post('/api/esewa/mock-pay', express.urlencoded({ extended: true }), (req, res) => {
  if (process.env.PAYMENT_SIMULATE !== 'true') {
    return res.status(403).send('Simulated payments are disabled.')
  }

  const { total_amount, transaction_uuid, product_code, success_url, failure_url } = req.body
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
            <div><strong>Amount:</strong> Rs. ${total_amount}</div>
            <div><strong>Transaction:</strong> ${transaction_uuid}</div>
            <div><strong>Merchant:</strong> ${product_code}</div>
          </div>
          <a class="btn pay" href="${redirectSuccess}">Confirm &amp; Pay Rs. ${total_amount}</a>
          <a class="btn cancel" href="${failure_url}">Cancel Payment</a>
        </div>
      </body>
    </html>
  `)
})

app.post('/api/esewa/initiate', verifyToken, (req, res) => {
  const { bookingId } = req.body
  if (!bookingId) return res.status(400).json({ error: 'bookingId is required' })

  const booking = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(bookingId)
  if (!ensureBookingPayable(booking, req.user, res)) return

  const transactionUuid = `${bookingId}-${Date.now()}`
  db.prepare("UPDATE bookings SET transactionUuid = ?, paymentMethod = 'eSewa' WHERE bookingId = ?").run(
    transactionUuid,
    bookingId
  )

  const payload = buildEsewaPayload({
    totalAmount: booking.totalAmount,
    transactionUuid,
    successUrl: `${FRONTEND_URL}/success?gateway=esewa&bookingId=${bookingId}`,
    failureUrl: `${FRONTEND_URL}/payment-failed?bookingId=${bookingId}`,
  })

  res.json(payload)
})

app.post('/api/esewa/verify', (req, res) => {
  const { data } = req.body
  if (!data) return res.status(400).json({ error: 'Missing eSewa data payload' })

  try {
    const { isValid, payload } = verifyEsewaResponse(data)
    if (!isValid) return res.status(400).json({ error: 'Invalid eSewa signature' })

    const booking = db
      .prepare('SELECT * FROM bookings WHERE transactionUuid = ?')
      .get(payload.transaction_uuid)
    if (!booking) return res.status(404).json({ error: 'Booking not found for this transaction' })

    if (payload.status === 'COMPLETE' && Number(payload.total_amount) === Number(booking.totalAmount)) {
      db.prepare("UPDATE bookings SET status = 'paid', refId = ?, hold_expires_at = NULL WHERE bookingId = ?").run(
        payload.transaction_code || null,
        booking.bookingId
      )
      const updated = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(booking.bookingId)
      return res.json({ verified: true, booking: formatBooking(updated) })
    }

    res.status(400).json({ verified: false, error: 'Payment not completed or amount mismatch' })
  } catch (err) {
    res.status(400).json({ error: 'Failed to decode eSewa response', details: err.message })
  }
})

// ─── KHALTI PAYMENT ───────────────────────────────────────
app.post('/api/khalti/initiate', verifyToken, async (req, res) => {
  const { bookingId } = req.body
  if (!bookingId) return res.status(400).json({ error: 'bookingId is required' })

  const booking = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(bookingId)
  if (!ensureBookingPayable(booking, req.user, res)) return

  try {
    const khaltiData = await initiateKhaltiPayment({
      amountRs: booking.totalAmount,
      purchaseOrderId: booking.bookingId,
      purchaseOrderName: `${booking.movieTitle} (${booking.showDate} ${booking.showTime})`,
      returnUrl: `${FRONTEND_URL}/success?gateway=khalti&bookingId=${booking.bookingId}`,
      websiteUrl: FRONTEND_URL,
      customerInfo: {
        name: req.user.name || 'CineNepal Customer',
        email: req.user.email || 'customer@cinenepal.com',
      },
    })

    db.prepare("UPDATE bookings SET transactionUuid = ?, paymentMethod = 'Khalti' WHERE bookingId = ?").run(
      khaltiData.pidx,
      booking.bookingId
    )

    res.json({ pidx: khaltiData.pidx, payment_url: khaltiData.payment_url })
  } catch (err) {
    res.status(502).json({ error: 'Failed to initiate Khalti payment', details: err.message })
  }
})

app.post('/api/khalti/verify', async (req, res) => {
  const { pidx } = req.body
  if (!pidx) return res.status(400).json({ error: 'pidx is required' })

  const booking = db.prepare('SELECT * FROM bookings WHERE transactionUuid = ?').get(pidx)
  if (!booking) return res.status(404).json({ error: 'Booking not found for this pidx' })

  try {
    const lookup = await lookupKhaltiPayment(pidx)
    const expectedPaisa = Math.round(Number(booking.totalAmount) * 100)

    if (lookup.status === 'Completed' && !lookup.refunded && Number(lookup.total_amount) === expectedPaisa) {
      db.prepare("UPDATE bookings SET status = 'paid', refId = ?, hold_expires_at = NULL WHERE bookingId = ?").run(
        lookup.transaction_id || pidx,
        booking.bookingId
      )
      const updated = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(booking.bookingId)
      return res.json({ verified: true, booking: formatBooking(updated) })
    }

    res.status(400).json({ verified: false, status: lookup.status, error: 'Khalti payment not completed' })
  } catch (err) {
    res.status(502).json({ error: 'Failed to verify Khalti payment', details: err.message })
  }
})

// ─── ADMIN ────────────────────────────────────────────────
app.get('/api/admin/stats', isAdmin, (req, res) => {
  const movieCount = db.prepare('SELECT COUNT(*) as count FROM movies').get().count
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
  const booking = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(req.params.id)
  if (!booking) return res.status(404).json({ error: 'Booking not found' })

  if (booking.status !== 'cancelled') {
    return res.status(400).json({ error: 'Only cancelled bookings can be refunded' })
  }

  db.prepare("UPDATE bookings SET status = 'refunded' WHERE bookingId = ?").run(booking.bookingId)
  const updated = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(booking.bookingId)
  res.json(formatBooking(updated))
})

// Optional: Counter Booking (walk-in cash booking with no user)
app.post('/api/admin/bookings/counter', isAdmin, (req, res) => {
  const { movieId, showDate, time, showTime, seats, customerName = 'Walk-in Customer' } = req.body
  const finalTime = time || showTime

  if (!movieId || !showDate || !finalTime || !Array.isArray(seats) || seats.length === 0) {
    return res.status(400).json({ error: 'movieId, showDate, time, and seats are required' })
  }

  const normalizedSeats = [...new Set(seats.map((s) => String(s).trim().toUpperCase()))]
  if (!normalizedSeats.every(isValidSeat)) {
    return res.status(400).json({ error: 'Invalid seat code (allowed: A1–E8)' })
  }

  const movie = db.prepare('SELECT * FROM movies WHERE id = ?').get(Number(movieId))
  if (!movie) return res.status(404).json({ error: 'Movie not found' })

  const taken = new Set(getTakenSeats(movie.id, showDate, finalTime))
  const conflicts = normalizedSeats.filter((s) => taken.has(s))
  if (conflicts.length > 0) {
    return res.status(409).json({ error: 'One or more seats are already taken', conflicts })
  }

  const totalAmount = calculateTotal(normalizedSeats, Boolean(movie.is3D))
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
    finalTime,
    JSON.stringify(normalizedSeats),
    totalAmount
  )

  const created = db.prepare('SELECT * FROM bookings WHERE bookingId = ?').get(bookingId)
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

app.listen(PORT, () => {
  console.log(`CineNepal backend running at http://localhost:${PORT}`)
})

