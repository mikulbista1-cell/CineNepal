# CineNepal Backend Study Guide (Defense Prep)

## 1. High-Level Architecture
CineNepal uses a **client–server REST API** architecture:
* **Frontend (React + Vite on `localhost:5173`):** Handles UI, seat selection, and redirecting to payment gateways.
* **Backend (Node.js + Express on `localhost:5000`):** Enforces all business rules, authentication, pricing, seat locks, and payment verification.
* **Database (SQLite via Node.js built-in `node:sqlite`):** Single-file relational database (`backend/data/cinenepal.db`) storing `users`, `signups`, `movies`, `bookings`, `payments`, and `messages`.
* **External Services:** Google OAuth (ID token verification), eSewa ePay v2 (sandbox), and Khalti ePayment v2 (sandbox).

---

## 2. File-by-File Breakdown

| File | Responsibility | Key Functions / Details |
| :--- | :--- | :--- |
| **`src/db.js`** | Database connection, schema creation, safe migrations, and initial seeding. | Uses `DatabaseSync` from `node:sqlite`. Creates 6 tables (`users`, `signups`, `movies`, `bookings`, `payments`, `messages`), runs `ALTER TABLE` migrations safely, and seeds the movies in `default-movies.json` + 1 admin account if empty. |
| **`src/auth.js`** | Password hashing, JWT creation/verification, Google ID token verification, and Express middleware. | `hashPassword` / `verifyPassword` (salted `crypto.scryptSync`), `signToken` (JWT), `verifyGoogleToken` (`google-auth-library`), `verifyToken` (checks Bearer token), `isAdmin` (checks admin role or `ADMIN_EMAILS`). |
| **`src/esewa.js`** | eSewa ePay v2 cryptographic signing and response verification. | Uses Node's `crypto.createHmac('sha256', secretKey)` to sign `total_amount,transaction_uuid,product_code` in Base64, and verifies the Base64 `?data=` payload returned by eSewa. The reply must sign its own status and transaction code. |
| **`src/showtime.js`** | Show date and time rules. | `getShowError` rejects past shows, unknown showtimes, unreleased movies and dates outside the booking window. Uses Nepal time everywhere. |
| **`tests/api.test.js`** | 33 automated API tests (`npm test`). | Uses an in-memory database, simulated payments and a small local mail server. |
| **`src/mailer.js`** | Sends the sign-up code by email with `nodemailer` (SMTP). | If the `SMTP_*` settings are empty, it prints the code in the terminal instead. |
| **`src/khalti.js`** | Khalti ePayment v2 initiation and server-to-server lookup. | Sends `Authorization: Key <KHALTI_SECRET_KEY>` to `https://dev.khalti.com/api/v2/epayment/initiate/` (amount in **paisa**, i.e., `NPR * 100`) and verifies via `/epayment/lookup/`. |
| **`src/server.js`** | Main Express app, CORS, business rules, and all REST API routes. | Pricing engine (`calculateTotal`), 10-minute seat hold logic (`getTakenSeats`), auth routes, movie CRUD, bookings, cancellations, payments, admin stats/refunds/counter bookings, and contact messages. |
| **`.env`** | Environment secrets and config (excluded from Git via `.gitignore`). | Stores `PORT`, `CORS_ORIGIN`, `JWT_SECRET`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, and eSewa/Khalti credentials. |

---

## 3. Core Business Rules & Security Design

1. **Server-Side Pricing (Never Trust the Client):**
   * Even if a user tampers with the frontend request, `POST /api/bookings` ignores client prices and recalculates `totalAmount` on the server using the movie's `is3D` flag and each seat's row (`A–C` Standard vs `D–E` Gold).
   * **2D:** Standard = Rs. 400, Gold = Rs. 500.
   * **3D:** Standard = Rs. 450, Gold = Rs. 550.

2. **10-Minute Seat Hold (Preventing Double Bookings):**
   * Creating a booking sets `status = 'pending'` and `hold_expires_at = now + 10 minutes`.
   * `GET /api/seats` and `POST /api/bookings` treat a seat as **taken** if it belongs to a `paid` booking OR a `pending` booking whose `hold_expires_at > now`.
   * If two users try to book the same seat, the second gets `HTTP 409 Conflict`. If a user abandons checkout, the hold automatically expires after 10 minutes without needing a background cron job.

3. **Non-Destructive Booking Lifecycle:**
   * Bookings are never hard-deleted from the database. They move through states: `pending` → `paid` → `cancelled` → `refunded`.
   * Customers can only cancel a `paid` booking if the showtime is **at least 3 hours away**.
   * Admins can only mark a booking `refunded` if its current status is `cancelled`.
   * `GET /api/admin/stats` calculates `totalRevenue` strictly from `status = 'paid'` bookings.

4. **Role-Based Access Control (RBAC):**
   * **Public:** Browse movies, check seat availability, view ticket prices.
   * **Customer JWT:** Create online bookings, view own bookings (`GET /api/bookings/mine`), cancel own tickets, send contact messages.
   * **Admin JWT:** Add/edit/delete movies, view all bookings & revenue stats, process refunds, issue walk-in cash counter tickets (`source: "counter"`), read contact messages. Admins are blocked (`403`) from normal customer checkout.

5. **SQL Injection Protection:**
   * Every query uses **prepared statements** (`db.prepare('SELECT ... WHERE id = ?').get(id)`) with bound `?` parameters instead of string concatenation.

---

## 4. Top Defense Q&A (Examiner Questions)

**Q1: Why did you use SQLite (`node:sqlite`) instead of MySQL or MongoDB?**
> SQLite is a lightweight, serverless relational database that stores all tables in a single file with zero external server setup, which makes deployment and testing reliable. Using Node.js's built-in `node:sqlite` module also avoids native C++ compilation issues on Windows while still giving us full relational tables, foreign keys, and parameterized prepared statements.

