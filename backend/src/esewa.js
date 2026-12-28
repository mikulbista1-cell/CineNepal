import crypto from 'node:crypto'

export const ESEWA_CONFIG = {
  productCode: process.env.ESEWA_PRODUCT_CODE || 'EPAYTEST',
  secretKey: process.env.ESEWA_SECRET_KEY || '8gBm/:&EnhH.1/q',
  formUrl: process.env.ESEWA_FORM_URL || 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
  statusUrl: process.env.ESEWA_STATUS_URL || 'https://rc.esewa.com.np/api/epay/transaction/status/',
}

export function generateEsewaSignature(totalAmount, transactionUuid, productCode = ESEWA_CONFIG.productCode) {
  const message = `total_amount=${totalAmount},transaction_uuid=${transactionUuid},product_code=${productCode}`
  return crypto
    .createHmac('sha256', ESEWA_CONFIG.secretKey)
    .update(message)
    .digest('base64')
}

export function buildEsewaPayload({ totalAmount, transactionUuid, successUrl, failureUrl, siteUrl }) {
  const amountStr = String(totalAmount)
  const productCode = ESEWA_CONFIG.productCode
  const signature = generateEsewaSignature(amountStr, transactionUuid, productCode)

  const isSimulated = process.env.PAYMENT_SIMULATE === 'true'
  const formUrl = isSimulated ? `${siteUrl}/api/esewa/mock-pay` : ESEWA_CONFIG.formUrl

  return {
    formUrl,
    fields: {
      amount: amountStr,
      tax_amount: '0',
      total_amount: amountStr,
      transaction_uuid: transactionUuid,
      product_code: productCode,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: successUrl,
      failure_url: failureUrl,
      signed_field_names: 'total_amount,transaction_uuid,product_code',
      signature,
    },
  }
}

export function buildSimulatedEsewaData({ totalAmount, transactionUuid, productCode = ESEWA_CONFIG.productCode }) {
  const payload = {
    transaction_code: 'SIM-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    status: 'COMPLETE',
    total_amount: String(totalAmount),
    transaction_uuid: transactionUuid,
    product_code: productCode,
    signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names',
  }

  const fields = payload.signed_field_names.split(',')
  const message = fields.map((field) => `${field}=${payload[field]}`).join(',')
  payload.signature = crypto
    .createHmac('sha256', ESEWA_CONFIG.secretKey)
    .update(message)
    .digest('base64')

  return Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64')
}

// The payment request we send out is signed too. If we accepted a reply that signs
// only those request fields, a user could copy that signature, add
// status: 'COMPLETE' and get a free ticket. So the reply must sign all of these.
const REQUIRED_SIGNED_FIELDS = [
  'transaction_code', 'status', 'total_amount', 'transaction_uuid', 'product_code',
]

export function verifyEsewaResponse(base64Data) {
  const decoded = Buffer.from(String(base64Data), 'base64').toString('utf-8')
  const payload = JSON.parse(decoded)

  const fields = String(payload.signed_field_names || '').split(',').map((f) => f.trim()).filter(Boolean)
  const message = fields.map((field) => `${field}=${payload[field]}`).join(',')

  const expected = crypto.createHmac('sha256', ESEWA_CONFIG.secretKey).update(message).digest()
  const received = Buffer.from(String(payload.signature || ''), 'base64')

  const isValid =
    REQUIRED_SIGNED_FIELDS.every((f) => fields.includes(f)) &&
    payload.product_code === ESEWA_CONFIG.productCode &&
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)

  return { isValid, payload }
}

// eSewa writes amounts of 1000 and above with a comma, e.g. "1,000.0"
export function parseEsewaAmount(value) {
  return Number(String(value).replace(/,/g, ''))
}

// Asks eSewa directly for the transaction status.
// Returns null when eSewa cannot be reached; the signature check still applies then.
export async function fetchEsewaStatus({ totalAmount, transactionUuid }) {
  const url = new URL(ESEWA_CONFIG.statusUrl)
  url.searchParams.set('product_code', ESEWA_CONFIG.productCode)
  url.searchParams.set('total_amount', String(totalAmount))
  url.searchParams.set('transaction_uuid', transactionUuid)
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const data = await res.json()
    return data.status || null
  } catch {
    return null
  }
}
