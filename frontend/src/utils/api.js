const API_URL = import.meta.env.VITE_API_URL || ''

export const SESSION_EXPIRED = 'session-expired'

// fetch() for our backend. Announces when a logged-in user's token is rejected.
export async function apiFetch(path, options = {}) {
  let res
  try {
    res = await fetch(API_URL + path, options)
  } catch {
    throw new Error('Cannot reach the server. Please check that it is running and try again.')
  }
  if (res.status === 401 && options.headers?.Authorization) {
    window.dispatchEvent(new Event(SESSION_EXPIRED))
  }
  // The proxy answers with an empty page when the backend is down
  if (res.status >= 500 && !res.headers.get('content-type')?.includes('json')) {
    throw new Error('Cannot reach the server. Please check that it is running and try again.')
  }
  return res
}
