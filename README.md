# CineNepal – Online Movie Ticket Booking System

A web application for a cinema in Nepal. Customers browse movies, choose seats and pay
with eSewa or Khalti. The cinema's admin manages movies, bookings, refunds and messages.

Built for IT 352: Project (BIM 6th semester), Faculty of Management, Tribhuvan University.

| Part | Technology |
| :--- | :--- |
| Frontend | React 19, React Router, Bootstrap 5, Vite |
| Backend | Node.js, Express 4 |
| Database | SQLite (Node's built-in `node:sqlite`) |
| Login | Email and password (scrypt + JWT, sign-up confirmed by an emailed code) or Google Sign-In |
| Payment | eSewa ePay v2 and Khalti ePayment v2, with a built-in test mode |

## Run it

You need [Node.js](https://nodejs.org) 24 or newer.

**1. Settings (first time only).** Copy `backend/.env.example` to `backend/.env` and fill it in.

**2. Backend**, in one terminal:

```
cd backend
npm install
npm run dev
```

**3. Frontend**, in a second terminal:

```
cd frontend
npm install
npm start
```

`npm start` builds a small, compressed version of the site, so it loads quickly on phones and
slow networks. Use `npm run dev` only while changing the code: it shows edits at once, but
sends about 40 times more data. Run one or the other, not both.

Open <http://localhost:5173>. The database is created with sample movies on the first start.

The site also opens from a phone on the same Wi-Fi, at `http://<this PC's IP>:5173`. No
settings need changing when you move to another network. Google Sign-In only works on
`localhost`, because Google does not accept plain IP addresses; use an email account there.

## Share it on the internet with ngrok

[ngrok](https://ngrok.com) gives your PC a public link. The PC and both servers must stay on.

1. Set a strong admin password with `npm run admin-password` in `backend`, because anyone
   with the link can open the site.
2. Create a free account and claim your free address at https://dashboard.ngrok.com/domains.
   Then install ngrok and save the authtoken from your dashboard:
   `ngrok config add-authtoken <your token>`
3. Start the backend and the frontend with `npm start`, then run `ngrok http 5173`.
   It shows your address, which stays the same every time.
4. In `backend/.env`, add that address so payments return to it, then restart the backend:
   `CORS_ORIGIN=http://localhost:5173,https://<your name>.ngrok-free.dev`
5. For Google Sign-In, add the same address under *Authorized JavaScript origins* of your
   OAuth client in Google Cloud. It can take from 5 minutes to a few hours to work.

## Accounts

* **Admin:** the first email in `ADMIN_EMAILS`, with the password in `ADMIN_PASSWORD`. The
  password is only read when that account is first created (`admin123` if you leave it empty).
  To change it later, run `npm run admin-password` in `backend`.
* **Customer:** use *Login → Create an account*, then enter the 6-digit code sent to that email.
  Google Sign-In needs no code, because Google has already verified the email.

## Sign-up emails

Set `SMTP_USER` and `SMTP_PASS` in `backend/.env` and restart the backend. With Gmail:

1. Turn on 2-Step Verification for the Google account that will send the emails.
2. Make an app password at https://myaccount.google.com/apppasswords.
3. Put the Gmail address in `SMTP_USER` and the app password in `SMTP_PASS`. Your normal Gmail
   password does not work here.

Until both are set, codes are printed in the backend terminal instead, so you can still test
sign-up. Real customers cannot see them there.

## Test

```
cd backend
npm test
```

Runs 33 API tests on a temporary in-memory database, so your real data is never touched.

## Payment test mode

With `PAYMENT_SIMULATE=true` no money moves and no internet is needed: eSewa opens a local
test page, and Khalti is approved at once. Set it to `false` to use the eSewa and Khalti
sandboxes (Khalti also needs `KHALTI_SECRET_KEY`).

## Docker (optional)

```
docker compose up --build
```

Open <http://localhost:8080>. To use another address, set `PUBLIC_URL` (for example
`http://192.168.1.20:8080`). For Google Sign-In, also set `VITE_GOOGLE_CLIENT_ID`.

## Folders

```
backend/src      server.js (routes), db.js (tables), auth.js, mailer.js, showtime.js, esewa.js, khalti.js
backend/tests    automated API tests
backend/docs     API contract and defense study guide
frontend/src     pages/, components/, utils/, context/
docs             project report draft and diagrams
```
