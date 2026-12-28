import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function Dashboard() {
  const { token } = useAuth()
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function loadStats() {
      setError('')
      try {
        const authToken = token || localStorage.getItem('token')
        const res = await fetch(`${API_URL}/api/admin/stats`, {
          headers: { Authorization: `Bearer ${authToken}` },
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to load dashboard stats')
        setStats(data)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    loadStats()
  }, [token])

  if (loading) return <p className="text-muted">Loading stats...</p>
  if (error) return <div className="alert alert-danger">{error}</div>

  const paidCount = stats?.bookingsByStatus?.paid ?? 0
  const cancelledCount =
    (stats?.bookingsByStatus?.cancelled ?? 0) +
    (stats?.bookingsByStatus?.refunded ?? 0)

  const cards = [
    { label: 'Paid bookings', value: paidCount },
    { label: 'Cancelled', value: cancelledCount },
    { label: 'Total revenue', value: 'Rs. ' + (stats?.totalRevenue ?? 0) },
    { label: 'Movies', value: stats?.totalMovies ?? 0 },
  ]

  return (
    <div className="row g-3">
      {cards.map((c) => (
        <div className="col-6 col-md-3" key={c.label}>
          <div className="card shadow-sm text-center p-3">
            <p className="text-muted mb-1">{c.label}</p>
            <h3 className="text-danger mb-0">{c.value}</h3>
          </div>
        </div>
      ))}
    </div>
  )
}

export default Dashboard