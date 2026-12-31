import { useState } from 'react'
import { useNavigate, useLocation, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { apiFetch } from '../utils/api.js'
import OtpForm from '../components/OtpForm.jsx'

const MIN_PASSWORD_LENGTH = 6

function Register() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from || '/'
  // Kept in the page history, so the code step survives a refresh. Phones often reload
  // the page when the customer comes back from their email app.
  const signup = location.state?.signup

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    if (password !== confirm) {
      setError('The two passwords do not match')
      return
    }

    setLoading(true)
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not create your account')

      navigate('/register', { state: { from, signup: data } })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  function handleVerified(data) {
    login(data.user, data.token)
    navigate(from, { replace: true })
  }

  if (signup) {
    return (
      <div className="container mt-5" style={{ maxWidth: '420px' }}>
        <div className="card shadow-sm p-4">
          <OtpForm
            key={signup.signupId}
            signup={signup}
            onVerified={handleVerified}
            onBack={() => navigate(-1)}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="container mt-5" style={{ maxWidth: '420px' }}>
      <div className="card shadow-sm p-4">
        <h3 className="text-danger fw-bold text-center">Create an account</h3>
        <p className="text-muted text-center">Sign up to book your tickets.</p>

        {error && <div className="alert alert-danger py-2 small">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="mb-2">
            <label className="form-label small mb-1" htmlFor="name">Full name</label>
            <input
              id="name"
              className="form-control"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="mb-2">
            <label className="form-label small mb-1" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="form-control"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="mb-2">
            <label className="form-label small mb-1" htmlFor="password">
              Password (at least {MIN_PASSWORD_LENGTH} characters)
            </label>
            <input
              id="password"
              type="password"
              className="form-control"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="mb-3">
            <label className="form-label small mb-1" htmlFor="confirm">Repeat password</label>
            <input
              id="confirm"
              type="password"
              className="form-control"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-danger w-100" disabled={loading}>
            {loading ? 'Sending code...' : 'Create account'}
          </button>
        </form>

        <p className="small text-center mt-3 mb-0">
          Already have an account?{' '}
          <Link to="/login" state={location.state}>Log in</Link>
        </p>
      </div>
    </div>
  )
}

export default Register
