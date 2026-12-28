import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function Contact() {
  const { user, token } = useAuth()
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSent(false)

    if (!message.trim()) return

    setSubmitting(true)
    try {
      const authToken = token || localStorage.getItem('token')
      const res = await fetch(`${API_URL}/api/contact`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ message: message.trim() }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send message')
      }

      setSent(true)
      setMessage('')
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="container mt-4">
      <h2 className="mb-4">Contact Us</h2>

      <div className="row g-4">
        <div className="col-md-5">
          <div className="card p-4 h-100">
            <h5 className="mb-3">Get in touch</h5>
            <p className="mb-2">📧 info@cinenepal.com</p>
            <p className="mb-2">📞 +977-9800000000</p>
            <p className="mb-3">📍 Main Road, Nepal</p>
            <p className="text-muted small mb-0">
              Ticket or payment problem? Send us your booking ID and we will help you.
            </p>
          </div>
        </div>

        <div className="col-md-7">
          <div className="card p-4 h-100">
            <h5 className="mb-3">Send us a message</h5>

            {!user ? (
              <div>
                <p className="text-muted">
                  Please log in with your verified account to send us a message.
                </p>
                <Link to="/login" className="btn btn-danger">
                  Log in to continue
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit}>
                {sent && (
                  <div className="alert alert-success">
                    Thank you! We received your message and will reply soon.
                  </div>
                )}
                {error && <div className="alert alert-danger">{error}</div>}

                <div className="mb-3">
                  <input
                    type="text"
                    className="form-control bg-light"
                    value={user.name || ''}
                    disabled
                    readOnly
                  />
                </div>

                <div className="mb-3">
                  <input
                    type="email"
                    className="form-control bg-light"
                    value={user.email || ''}
                    disabled
                    readOnly
                  />
                </div>

                <div className="mb-3">
                  <textarea
                    className="form-control"
                    rows="4"
                    placeholder="Your message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-danger"
                  disabled={submitting}
                >
                  {submitting ? 'Sending...' : 'Send message'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default Contact