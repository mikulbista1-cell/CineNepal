// Changes an admin's password. Run it in the backend folder: npm run admin-password
import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { db } from '../src/db.js'
import { hashPassword } from '../src/auth.js'

const admins = db.prepare("SELECT id, email FROM users WHERE role = 'admin' AND password IS NOT NULL").all()
const input = createInterface({ input: process.stdin, output: process.stdout })
const lines = input[Symbol.asyncIterator]()

async function ask(question) {
  process.stdout.write(question)
  return ((await lines.next()).value || '').trim()
}

let admin = admins[0]
if (admins.length > 1) {
  const email = await ask(`Which admin? (${admins.map((a) => a.email).join(', ')}) `)
  admin = admins.find((a) => a.email === email)
}

if (!admin) {
  console.log('No admin account with a password was found.')
} else {
  const password = await ask(`New password for ${admin.email} (10 characters or more): `)
  if (password.length < 10) {
    console.log('Too short. Nothing was changed.')
  } else if ((await ask('Type it again: ')) !== password) {
    console.log('The passwords do not match. Nothing was changed.')
  } else {
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(password), admin.id)
    console.log('Password changed.')
  }
}
input.close()
