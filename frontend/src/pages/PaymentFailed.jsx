import { useEffect, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { formatDateLabel } from '../utils/dates.js'
import { startPayment } from '../utils/payment.js'
import { apiFetch } from '../utils/api.js'

function PaymentFailed() {
  const [searchParams] = useSearchParams()
  const { token } = useAuth()
  const bookingId = searchParams.get('bookingId')

  const [booking, setBooking] = useState(null)
  const [method, setMethod] = useState('esewa')
  const [loading, setLoading] = useState(Boolean(bookingId))
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!bookingId) return

    let ignore = false
    async function loadBooking() {
      try {
        const authToken = token || localStorage.getItem('token')
        const res = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Could not load booking details')
        if (!ignore) {
          setBooking(data)
          if (data.paymentMethod === 'Khalti') setMethod('khalti')
        }
      } catch (err) {
        if (!ignore) setError(err.message)
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    loadBooking()
    return () => {
      ignore = true
    }
  }, [bookingId, token])

  async function handleRetry() {
    setError('')
    setPaying(true)
    try {
      await startPayment({ bookingId: booking.bookingId, method, token })
    } catch (err) {
      setError(err.message)
      setPaying(false)
    }
  }

  if (loading) {
    return (
      <div className="container mt-5 text-center">
        <div className="spinner-border text-danger mb-3" role="status" />
        <h5>Loading booking...</h5>
      </div>
    )
  }

  return (
    <div className="container mt-4" style={{ maxWidth: '560px' }}>
      <div className="alert alert-warning">
        <h4 className="mb-1">
          {booking && booking.status !== 'pending'
            ? `This booking is ${booking.status}`
            : 'Payment was not completed'}
        </h4>
        <p className="mb-0">
          {booking?.status === 'pending'
            ? 'Your booking is still pending. You can retry payment now using eSewa or Khalti.'
            : booking
              ? 'There is nothing to pay for this booking.'
              : 'No payment was completed.'}
        </p>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {booking && (
        <div className="card p-3 mb-4">
          <h5>{booking.movieTitle}</h5>
          <p className="mb-1">
            Showtime: {booking.showDate ? formatDateLabel(booking.showDate) + ', ' : ''}
            {booking.showTime}
          </p>
          <p className="mb-1">
            Seats: {Array.isArray(booking.seats) ? booking.seats.join(', ') : booking.seats}
          </p>
          <p className="mb-1 text-muted small">Booking ID: {booking.bookingId}</p>
          <p className="fw-bold text-danger fs-5 mb-0">Total: Rs. {booking.totalAmount}</p>
        </div>
      )}

      {booking?.status === 'pending' && (
        <>
          <h5>Choose payment method</h5>

          <div className="form-check border rounded p-3 ps-5 mb-2">
            <input
              className="form-check-input"
              type="radio"
              id="retry-esewa"
              checked={method === 'esewa'}
              onChange={() => setMethod('esewa')}
            />
            <label className="form-check-label fw-bold" htmlFor="retry-esewa" style={{ color: '#60bb46' }}>
              eSewa
            </label>
          </div>

          <div className="form-check border rounded p-3 ps-5 mb-4">
            <input
              className="form-check-input"
              type="radio"
              id="retry-khalti"
              checked={method === 'khalti'}
              onChange={() => setMethod('khalti')}
            />
            <label className="form-check-label fw-bold" htmlFor="retry-khalti" style={{ color: '#5c2d91' }}>
              Khalti
            </label>
          </div>

          <button
            className="btn btn-danger w-100 btn-lg mb-3"
            onClick={handleRetry}
            disabled={paying}
          >
            {paying
              ? 'Redirecting to payment...'
              : `Pay Rs. ${booking.totalAmount} with ${method === 'esewa' ? 'eSewa' : 'Khalti'}`}
          </button>
        </>
      )}

      <div className="d-flex gap-2">
        <Link to="/my-bookings" className="btn btn-outline-danger flex-grow-1">
          My Bookings
        </Link>
        <Link to="/" className="btn btn-outline-dark flex-grow-1">
          Back to movies
        </Link>
      </div>
    </div>
  )
}

export default PaymentFailed
