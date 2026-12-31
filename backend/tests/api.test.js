// Automated API tests. Run with: npm test
// They use an in-memory database and simulated payments, never your real data.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'

// A tiny mail server, so sign-up emails are really sent but never leave this PC
const mails = []
let refuseMail = false
const mailServer = net.createServer((socket) => {
  let buffer = ''
  let to = null
  let inData = false
  socket.on('error', () => {})
  socket.write('220 test\r\n')
  socket.on('data', (chunk) => {
    buffer += chunk
    for (;;) {
      const mark = inData ? '\r\n.\r\n' : '\r\n'
      const end = buffer.indexOf(mark)
      if (end < 0) return
      const text = buffer.slice(0, end)
      buffer = buffer.slice(end + mark.length)
      if (inData) {
        mails.push({ to, code: text.match(/^Subject: (\d{6}) /m)[1] })
        inData = false
        socket.write('250 ok\r\n')
      } else if (text.startsWith('EHLO')) {
        socket.write('250-test\r\n250 AUTH PLAIN\r\n')
      } else if (text.startsWith('AUTH')) {
        socket.write('235 ok\r\n')
      } else if (text.startsWith('RCPT')) {
        to = text.match(/<(.+)>/)[1]
        socket.write(refuseMail ? '550 no such mailbox\r\n' : '250 ok\r\n')
      } else if (text === 'DATA') {
        inData = true
        socket.write('354 go\r\n')
      } else {
        socket.write('250 ok\r\n')
      }
    }
  })
})
await new Promise((resolve) => mailServer.listen(0, 'localhost', resolve))

Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_PATH: ':memory:',
  JWT_SECRET: 'test-secret',
  ADMIN_EMAILS: 'admin@test.com,second@test.com',
  ADMIN_PASSWORD: 'admin-pass',
  CORS_ORIGIN: 'http://localhost:5173',
  PAYMENT_SIMULATE: 'true',
  ESEWA_PRODUCT_CODE: 'EPAYTEST',
  ESEWA_SECRET_KEY: 'test-esewa-key',
  SMTP_HOST: 'localhost',
  SMTP_PORT: String(mailServer.address().port),
  SMTP_USER: 'cinema@test.com',
  SMTP_PASS: 'mail-pass',
  SMTP_FROM: '',
})

const { default: app } = await import('../src/server.js')
const { db } = await import('../src/db.js')
const { dateAfter, parseShowDateTime } = await import('../src/showtime.js')
const { buildSimulatedEsewaData } = await import('../src/esewa.js')

const SHOW = { movieId: 2, showDate: dateAfter(2), time: '5:00 PM' }
let server, base, admin, ram, sita

async function api(method, path, { body, token, raw, headers } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: raw ?? (body && JSON.stringify(body)),
  })
  return { status: res.status, body: await res.json() }
}
const post = (path, body, token, headers) => api('POST', path, { body, token, headers })
const book = (token, seats, extra) => post('/api/bookings', { ...SHOW, seats, ...extra }, token)
const statusOf = (id) => db.prepare('SELECT status FROM bookings WHERE bookingId = ?').get(id).status
const expireHold = (id) =>
  db.prepare("UPDATE bookings SET hold_expires_at = '2020-01-01T00:00:00.000Z' WHERE bookingId = ?").run(id)

const register = (over) => post('/api/auth/register', { name: 'X', password: 'secret1', ...over })
const verify = (signupId, code) => post('/api/auth/register/verify', { signupId, code })
const resend = (signupId) => post('/api/auth/register/resend', { signupId })
const lastCode = (email) => mails.findLast((m) => m.to === email).code
const wrongCode = (email) => (lastCode(email) === '000000' ? '111111' : '000000')
const passOneMinute = () => db.exec('UPDATE signups SET sentAt = sentAt - 61000')
const userExists = (email) => Boolean(db.prepare('SELECT id FROM users WHERE email = ?').get(email))

async function signUp(name, email) {
  const { body } = await register({ name, email })
  return (await verify(body.signupId, lastCode(email))).body.token
}

async function startEsewa(bookingId, token) {
  const { body } = await post('/api/esewa/initiate', { bookingId }, token)
  const { total_amount: totalAmount, transaction_uuid: transactionUuid } = body.fields
  return { fields: body.fields, data: buildSimulatedEsewaData({ totalAmount, transactionUuid }) }
}

