const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

export async function startPayment({ bookingId, method, token }) {
  const authToken = token || localStorage.getItem('token')
  if (!authToken) {
    throw new Error('Please log in again before paying.')
  }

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
    return
  }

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
