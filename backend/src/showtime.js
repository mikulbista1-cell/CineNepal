// Show date and time rules. The cinema is in Nepal, so everything here uses Nepal
// time (UTC+5:45) even when the server runs somewhere else, e.g. Docker in UTC.
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export const VALID_SHOWTIMES = ['10:00 AM', '1:30 PM', '5:00 PM', '8:30 PM']

// These two match the date buttons on the website (frontend/src/utils/dates.js)
export const BOOKING_WINDOW_DAYS = 4
export const PREBOOK_LIMIT_DAYS = 4

// Today's date in Nepal plus n days, as YYYY-MM-DD
export function dateAfter(n) {
  return new Date(Date.now() + NEPAL_OFFSET_MS + n * DAY_MS).toISOString().slice(0, 10)
}

function addDays(dateKey, n) {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

export function parseShowDateTime(showDate, showTime) {
  const match = String(showTime).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(showDate)) return null

  let hours = Number(match[1]) % 12
  if (match[3].toUpperCase() === 'PM') hours += 12
  const date = new Date(`${showDate}T${String(hours).padStart(2, '0')}:${match[2]}:00+05:45`)
  return Number.isNaN(date.getTime()) ? null : date
}

// Returns why this show cannot be booked, or null when it can
export function getShowError(movie, showDate, showTime) {
  if (!VALID_SHOWTIMES.includes(showTime)) return 'Invalid showtime'

  const start = parseShowDateTime(showDate, showTime)
  if (!start) return 'Invalid show date'
  if (start <= new Date()) return 'This show has already started'

  const today = dateAfter(0)
  const notReleased = Boolean(movie.releaseDate) && movie.releaseDate > today

  if (notReleased && movie.releaseDate > dateAfter(PREBOOK_LIMIT_DAYS)) {
    return 'Booking for this movie is not open yet'
  }
  if (notReleased && showDate < movie.releaseDate) {
    return 'This movie is not released on that date'
  }
  const firstDay = notReleased ? movie.releaseDate : today
  if (showDate > addDays(firstDay, BOOKING_WINDOW_DAYS - 1)) {
    return 'Booking for that date is not open yet'
  }
  return null
}