async function buy(token, seats) {
  const { body } = await book(token, seats)
  const { data } = await startEsewa(body.bookingId, token)
  const paid = await post('/api/esewa/verify', { data })
  assert.equal(paid.status, 200)
  return { bookingId: body.bookingId, data }
}

before(async () => {
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://localhost:${server.address().port}`
  admin = (await post('/api/auth/login', { email: 'admin@test.com', password: 'admin-pass' })).body.token
  ram = await signUp('Ram', 'ram@test.com')
  sita = await signUp('Sita', 'sita@test.com')
})
after(() => {
  server.close()
  mailServer.close()
})
beforeEach(() => db.exec('DELETE FROM payments; DELETE FROM bookings; UPDATE movies SET isActive = 1'))

// ─── Accounts ────────────────────────────────────────────
test('TC01 register, confirm the emailed code, then log in', async () => {
  const started = await register({ name: 'Hari', email: 'Hari@Test.com' })
  assert.equal(started.status, 202)
  assert.equal(started.body.token, undefined)
  const login = () => post('/api/auth/login', { email: 'hari@test.com', password: 'secret1' })
  assert.equal((await login()).status, 401, 'no account before the code is confirmed')

  const code = lastCode('hari@test.com')
  const done = await verify(started.body.signupId, code)
  assert.equal(done.status, 201)
  assert.equal((await api('GET', '/api/bookings/mine', { token: done.body.token })).status, 200)
  assert.equal((await login()).body.user.role, 'user')
  assert.equal((await verify(started.body.signupId, code)).status, 404, 'a code works only once')
})

test('TC02 registration rejects bad input and repeated emails', async () => {
  const reg = (over) => register({ email: 'x@test.com', ...over })
  assert.equal((await reg({ email: 'not-an-email' })).status, 400)
  assert.equal((await reg({ password: '123' })).status, 400)
  assert.equal((await reg({ email: { a: 1 } })).status, 400)
  assert.equal((await reg({ email: 'ram@test.com' })).status, 409)
})

test('TC03 wrong password is rejected', async () => {
  assert.equal((await post('/api/auth/login', { email: 'ram@test.com', password: 'wrong' })).status, 401)
})

test('TC04 an admin email cannot be claimed through the sign-up form', async () => {
  const res = await post('/api/auth/register', { name: 'Evil', email: 'second@test.com', password: 'secret1' })
  assert.equal(res.status, 403)
})

test('TC05 protected pages need a login, admin pages need an admin', async () => {
  assert.equal((await api('GET', '/api/bookings/mine')).status, 401)
  assert.equal((await api('GET', '/api/admin/stats', { token: ram })).status, 403)
  assert.equal((await api('GET', '/api/admin/stats', { token: admin })).status, 200)
})

// ─── Booking ─────────────────────────────────────────────
test('TC06 the server calculates the price from seat type and 2D/3D', async () => {
  const twoD = await book(ram, ['A1', 'D1'], { total: 1 })
  assert.equal(twoD.status, 201)
  assert.equal(twoD.body.totalAmount, 400 + 500)
  const threeD = await book(ram, ['A1', 'D1'], { movieId: 1 })
  assert.equal(threeD.body.totalAmount, 450 + 550)
})

test('TC07 a seat cannot be booked by two customers', async () => {
  const results = await Promise.all([book(ram, ['B1', 'B2']), book(sita, ['B2', 'B3'])])
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
})

test('TC08 an unpaid hold frees its seats when it expires', async () => {
  const { body } = await book(ram, ['B1'])
  assert.equal((await book(sita, ['B1'])).status, 409)
  expireHold(body.bookingId)
  assert.equal((await book(sita, ['B1'])).status, 201)
})

test('TC09 invalid seats, times and dates are rejected', async () => {
  for (const extra of [
    { seats: ['F1'] },
    { seats: ['A9'] },
    { time: '3:33 AM' },
    { showDate: 'banana' },
    { showDate: '2020-01-01' },
    { showDate: dateAfter(30) },
    { movieId: 8 }, // releases in 20 days
    { movieId: 6, showDate: dateAfter(1) }, // releases in 3 days
  ]) {
    assert.equal((await book(ram, ['A1'], extra)).status, 400, JSON.stringify(extra))
  }
  assert.equal((await book(ram, ['A1'], { movieId: 999 })).status, 404)
})

