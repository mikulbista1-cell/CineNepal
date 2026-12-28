import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function formatDate(dateStr) {
  if (!dateStr) return '-'
  const normalized =
    dateStr.includes('T') || dateStr.endsWith('Z')
      ? dateStr
      : dateStr.replace(' ', 'T') + 'Z'
  return new Date(normalized).toLocaleString()
}

function Messages() {
  const { token } = useAuth()
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState(null)

  useEffect(() => {
    async function loadMessages() {
      setError('')
      try {
        const authToken = token || localStorage.getItem('token')
        const res = await fetch(`${API_URL}/api/messages`, {
          headers: { Authorization: `Bearer ${authToken}` },
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to load messages')
        setMessages(Array.isArray(data) ? data : [])
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    loadMessages()
  }, [token])

  async function handleDelete(id) {
    if (!window.confirm('Delete this message?')) return

    setError('')
    setDeletingId(id)
    try {
      const authToken = token || localStorage.getItem('token')
      const res = await fetch(`${API_URL}/api/messages/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to delete message')

      setMessages((prev) => prev.filter((m) => m.id !== id))
    } catch (err) {
      setError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  if (loading) return <p className="text-muted">Loading messages...</p>

  if (messages.length === 0) {
    return (
      <>
        {error && <div className="alert alert-danger">{error}</div>}
        <p className="text-muted">No messages yet.</p>
      </>
    )
  }

  return (
    <>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="table-responsive">
        <table className="table table-striped align-middle">
          <thead className="table-dark">
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Message</th>
              <th>Date</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.id}>
                <td className="text-nowrap">{m.name}</td>
                <td className="text-nowrap">
                  <a href={`mailto:${m.email}`}>{m.email}</a>
                </td>
                <td style={{ whiteSpace: 'pre-wrap' }}>{m.message}</td>
                <td className="text-nowrap">{formatDate(m.created_at)}</td>
                <td className="text-nowrap">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    disabled={deletingId === m.id}
                    onClick={() => handleDelete(m.id)}
                  >
                    {deletingId === m.id ? 'Deleting...' : 'Delete'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default Messages