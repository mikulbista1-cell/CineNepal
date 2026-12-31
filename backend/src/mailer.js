import nodemailer from 'nodemailer'

const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env
const SMTP_PORT = Number(process.env.SMTP_PORT) || 465

// Without mail settings the project still runs: codes are printed in this terminal
export const canSendEmail = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS)
if (!canSendEmail) {
  console.warn('SMTP settings are missing: sign-up codes are printed here instead of emailed.')
}

const transport = canSendEmail && nodemailer.createTransport({
  host: SMTP_HOST,
  port: SMTP_PORT,
  secure: SMTP_PORT === 465,
  // Other ports start unencrypted, so never send the password before switching to TLS
  requireTLS: SMTP_HOST !== 'localhost',
  auth: { user: SMTP_USER, pass: SMTP_PASS },
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000,
})

export async function sendOtpEmail(email, code, minutes) {
  if (!canSendEmail) {
    console.log(`Sign-up code for ${email}: ${code}`)
    return
  }

  await transport.sendMail({
    from: { name: 'CineNepal', address: SMTP_FROM || SMTP_USER },
    to: { name: '', address: email },
    subject: `${code} is your CineNepal code`,
    text:
      `Your CineNepal sign-up code is ${code}. It works for ${minutes} minutes.\n\n` +
      'If you did not try to sign up, ignore this email and do not share the code.',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 420px; margin: auto; text-align: center">
        <h2 style="color: #dc3545">CineNepal</h2>
        <p>Enter this code to finish creating your account:</p>
        <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px">${code}</p>
        <p>It works for ${minutes} minutes.</p>
        <p style="color: #6c757d; font-size: 13px">
          If you did not try to sign up, ignore this email and do not share the code.
        </p>
      </div>`,
  })
}
