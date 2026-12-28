import { useState } from 'react'
import { useLocation, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { formatDateLabel } from '../utils/dates.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function Checkout() {
  const { state } = useLocation()
  const { user, token } = useAuth()
  const [method, setMethod] = useState('esewa')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  if (!state) {
    return (
      <div className="container mt-4">
        <h3>No booking found</h3>
        <Link to="/">Back to movies</Link>
      </div>
    )
  }

  async function handlePay() {
    setError('')
    setLoading(true)

    try {
      const authToken = token || localStorage.getItem('token')
      if (!authToken) {
        throw new Error('Please log in again before paying.')
      }

      // 1. Create pending booking in SQLite (server calculates price & holds seats for 10 mins)
      const bookingRes = await fetch(`${API_URL}/api/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          movieId: state.movieId,
          showDate: state.date,
          time: state.time,
          seats: state.seats,
          paymentMethod: method === 'esewa' ? 'eSewa' : 'Khalti',
        }),
      })

      const bookingData = await bookingRes.json()
      if (!bookingRes.ok) {
        throw new Error(bookingData.error || 'Could not create booking')
      }

      const bookingId = bookingData.bookingId || bookingData.booking?.bookingId

      // 2. Initiate payment with chosen gateway
      if (method === 'esewa') {
        const payRes = await fetch(`${API_URL}/api/esewa/initiate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ bookingId }),
        })
        const payData = await payRes.json()
        if (!payRes.ok) {
          throw new Error(payData.error || 'Failed to start eSewa payment')
        }

        // Build and auto-submit hidden form to eSewa sandbox
        const form = document.createElement('form')
        form.method = 'POST'
        form.action = payData.formUrl
        Object.entries(payData.fields).forEach(([key, value]) => {
          const input = document.createElement('input')
          input.type = 'hidden'
          input.name = key
          input.value = value
          form.appendChild(input)
        })
        document.body.appendChild(form)
        form.submit()
      } else {
        const payRes = await fetch(`${API_URL}/api/khalti/initiate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ bookingId }),
        })
        const payData = await payRes.json()
        if (!payRes.ok) {
          throw new Error(payData.error || 'Failed to start Khalti payment')
        }

        window.location.href = payData.payment_url
      }
    } catch (err) {
      setError(err.message)
      setLoading(false)
    }
  }

  return (
    <div className="container mt-4" style={{ maxWidth: '600px' }}>
      <h3 className="mb-3">Checkout</h3>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card p-3 mb-4">
        <h5>Order summary</h5>
        <p className="mb-1">Name: {user?.name}</p>
        <p className="mb-1">Movie: {state.title}</p>
        <p className="mb-1">
          Showtime: {state.date ? formatDateLabel(state.date) + ', ' : ''}{state.time}
        </p>
        <p className="mb-1">Seats: {state.seats.join(', ')}</p>
        <p className="fw-bold text-danger fs-5 mb-0">Total: Rs. {state.total}</p>
      </div>

      <h5>Choose payment method</h5>

      <div className="form-check border rounded p-3 ps-5 mb-2">
        <input
          className="form-check-input"
          type="radio"
          id="esewa"
          checked={method === 'esewa'}
          onChange={() => setMethod('esewa')}
        />
        <label className="form-check-label fw-bold" htmlFor="esewa" style={{ color: '#60bb46' }}>
          eSewa
        </label>
      </div>

      <div className="form-check border rounded p-3 ps-5 mb-4">
        <input
          className="form-check-input"
          type="radio"
          id="khalti"
          checked={method === 'khalti'}
          onChange={() => setMethod('khalti')}
        />
        <label className="form-check-label fw-bold" htmlFor="khalti" style={{ color: '#5c2d91' }}>
          Khalti
        </label>
      </div>

      <button
        className="btn btn-danger w-100 btn-lg"
        onClick={handlePay}
        disabled={loading}
      >
        {loading
          ? 'Redirecting to payment...'
          : `Pay Rs. ${state.total} with ${method === 'esewa' ? 'eSewa' : 'Khalti'}`}
      </button>
    </div>
  )
}

export default Checkout