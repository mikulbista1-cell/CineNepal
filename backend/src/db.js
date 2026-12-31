import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hashPassword } from './auth.js'
import { dateAfter } from './showtime.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// DB_PATH lets the automated tests use their own throw-away database
const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'cinenepal.db')

if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true })

export const db = new DatabaseSync(dbPath)

// Performance pragmas for fast concurrent reads & writes
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA temp_store = MEMORY;
`)

// 1. Create tables
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT,
    picture TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT DEFAULT (datetime('now'))
  );

  -- Sign-ups waiting for their emailed code. They become users once it is confirmed.
  -- expiresAt and sentAt are in milliseconds.
  CREATE TABLE IF NOT EXISTS signups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password TEXT NOT NULL,
    codeHash TEXT NOT NULL,
    expiresAt INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    sentAt INTEGER NOT NULL,
    sendCount INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS movies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    duration INTEGER NOT NULL,
    price INTEGER NOT NULL DEFAULT 400,
    releaseDate TEXT,
    description TEXT NOT NULL,
    poster TEXT NOT NULL,
    is3D INTEGER NOT NULL DEFAULT 0,
    trailerUrl TEXT,
    bannerUrl TEXT,
    isActive INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bookings (
    bookingId TEXT PRIMARY KEY,
    userId INTEGER,
    userEmail TEXT,
    userName TEXT,
    movieId INTEGER NOT NULL,
    movieTitle TEXT NOT NULL,
    showDate TEXT NOT NULL,
    showTime TEXT NOT NULL,
    seats TEXT NOT NULL,
    totalAmount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    paymentMethod TEXT DEFAULT 'eSewa',
    source TEXT NOT NULL DEFAULT 'online',
    transactionUuid TEXT,
    refId TEXT,
    hold_expires_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (movieId) REFERENCES movies(id) ON DELETE RESTRICT
  );

  -- One row per payment attempt, so retrying never loses an earlier transaction
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bookingId TEXT NOT NULL,
    gateway TEXT NOT NULL,
    transactionUuid TEXT UNIQUE NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'initiated',
    refId TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    completed_at TEXT,
    FOREIGN KEY (bookingId) REFERENCES bookings(bookingId) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT,
    message TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
`)

// Safe column migrations for existing cinenepal.db files
const migrations = [
  'ALTER TABLE users ADD COLUMN picture TEXT',
  'ALTER TABLE bookings ADD COLUMN userId INTEGER',
  "ALTER TABLE bookings ADD COLUMN source TEXT NOT NULL DEFAULT 'online'",
  'ALTER TABLE bookings ADD COLUMN hold_expires_at TEXT',
  'ALTER TABLE movies ADD COLUMN isActive INTEGER NOT NULL DEFAULT 1',
  'ALTER TABLE movies ADD COLUMN bannerUrl TEXT',
]

for (const sql of migrations) {
  try {
    db.exec(sql)
  } catch {
    // Column already exists
  }
}

// Give bookings made before the payments table existed their payment row
db.exec(`
  INSERT OR IGNORE INTO payments (bookingId, gateway, transactionUuid, amount, status, refId)
  SELECT bookingId, COALESCE(paymentMethod, 'eSewa'), transactionUuid, totalAmount,
         CASE WHEN status = 'pending' THEN 'initiated' ELSE 'completed' END, refId
  FROM bookings WHERE transactionUuid IS NOT NULL
`)

// Indexes for fast seat lookups, user bookings, payment verification, and admin views
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_bookings_show ON bookings (movieId, showDate, showTime, status);
  CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON bookings (userId);
  CREATE INDEX IF NOT EXISTS idx_bookings_user_email ON bookings (userEmail);
  CREATE INDEX IF NOT EXISTS idx_bookings_tx ON bookings (transactionUuid);
  CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (bookingId);
  CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings (status);
  CREATE INDEX IF NOT EXISTS idx_bookings_created ON bookings (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_signups_email ON signups (email);
  CREATE INDEX IF NOT EXISTS idx_messages_created ON messages (created_at DESC);
`)

// 2. Seed default movies (only if table is empty)
const { count } = db.prepare('SELECT COUNT(*) as count FROM movies').get()

if (count === 0) {
  const insertMovie = db.prepare(`
    INSERT INTO movies (title, duration, price, releaseDate, description, poster, is3D, trailerUrl, bannerUrl)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  // The automated tests need movies whose dates and prices never change
  const sampleMovies = [
    ['Avengers: Endgame', 181, 450, null, 'The Avengers assemble one last time to undo the damage done by Thanos.', 'https://placehold.co/300x420/222222/ffffff?text=Avengers', 1],
    ['Monkey King', 169, 400, null, 'A legendary monkey with magical powers goes on an epic journey.', 'https://placehold.co/300x420/222222/ffffff?text=Monkey+King', 0],
    ['Interstellar', 169, 400, null, 'A team of explorers travels through a wormhole to save humanity.', 'https://placehold.co/300x420/1d3557/ffffff?text=Interstellar', 0],
    ['Inception', 148, 400, null, 'A thief who steals secrets from dreams is given an impossible task.', 'https://placehold.co/300x420/6a040f/ffffff?text=Inception', 0],
    ['Galactic Frontier', 142, 450, dateAfter(1), 'A crew of explorers sets out to find a new home beyond the stars.', 'https://placehold.co/300x420/023e8a/ffffff?text=Galactic+Frontier', 1],
    ['The Last Monsoon', 128, 400, dateAfter(3), 'A village fights to survive the biggest storm in a hundred years.', 'https://placehold.co/300x420/1b4332/ffffff?text=Last+Monsoon', 0],
    ['Echoes of Tomorrow', 135, 400, dateAfter(10), 'A scientist discovers messages sent from her own future.', 'https://placehold.co/300x420/7b2cbf/ffffff?text=Echoes+of+Tomorrow', 0],
    ['The Silent Peak', 155, 400, dateAfter(20), 'A team of climbers faces the mountain that no one has returned from.', 'https://placehold.co/300x420/264653/ffffff?text=Silent+Peak', 0],
  ]

  // A new database starts with the real movie list
  const realMovies = JSON.parse(fs.readFileSync(path.join(__dirname, 'default-movies.json'), 'utf8')).map((m) => [
    m.title, m.duration, m.price, m.releaseDate, m.description, m.poster, m.is3D ? 1 : 0, m.trailerUrl, m.bannerUrl,
  ])

  const movies = dbPath === ':memory:' ? sampleMovies.map((m) => [...m, null, null]) : realMovies
  for (const movie of movies) {
    insertMovie.run(...movie)
  }

  console.log(`Seeded ${movies.length} default movies into SQLite.`)
}

// 3. Seed default admin account (only if not already present)
const adminEmail = (process.env.ADMIN_EMAILS || 'admin@cinenepal.com').split(',')[0].trim().toLowerCase()
const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail)

if (!existingAdmin) {
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123'
  db.prepare(`
    INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'admin')
  `).run('CineNepal Admin', adminEmail, hashPassword(adminPassword))
  console.log(`Seeded admin account: ${adminEmail}`)
}

export function formatMovie(row) {
  if (!row) return null
  const { isActive, ...movie } = row
  return { ...movie, is3D: Boolean(row.is3D) }
}

console.log(`SQLite database ready at ${dbPath}`)
