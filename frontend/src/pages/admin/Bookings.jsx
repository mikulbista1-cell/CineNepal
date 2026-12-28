import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { formatDateLabel } from '../../utils/dates.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function badgeClass(status) {
  if (status === 'paid') return 'badge text-bg-success'
  if (status === 'pending') return 'badge text-bg-warning'
  if (status === 'cancelled') return 'badge text-bg-danger'
  return 'badge text-bg-info'
}

function Bookings() {
  const { token } = useAuth()
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function loadBookings() {
    setError('')
    try {
      const authToken = token || localStorage.getItem('token')
      const res = await fetch(`${API_URL}/api/admin/bookings`, {
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load bookings')
      setBookings(Array.isArray(data) ? data : data.bookings || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadBookings()
  }, [])

  async function handleRefund(booking) {
    if (!window.confirm('Mark this booking as refunded? It will disappear from the customer list.')) {
      return
    }
    try {
      const authToken = token || localStorage.getItem('token')
      const res = await fetch(`${API_URL}/api/admin/bookings/${booking.bookingId}/refund`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Refund failed')
      loadBookings()
    } catch (err) {
      alert(err.message)
    }
  }

  if (loading) return <p className="text-muted">Loading bookings...</p>
  if (error) return <div className="alert alert-danger">{error}</div>
  if (bookings.length === 0) return <p className="text-muted">No bookings yet.</p>

  return (
    <div className="table-responsive">
      <table className="table table-striped table-hover align-middle">
        <thead className="table-dark">
          <tr>
            <th>Booking ID</th>
            <th>User</th>
            <th>Movie</th>
            <th>Showtime</th>
            <th>Seats</th>
            <th>Amount</th>
            <th>Method</th>
            <th>Status</th>
            <th>Date</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((b) => (
            <tr key={b.bookingId}>
              <td>{b.bookingId}</td>
              <td>{b.userName || b.userEmail || 'Counter'}</td>
              <td>{b.movieTitle}</td>
              <td>{b.showDate ? formatDateLabel(b.showDate) + ', ' : ''}{b.showTime}</td>
              <td>{Array.isArray(b.seats) ? b.seats.join(', ') : b.seats}</td>
              <td>Rs. {b.totalAmount}</td>
              <td>{b.paymentMethod || '-'}</td>
              <td>
                <span className={badgeClass(b.status)}>{b.status}</span>
              </td>
              <td>{b.created_at ? new Date(b.created_at).toLocaleDateString() : '-'}</td>
              <td className="text-end text-nowrap">
                {b.status === 'cancelled' && (
                  <button
                    className="btn btn-outline-primary btn-sm"
                    onClick={() => handleRefund(b)}
                  >
                    Mark refunded
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default Bookings