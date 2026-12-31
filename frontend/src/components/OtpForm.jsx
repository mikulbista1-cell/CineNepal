import { useEffect, useState } from 'react'
import { apiFetch } from '../utils/api.js'

async function postJson(path, body) {
  const res = await apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}

// Second step of sign-up: the customer types the 6-digit code we emailed them
function OtpForm({ signup, onVerified, onBack }) {
  const { signupId, email, emailed, expiresInMinutes, resendInSeconds } = signup

  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [wait, setWait] = useState(resendInSeconds)

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function run(action) {
    setError('')
    setNotice('')
    setLoading(true)
    try {
      await action()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  function handleSubmit(e) {
    e.preventDefault()
    run(async () => onVerified(await postJson('/api/auth/register/verify', { signupId, code })))
  }

  function handleResend() {
    run(async () => {
      await postJson('/api/auth/register/resend', { signupId })
      setCode('')
      setWait(resendInSeconds)
      setNotice('We sent a new code. The old one no longer works.')
    })
  }

  return (
    <>
      <h3 className="text-danger fw-bold text-center">Check your email</h3>
      <p className="text-muted text-center">
        Enter the 6-digit code we sent to <strong className="text-break">{email}</strong>. It works
        for {expiresInMinutes} minutes.
      </p>

      {!emailed && (
        <div className="alert alert-warning py-2 small">
          Email is not set up on this server, so the code is shown in the backend terminal.
        </div>
      )}
      {error && <div className="alert alert-danger py-2 small" role="alert">{error}</div>}
      {notice && <div className="alert alert-success py-2 small" role="status">{notice}</div>}

      <form onSubmit={handleSubmit}>
        <label className="form-label small mb-1" htmlFor="otp">Code</label>
        <input
          id="otp"
          className="form-control form-control-lg text-center mb-3"
          style={{ letterSpacing: '0.4em' }}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          title="The 6-digit code from your email"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          autoFocus
          required
        />
        <button type="submit" className="btn btn-danger w-100" disabled={loading || code.length < 6}>
          {loading ? 'Please wait...' : 'Verify and create account'}
        </button>
      </form>

      <div className="d-flex justify-content-between mt-3">
        <button type="button" className="btn btn-link btn-sm p-0" onClick={onBack}>
          Change details
        </button>
        <button
          type="button"
          className="btn btn-link btn-sm p-0"
          onClick={handleResend}
          disabled={loading || wait > 0}
        >
          {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
        </button>
      </div>
      <p className="small text-muted text-center mt-3 mb-0">Can't find it? Look in your spam folder.</p>
    </>
  )
}

export default OtpForm