test('TC10 a movie releasing soon can be pre-booked', async () => {
  assert.equal((await book(ram, ['A1'], { movieId: 6, showDate: dateAfter(3) })).status, 201)
})

test('TC11 coming back to checkout continues the same booking', async () => {
  const first = await book(ram, ['C1', 'C2'])
  const again = await book(ram, ['C2', 'C1'])
  assert.equal(again.status, 200)
  assert.equal(again.body.bookingId, first.body.bookingId)

  const changed = await book(ram, ['C2', 'C3'])
  assert.equal(changed.status, 201)
  assert.equal((await book(sita, ['C1'])).status, 201, 'the old hold is released')
})

test('TC12 admins cannot book as customers but can sell at the counter', async () => {
  assert.equal((await book(admin, ['A1'])).status, 403)
  const sale = await post('/api/admin/bookings/counter', { ...SHOW, seats: ['A1'] }, admin)
  assert.equal(sale.status, 201)
  assert.equal(sale.body.status, 'paid')
  assert.equal((await book(ram, ['A1'])).status, 409)
})

test("TC13 a customer cannot open or pay for someone else's booking", async () => {
  const { body } = await book(ram, ['A1'])
  assert.equal((await api('GET', `/api/bookings/${body.bookingId}`, { token: sita })).status, 403)
  assert.equal((await post('/api/esewa/initiate', { bookingId: body.bookingId }, sita)).status, 403)
})

// ─── Payment ─────────────────────────────────────────────
test('TC14 eSewa payment marks the booking paid', async () => {
  const { bookingId, data } = await buy(ram, ['A1'])
  assert.equal(statusOf(bookingId), 'paid')
  assert.equal((await post('/api/esewa/verify', { data })).status, 200, 'refreshing the page is harmless')
})

test('TC15 Khalti payment marks the booking paid', async () => {
  const { body } = await book(ram, ['A1'])
  const start = await post('/api/khalti/initiate', { bookingId: body.bookingId }, ram)
  assert.equal((await post('/api/khalti/verify', { pidx: start.body.pidx })).status, 200)
  assert.equal(statusOf(body.bookingId), 'paid')
})

test('TC16 a forged eSewa reply is rejected', async () => {
  const { body } = await book(ram, ['A1'])
  const { fields, data } = await startEsewa(body.bookingId, ram)
  const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64')

  // Re-using the signature of our own payment request
  const reused = encode({ ...fields, status: 'COMPLETE', transaction_code: 'FREE' })
  assert.equal((await post('/api/esewa/verify', { data: reused })).status, 400)

  // Changing a genuine reply
  const real = JSON.parse(Buffer.from(data, 'base64').toString())
  assert.equal((await post('/api/esewa/verify', { data: encode({ ...real, total_amount: '1' }) })).status, 400)
  assert.equal((await post('/api/esewa/verify', { data: 'rubbish' })).status, 400)
  assert.equal(statusOf(body.bookingId), 'pending')
})

test('TC17 eSewa amounts written with a comma are accepted', async () => {
  const { body } = await book(ram, ['D1', 'D2', 'D3']) // Rs. 1500
  const { fields } = await startEsewa(body.bookingId, ram)
  const data = buildSimulatedEsewaData({ totalAmount: '1,500.0', transactionUuid: fields.transaction_uuid })
  assert.equal((await post('/api/esewa/verify', { data })).status, 200)
})

test('TC18 paying in an older tab still counts after a retry', async () => {
  const { body } = await book(ram, ['A1'])
  const first = await startEsewa(body.bookingId, ram)
  await post('/api/khalti/initiate', { bookingId: body.bookingId }, ram)
  assert.equal((await post('/api/esewa/verify', { data: first.data })).status, 200)
  assert.equal(statusOf(body.bookingId), 'paid')
})

test('TC19 a late payment never double-books a seat', async () => {
  const { body } = await book(ram, ['A1'])
  const late = await startEsewa(body.bookingId, ram)
  expireHold(body.bookingId)
  await buy(sita, ['A1'])
  assert.equal((await post('/api/esewa/verify', { data: late.data })).status, 409)
  assert.equal(statusOf(body.bookingId), 'cancelled') // so the admin can refund it
})

