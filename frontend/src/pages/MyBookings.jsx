import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { formatDateLabel, getShowDateTime } from '../utils/dates.js'
import { canCancel, CANCEL_HOURS } from '../utils/cancel.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function isPast(booking) {
  if (!booking.showDate || !booking.showTime) return false
  return getShowDateTime(booking.showDate, booking.showTime) < new Date()
}

function statusInfo(booking) {
  if (booking.status === 'cancelled') return { text: 'cancelled', cls: 'badge text-bg-danger' }
  if (booking.status === 'pending') return { text: 'pending', cls: 'badge text-bg-warning' }
  if (isPast(booking)) return { text: 'expired', cls: 'badge text-bg-secondary' }
  return { text: 'paid', cls: 'badge text-bg-success' }
}

function MyBookings() {
  const { token } = useAuth()
  const [mine, setMine] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function loadBookings() {
    setError('')
    try {
      const authToken = token || localStorage.getItem('token')
      const res = await fetch(`${API_URL}/api/bookings/mine`, {
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load your bookings')
      setMine(Array.isArray(data) ? data : data.bookings || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadBookings()
  }, [])

  async function handleCancel(booking) {
    if (!window.confirm('Cancel this ticket? This cannot be undone.')) return
    try {
      const authToken = token || localStorage.getItem('token')
      const res = await fetch(`${API_URL}/api/bookings/${booking.bookingId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not cancel booking')
      loadBookings()
    } catch (err) {
      alert(err.message)
    }
  }

  const upcoming = mine.filter((b) => b.status === 'paid' && !isPast(b))
  const history = mine.filter((b) => b.status !== 'paid' || isPast(b))

  function renderCard(b) {
    const info = statusInfo(b)
    const cancelEligible = canCancel({ ...b, time: b.showTime })

    return (
      <div className="col-md-6" key={b.bookingId}>
        <div className="card shadow-sm">
          <div className="card-body">
            <div className="d-flex justify-content-between align-items-start">
              <h5 className="card-title">{b.movieTitle}</h5>
              <span className={info.cls}>{info.text}</span>
            </div>
            <p className="mb-1">
              Showtime: {b.showDate ? formatDateLabel(b.showDate) + ', ' : ''}{b.showTime}
            </p>
            <p className="mb-1">Seats: {Array.isArray(b.seats) ? b.seats.join(', ') : b.seats}</p>
            <p className="mb-1">
              Rs. {b.totalAmount} with {b.paymentMethod || 'eSewa'}
            </p>
            <p className="text-muted small mb-2">
              {b.bookingId} · {b.created_at ? new Date(b.created_at).toLocaleDateString() : '-'}
            </p>

            {b.status === 'cancelled' ? (
              <p className="small text-danger mb-0">
                Cancelled. Your refund will be processed by the cinema, and this ticket
                will then disappear from your list.
              </p>
            ) : b.status === 'pending' ? (
              <p className="small text-muted mb-0">
                Payment pending (seats are held for 10 minutes).
              </p>
            ) : isPast(b) ? (
              <p className="small text-muted mb-0">This show has ended.</p>
            ) : cancelEligible ? (
              <button
                className="btn btn-outline-danger btn-sm"
                onClick={() => handleCancel(b)}
              >
                Cancel ticket
              </button>
            ) : (
              <p className="small text-muted mb-0">
                {b.showDate
                  ? `Cancellation closed (less than ${CANCEL_HOURS} hours before the show).`
                  : 'Cancellation is not available for this ticket.'}
              </p>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (loading) return <div className="container mt-4 text-muted">Loading your bookings...</div>

  return (
    <div className="container mt-4">
      <h3 className="mb-3">My Bookings</h3>

      {error && <div className="alert alert-danger">{error}</div>}

      {mine.length === 0 ? (
        <div>
          <p className="text-muted">You have no bookings yet.</p>
          <Link to="/" className="btn btn-danger">Browse movies</Link>
        </div>
      ) : (
        <>
          <h5 className="mb-3">Upcoming tickets</h5>
          {upcoming.length === 0 ? (
            <p className="text-muted">No upcoming tickets.</p>
          ) : (
            <div className="row g-3 mb-4">{upcoming.map(renderCard)}</div>
          )}

          {history.length > 0 && (
            <>
              <h5 className="mb-3">Past, pending, and cancelled</h5>
              <div className="row g-3">{history.map(renderCard)}</div>
            </>
          )}
        </>
      )}
    </div>
  )
}

export default MyBookings