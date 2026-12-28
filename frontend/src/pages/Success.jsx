import { useEffect, useState } from 'react'
import { useLocation, useSearchParams, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { formatDateLabel } from '../utils/dates.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function Success() {
  const { state } = useLocation()
  const [searchParams] = useSearchParams()
  const { token } = useAuth()

  const [booking, setBooking] = useState(state || null)
  const [loading, setLoading] = useState(!state)
  const [error, setError] = useState('')

  useEffect(() => {
    if (state) return

    // eSewa sometimes appends "?data=..." onto an existing query string
    const rawSearch = window.location.search
    const gateway = searchParams.get('gateway')
    const pidx = searchParams.get('pidx')
    let esewaData = searchParams.get('data')
    if (!esewaData && rawSearch.includes('?data=')) {
      esewaData = decodeURIComponent(rawSearch.split('?data=')[1].split('&')[0])
    }

    let bookingId = searchParams.get('bookingId')
    if (bookingId && bookingId.includes('?')) {
      bookingId = bookingId.split('?')[0]
    }

    async function verifyPayment() {
      try {
        let verifiedBooking = null

        if (esewaData) {
          const res = await fetch(`${API_URL}/api/esewa/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: esewaData }),
          })
          const result = await res.json()
          if (!res.ok) throw new Error(result.error || 'eSewa payment verification failed')
          verifiedBooking = result.booking || result
        } else if (pidx || gateway === 'khalti') {
          if (!pidx) throw new Error('Missing Khalti payment reference (pidx).')
          const res = await fetch(`${API_URL}/api/khalti/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pidx }),
          })
          const result = await res.json()
          if (!res.ok) throw new Error(result.error || 'Khalti payment verification failed')
          verifiedBooking = result.booking || result
        }

        // Fallback: fetch full booking details if verify only returned a status message
        if ((!verifiedBooking || !verifiedBooking.movieTitle) && bookingId) {
          const authToken = token || localStorage.getItem('token')
          const res = await fetch(`${API_URL}/api/bookings/${bookingId}`, {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          })
          if (res.ok) {
            const fetched = await res.json()
            verifiedBooking = fetched.booking || fetched
          }
        }

        if (!verifiedBooking) {
          throw new Error('No payment information found in URL.')
        }

        setBooking(verifiedBooking)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    verifyPayment()
  }, [state, searchParams, token])

  if (loading) {
    return (
      <div className="container mt-5 text-center">
        <div className="spinner-border text-danger mb-3" role="status" />
        <h5>Verifying your payment...</h5>
      </div>
    )
  }

  if (error || !booking) {
    const rawBookingId = searchParams.get('bookingId')
    const retryBookingId = rawBookingId ? rawBookingId.split('?')[0] : null
    return (
      <div className="container mt-4" style={{ maxWidth: '500px' }}>
        <div className="alert alert-danger">
          <h5 className="mb-1">Payment verification failed</h5>
          <p className="mb-0">{error || 'No ticket to show.'}</p>
        </div>
        <div className="d-flex gap-2">
          {retryBookingId && (
            <Link
              to={`/payment-failed?bookingId=${encodeURIComponent(retryBookingId)}`}
              className="btn btn-danger flex-grow-1"
            >
              Retry Payment
            </Link>
          )}
          <Link to="/" className="btn btn-outline-dark flex-grow-1">
            Back to movies
          </Link>
        </div>
      </div>
    )
  }

  const title = booking.movieTitle || booking.title
  const showDate = booking.showDate || booking.date
  const showTime = booking.showTime || booking.time
  const seats = Array.isArray(booking.seats) ? booking.seats : []
  const amount = booking.totalAmount ?? booking.total
  const method = booking.paymentMethod || (booking.method === 'esewa' ? 'eSewa' : 'Khalti')

  return (
    <div className="container mt-4" style={{ maxWidth: '500px' }}>
      <div className="text-center mb-3">
        <h3 className="text-success">Payment successful!</h3>
        <p className="text-muted">Show this ticket at the cinema.</p>
      </div>

      <div className="card shadow">
        <div className="card-header bg-dark text-danger fw-bold text-center">
          CineNepal E-Ticket
        </div>
        <div className="card-body">
          <h4>{title}</h4>
          <p className="mb-1">
            Showtime: {showDate ? formatDateLabel(showDate) + ', ' : ''}{showTime}
          </p>
          <p className="mb-1">Seats: {seats.join(', ')}</p>
          <p className="mb-1">Paid with: {method}</p>
          <p className="mb-1">Amount: Rs. {amount}</p>
          <hr />
          <p className="mb-0 fw-bold">Booking ID: {booking.bookingId}</p>
        </div>
      </div>

      <div className="d-flex gap-2 mt-3">
        <Link to="/my-bookings" className="btn btn-danger flex-grow-1">
          My Bookings
        </Link>
        <Link to="/" className="btn btn-outline-dark flex-grow-1">
          Back to movies
        </Link>
      </div>
    </div>
  )
}

export default Success