test('TC20 payment returns the customer to the address they came from', async () => {
  const { body } = await book(ram, ['A1'])
  const go = async (origin) =>
    (await post('/api/esewa/initiate', { bookingId: body.bookingId }, ram, { Origin: origin })).body.fields.success_url
  assert.match(await go('http://192.168.1.20:5173'), /^http:\/\/192\.168\.1\.20:5173\//)
  assert.match(await go('http://evil.example'), /^http:\/\/localhost:5173\//)
})

// ─── Cancel and refund ───────────────────────────────────
test('TC21 cancel frees the seat, refund follows, and neither can be undone', async () => {
  const { bookingId, data } = await buy(ram, ['A1'])
  assert.equal((await api('PATCH', `/api/admin/bookings/${bookingId}/refund`, { token: admin })).status, 400)
  assert.equal((await post(`/api/bookings/${bookingId}/cancel`, {}, sita)).status, 403)
  assert.equal((await post(`/api/bookings/${bookingId}/cancel`, {}, ram)).status, 200)
  assert.equal((await post('/api/esewa/verify', { data })).status, 409)
  assert.equal((await api('PATCH', `/api/admin/bookings/${bookingId}/refund`, { token: admin })).status, 200)
  assert.equal((await post('/api/esewa/verify', { data })).status, 409)
  assert.equal(statusOf(bookingId), 'refunded')
  assert.equal((await book(sita, ['A1'])).status, 201)
})

test('TC22 a ticket cannot be cancelled after the show', async () => {
  const { bookingId } = await buy(ram, ['A1'])
  db.prepare('UPDATE bookings SET showDate = ? WHERE bookingId = ?').run(dateAfter(-1), bookingId)
  assert.equal((await post(`/api/bookings/${bookingId}/cancel`, {}, ram)).status, 400)
})

test('TC23 show times are in Nepal time wherever the server runs', () => {
  assert.equal(parseShowDateTime('2026-12-28', '5:00 PM').toISOString(), '2026-12-28T11:15:00.000Z')
  assert.equal(parseShowDateTime('2026-12-28', '12:15 AM').toISOString(), '2026-12-27T18:30:00.000Z')
})

// ─── Admin and general ───────────────────────────────────
test('TC24 admin can add, edit and validate movies', async () => {
  const movie = { title: 'Test', duration: 120, description: 'd', poster: 'p' }
  const made = await post('/api/movies', movie, admin)
  assert.equal(made.status, 201)
  const path = `/api/movies/${made.body.id}`
  assert.equal((await api('PUT', path, { body: { title: 'New' }, token: admin })).body.title, 'New')
  assert.equal((await api('PUT', path, { body: { duration: 'abc' }, token: admin })).status, 400)

  // The banner link is optional, must be a web link, and survives unrelated edits
  const edit = (body) => api('PUT', path, { body, token: admin })
  const bannerUrl = 'https://example.com/banner.jpg'
  assert.equal(made.body.bannerUrl, null)
  assert.equal((await edit({ bannerUrl })).body.bannerUrl, bannerUrl)
  assert.equal((await edit({ title: 'Again' })).body.bannerUrl, bannerUrl)
  assert.equal((await edit({ bannerUrl: 'javascript:alert(1)' })).status, 400)
  assert.equal((await edit({ bannerUrl: { a: 1 } })).status, 400)
  assert.equal((await edit({ bannerUrl: null })).body.bannerUrl, null)
  assert.equal((await post('/api/movies', movie, ram)).status, 403)
  await api('DELETE', path, { token: admin })
})

test('TC25 deleting a movie keeps its bookings and revenue', async () => {
  const { bookingId } = await buy(ram, ['A1'])
  assert.equal((await api('DELETE', '/api/movies/2', { token: admin })).status, 200)
  assert.equal((await api('GET', '/api/movies/2')).status, 404)
  assert.equal(statusOf(bookingId), 'paid')
  assert.equal((await api('GET', '/api/admin/stats', { token: admin })).body.totalRevenue, 400)
})

test('TC26 contact messages reach the admin', async () => {
  assert.equal((await post('/api/contact', { message: 'Hello' })).status, 401)
  assert.equal((await post('/api/contact', { message: 'Hello' }, ram)).status, 201)
  const list = await api('GET', '/api/messages', { token: admin })
  assert.equal(list.body[0].email, 'ram@test.com')
})

test('TC27 errors are JSON without a stack trace', async () => {
  const broken = await api('POST', '/api/auth/login', { raw: '{broken' })
  assert.equal(broken.status, 400)
  assert.deepEqual(Object.keys(broken.body), ['error'])
  assert.equal((await api('GET', '/api/nothing')).status, 404)
})

test('TC28 the test payment page escapes input and refuses outside addresses', async () => {
  const pay = (over) =>
    fetch(`${base}/api/esewa/mock-pay`, {
      method: 'POST',
      body: new URLSearchParams({
        total_amount: '<script>alert(1)</script>',
        transaction_uuid: 't',
        product_code: 'p',
        success_url: 'http://localhost:5173/success?a=1',
        failure_url: 'http://localhost:5173/payment-failed',
        ...over,
      }),
    })
  assert.ok(!(await (await pay()).text()).includes('<script>'))
  assert.equal((await pay({ success_url: 'http://evil.example/' })).status, 400)
  assert.equal((await pay({ failure_url: 'javascript:alert(1)' })).status, 400)
})

// ─── Email codes ─────────────────────────────────────────
test('TC29 five wrong codes block the code until a new one is sent', async () => {
  const email = 'guess@test.com'
  const { signupId } = (await register({ email })).body
  const wrong = wrongCode(email)
  for (let i = 0; i < 5; i++) assert.equal((await verify(signupId, wrong)).status, 400)
  const oldCode = lastCode(email)
  assert.equal((await verify(signupId, oldCode)).status, 429, 'even the right code is refused now')
  assert.equal(userExists(email), false)

  passOneMinute()
  assert.equal((await resend(signupId)).status, 200)
  assert.equal((await verify(signupId, lastCode(email))).status, 201)
})

test('TC30 an expired code is refused and a new one works', async () => {
  const email = 'slow@test.com'
  const { signupId } = (await register({ email })).body
  passOneMinute()
  db.prepare('UPDATE signups SET expiresAt = ? WHERE id = ?').run(Date.now() - 1, signupId)
  assert.equal((await verify(signupId, lastCode(email))).status, 400)
  assert.equal(userExists(email), false)
  assert.equal((await resend(signupId)).status, 200)
  assert.equal((await verify(signupId, lastCode(email))).status, 201)
})

test('TC31 one email gets one code a minute and five an hour', async () => {
  const email = 'flood@test.com'
  const { signupId } = (await register({ email })).body
  assert.equal((await resend(signupId)).status, 429)
  assert.equal((await register({ email })).status, 429, 'filling the form again is no way around it')
  for (let i = 0; i < 4; i++) {
    passOneMinute()
    assert.equal((await resend(signupId)).status, 200)
  }
  passOneMinute()
  assert.equal((await resend(signupId)).status, 429)
  assert.equal((await register({ email })).status, 429)
  assert.equal(mails.filter((m) => m.to === email).length, 5)
})

test('TC32 a code only confirms the sign-up it was sent for', async () => {
  const email = 'mine@test.com'
  const stranger = (await register({ email, password: 'stranger' })).body.signupId
  passOneMinute()
  const owner = (await register({ email, password: 'owner-pass' })).body.signupId
  const code = lastCode(email)
  if (code !== mails.filter((m) => m.to === email)[0].code) {
    assert.equal((await verify(stranger, code)).status, 400)
  }
  assert.equal((await verify(owner, code)).status, 201)
  assert.equal((await post('/api/auth/login', { email, password: 'stranger' })).status, 401)
  assert.equal((await post('/api/auth/login', { email, password: 'owner-pass' })).status, 200)
})

test('TC33 a failed email is reported and can be tried again at once', async () => {
  const email = 'typo@test.com'
  refuseMail = true
  assert.equal((await register({ email })).status, 502)
  refuseMail = false
  const { signupId } = (await register({ email })).body

  // A resend that fails leaves the first code working
  passOneMinute()
  refuseMail = true
  assert.equal((await resend(signupId)).status, 502)
  refuseMail = false
  assert.equal((await verify(signupId, lastCode(email))).status, 201)
})