**Q2: What stops a user from opening DevTools and changing the ticket price to Rs. 1?**
> The backend never accepts a price from the frontend. In `POST /api/bookings`, the server looks up the movie in SQLite, checks `is3D` and each seat's row (`A–C` vs `D–E`), calculates `totalAmount` on the server, and stores that exact amount. Both eSewa and Khalti initiation read the amount directly from the database record—not from the request body.

**Q3: How do you prevent fake payment success redirects (e.g., someone manually visiting `/success`)?**
> Visiting `/success` alone never marks a booking as paid. For **eSewa**, the backend decodes the Base64 `data` parameter, recomputes the **HMAC-SHA256 signature** using our secret key, and checks that the signature, status (`COMPLETE`), and `total_amount` match our database. The reply must also sign its `status` and `transaction_code`; otherwise a user could copy the signature from our own payment request and forge a reply. For **Khalti**, the backend makes a direct server-to-server `POST /epayment/lookup/` call using our `KHALTI_SECRET_KEY` to confirm `status === 'Completed'` before updating the booking to `paid`.

**Q4: How do you handle double bookings if two people pick seat A1 at the same time?**
> When the first user submits `POST /api/bookings`, the server immediately checks `getTakenSeats()` and inserts a `pending` booking with a 10-minute `hold_expires_at` timestamp. Because `node:sqlite` (`DatabaseSync`) executes synchronously on Node's single thread, the second request sees `A1` in `takenSeats` and is rejected with `409 Conflict`.

**Q5: What happens if a user selects seats, goes to eSewa, and closes the browser without paying?**
> Their booking stays `pending`, and after 10 minutes `hold_expires_at` is in the past. Our seat availability query filters out expired pending holds, so those seats automatically become available for other customers. If the first customer's payment still arrives after someone else bought the seats, `settlePayment` marks the late booking `cancelled` so the admin refunds it, instead of selling a seat twice.

**Q6: How does Google Sign-In work on the backend without storing Google passwords?**
> The React frontend receives a signed **ID Token** (`credential`) from Google and sends it to `POST /api/auth/google`. Our backend uses `google-auth-library` (`verifyIdToken`) with our `GOOGLE_CLIENT_ID` to cryptographically verify that Google issued the token, extracts the user's verified email/name/picture, upserts the user in SQLite, and returns our own signed **JWT** for subsequent API calls.

**Q7: How are passwords stored for local accounts?**
> In `src/auth.js`, passwords are never stored in plain text. We generate a random 16-byte salt and hash the password using Node's built-in `crypto.scryptSync`, then compare hashes using `crypto.timingSafeEqual` to prevent timing attacks.

**Q8: Why is Khalti's amount multiplied by 100?**
> Khalti's ePayment v2 API requires amounts in **paisa** (1 NPR = 100 paisa), whereas our database and eSewa store amounts in rupees (NPR).

**Q9: Why is there a separate `payments` table?**
> One booking can have several payment attempts (try eSewa, go back, try Khalti). Each attempt gets its own row with a unique transaction ID, so a payment from an earlier attempt is never lost and we have a full payment history.

**Q10: What happens to old bookings when the admin deletes a movie?**
> The movie is only hidden (`isActive = 0`, a "soft delete"). Paid tickets and revenue history stay.

**Q11: How did you test the system?**
> With 33 automated API tests in `backend/tests` using Node's built-in test runner, plus manual testing in the browser. Show them live with `npm test`.

**Q12: How does email verification work at sign-up?**
> `POST /api/auth/register` saves the details in the `signups` table and emails a random 6-digit code. The row is only copied into `users` when `POST /api/auth/register/verify` gets the right code, so an unverified email never has an account. The code is stored as a salted hash, expires after 10 minutes, and stops working after 5 wrong tries. One email can get one code a minute and five an hour, so nobody can guess codes endlessly or flood an inbox. Google users skip this because Google has already verified their email.

---

## 5. "Change It Live" Cheat Sheet
If an examiner asks you to modify a rule on the spot during your defense:

* **Change ticket prices (e.g., make 2D Standard Rs. 350):**
  Open `backend/src/server.js` → find `calculateTotal` → update `400 / 500 / 450 / 550` → save (`Ctrl + S`, `node --watch` reloads automatically). Make the same change in `frontend/src/data/prices.js`, which only displays the prices.
* **Change how long a sign-up code works:**
  Open `backend/src/server.js` → find `OTP_MINUTES` → change `10` → save. The tries and sending limits are next to it.
* **Change the 10-minute seat hold (e.g., to 15 minutes):**
  Open `backend/src/server.js` → find `HOLD_MINUTES` near the top → change `10` to `15` → save.
* **Add a new showtime (e.g., `11:00 PM`) or seat row (e.g., Row `F`):**
  Showtime: add it to `VALID_SHOWTIMES` in `backend/src/showtime.js` and `showtimes` in `frontend/src/pages/MovieDetails.jsx`. Row: add it to `VALID_ROWS` and the `[A-E]` pattern in `isValidSeat` (`backend/src/server.js`), and to `rows` in `frontend/src/pages/Seats.jsx`.
* **Change the 3-hour cancellation cutoff:**
  Open `backend/src/server.js` → find `POST /api/bookings/:id/cancel` → change the `3` hours check → save. Change `CANCEL_HOURS` in `frontend/src/utils/cancel.js` too.
* **Promote a new email to Admin:**
  Open `backend/.env` → append `,newemail@gmail.com` to `ADMIN_EMAILS` → save → restart `npm run dev` (`Ctrl + C` then `npm run dev`). They must then log in with Google.
