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

export function buildEsewaPayload({ totalAmount, transactionUuid, successUrl, failureUrl }) {
  const amountStr = String(totalAmount)
  const productCode = ESEWA_CONFIG.productCode
  const signature = generateEsewaSignature(amountStr, transactionUuid, productCode)

  const isSimulated = process.env.PAYMENT_SIMULATE === 'true'
  const backendUrl = process.env.BACKEND_URL || 'http://localhost:5000'
  const formUrl = isSimulated ? `${backendUrl}/api/esewa/mock-pay` : ESEWA_CONFIG.formUrl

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

export function verifyEsewaResponse(base64Data) {
  const decoded = Buffer.from(base64Data, 'base64').toString('utf-8')
  const payload = JSON.parse(decoded)

  const fields = (payload.signed_field_names || '').split(',').map((f) => f.trim()).filter(Boolean)
  const message = fields.map((field) => `${field}=${payload[field]}`).join(',')

  const expectedSignature = crypto
    .createHmac('sha256', ESEWA_CONFIG.secretKey)
    .update(message)
    .digest('base64')

  const isValid = expectedSignature === payload.signature
  return { isValid, payload }
}