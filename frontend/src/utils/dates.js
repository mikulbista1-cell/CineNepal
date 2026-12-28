const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const PREBOOK_LIMIT = 4

function toKey(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function dateAfter(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return toKey(d)
}

export function getDaysFrom(startKey, count = 4) {
  const [y, m, d] = startKey.split('-').map(Number)
  const todayKey = dateAfter(0)
  const tomorrowKey = dateAfter(1)
  const days = []
  for (let i = 0; i < count; i++) {
    const date = new Date(y, m - 1, d + i)
    const key = toKey(date)
    let label
    if (key === todayKey) label = 'Today'
    else if (key === tomorrowKey) label = 'Tomorrow'
    else label = `${date.getDate()} ${monthNames[date.getMonth()]}`
    days.push({ key, label })
  }
  return days
}

export function getNextDays(count = 4) {
  return getDaysFrom(dateAfter(0), count)
}

// The server stores created_at in UTC without saying so ("2026-12-28 15:20:00")
export function parseServerDate(value) {
  return new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
}

export function formatDateLabel(key) {
  const [y, m, d] = key.split('-').map(Number)
  return `${d} ${monthNames[m - 1]} ${y}`
}

export function formatShortDate(key) {
  const [, m, d] = key.split('-').map(Number)
  return `${d} ${monthNames[m - 1]}`
}

export function getShowDateTime(dateKey, time) {
  const [clock, period] = time.split(' ')
  let [hours, minutes] = clock.split(':').map(Number)
  if (period === 'PM' && hours !== 12) hours += 12
  if (period === 'AM' && hours === 12) hours = 0
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d, hours, minutes)
}

export function isFutureShow(dateKey, time) {
  return getShowDateTime(dateKey, time) > new Date()
}

export function getMovieStage(releaseDate) {
  if (!releaseDate || releaseDate <= dateAfter(0)) return 'showing'
  if (releaseDate <= dateAfter(PREBOOK_LIMIT)) return 'prebook'
  return 'upcoming'
}
