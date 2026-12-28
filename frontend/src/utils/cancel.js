import { getShowDateTime } from './dates.js'

export const CANCEL_HOURS = 3

export function canCancel(booking) {
  if (booking.status !== 'paid' || !booking.showDate) return false
  const showStart = getShowDateTime(booking.showDate, booking.time)
  const hoursLeft = (showStart - new Date()) / (1000 * 60 * 60)
  return hoursLeft >= CANCEL_HOURS
}