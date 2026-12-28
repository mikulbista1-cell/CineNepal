import crypto from 'crypto'

const KHALTI_BASE_URL = (process.env.KHALTI_BASE_URL || 'https://dev.khalti.com/api/v2').replace(/\/$/, '')

// Stores simulated Khalti transactions in memory when PAYMENT_SIMULATE=true
const simulatedPayments = new Map()

function isSimulated() {
  return process.env.PAYMENT_SIMULATE === 'true'
}

function getSecretKey() {
  return process.env.KHALTI_SECRET_KEY || ''
}

export async function initiateKhaltiPayment({
  amountRs,
  purchaseOrderId,
  purchaseOrderName,
  returnUrl,
  websiteUrl,
  customerInfo,
}) {
  const amountPaisa = Math.round(Number(amountRs) * 100)

  if (isSimulated()) {
    const pidx = `SIM-KHALTI-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
    const transactionId = `SIM-TXN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`

    simulatedPayments.set(pidx, {
      pidx,
      total_amount: amountPaisa,
      transaction_id: transactionId,
      purchase_order_id: purchaseOrderId,
    })

    const redirectUrl = new URL(returnUrl)
    redirectUrl.searchParams.set('pidx', pidx)
    redirectUrl.searchParams.set('status', 'Completed')
    redirectUrl.searchParams.set('transaction_id', transactionId)
    redirectUrl.searchParams.set('tidx', transactionId)
    redirectUrl.searchParams.set('amount', String(amountPaisa))
    redirectUrl.searchParams.set('total_amount', String(amountPaisa))
    redirectUrl.searchParams.set('purchase_order_id', purchaseOrderId)
    redirectUrl.searchParams.set('purchase_order_name', purchaseOrderName)

    return {
      pidx,
      payment_url: redirectUrl.toString(),
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      expires_in: 600,
    }
  }

  const secretKey = getSecretKey()
  if (!secretKey) {
    throw new Error('KHALTI_SECRET_KEY is not set in .env')
  }

  const res = await fetch(`${KHALTI_BASE_URL}/epayment/initiate/`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      return_url: returnUrl,
      website_url: websiteUrl,
      amount: amountPaisa, // Khalti expects paisa
      purchase_order_id: purchaseOrderId,
      purchase_order_name: purchaseOrderName,
      customer_info: customerInfo,
    }),
  })

  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.detail || JSON.stringify(data))
  }
  return data // { pidx, payment_url, expires_at, expires_in }
}

export async function lookupKhaltiPayment(pidx) {
  if (isSimulated() && simulatedPayments.has(pidx)) {
    const record = simulatedPayments.get(pidx)
    return {
      pidx: record.pidx,
      total_amount: record.total_amount,
      status: 'Completed',
      transaction_id: record.transaction_id,
      fee: 0,
      refunded: false,
    }
  }

  const secretKey = getSecretKey()
  if (!secretKey) {
    throw new Error('KHALTI_SECRET_KEY is not set in .env')
  }

  const res = await fetch(`${KHALTI_BASE_URL}/epayment/lookup/`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ pidx }),
  })

  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.detail || JSON.stringify(data))
  }
  return data // { pidx, total_amount, status, transaction_id, fee, refunded }
}