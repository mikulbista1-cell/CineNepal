# CineNepal Backend API Contract

**Base URL:** `http://localhost:5000`
**CORS Origin:** `http://localhost:5173`
**Auth Header:** `Authorization: Bearer <jwt_token>`

---

## Global Rules
* **Seat Grid:** Rows `A`–`E`, seats `1`–`8` (`A1` through `E8`).
* **Showtimes:** `10:00 AM`, `1:30 PM`, `5:00 PM`, `8:30 PM`.
* **Server-Side Pricing (NPR):**
  * **2D:** Rows `A`–`C` (Standard) = `400`, Rows `D`–`E` (Gold) = `500`
  * **3D:** Rows `A`–`C` (Standard) = `450`, Rows `D`–`E` (Gold) = `550`
* **Booking Statuses:** `pending` | `paid` | `cancelled` | `refunded` (bookings are never deleted).
* **Bookable Shows:** the show must not have started and must be within 4 days (today included). A movie that releases within 4 days can be pre-booked for its first 4 days. Anything else returns `400`. All times are Nepal time (UTC+5:45).
* **Errors:** always JSON, `{ error }`.
* **Seat Hold:** `POST /api/bookings` holds seats for **10 minutes** (`hold_expires_at`). Expired holds are automatically ignored by `GET /api/seats` and seat conflict checks.

---

## 1. Health
| Method | Endpoint | Auth | Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | `{ status: "ok", message }` |

---

## 2. Authentication
| Method | Endpoint | Auth | Body / Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/google` | Public | **Body:** `{ credential }` (or `{ idToken }`) → **200:** `{ user, token }` |
| `POST` | `/api/auth/register` | Public | **Body:** `{ name, email, password }` → emails a 6-digit code, **202:** `{ signupId, email, emailed, expiresInMinutes, resendInSeconds }`. No account exists yet. `emailed` is `false` when SMTP is not set up and the code was printed in the backend terminal. Password needs 6+ characters. Emails in `ADMIN_EMAILS` get `403` (they must use Google). `409` if already registered, `429` if a code was sent too recently, `502` if the email could not be sent. |
| `POST` | `/api/auth/register/verify` | Public | **Body:** `{ signupId, code }` → creates the account, **201:** `{ user, token }`. `400` wrong or expired code, `404` unknown sign-up, `429` after 5 wrong tries. |
| `POST` | `/api/auth/register/resend` | Public | **Body:** `{ signupId }` → sends a new code and cancels the old one, **200:** same shape as `register` |
| `POST` | `/api/auth/login` | Public | **Body:** `{ email, password }` → **200:** `{ user, token }` |
| `GET` | `/api/auth/me` | JWT | **200:** `{ user }` |

*Codes work for 10 minutes. One email can get one code a minute and five an hour.*

*Admins are determined by matching `email` against `ADMIN_EMAILS` in `.env` (or `role === 'admin'`).*

---

## 3. Movies
| Method | Endpoint | Auth | Body / Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/movies` | Public | Array of movie objects |
| `GET` | `/api/movies/:id` | Public | Single movie object (`404` if missing) |
| `POST` | `/api/movies` | Admin | **Body:** `{ title, duration, price?, releaseDate?, description, poster, is3D?, trailerUrl?, bannerUrl? }` → **201** |
| `PUT` | `/api/movies/:id` | Admin | Partial/full movie fields. Sending `releaseDate: null`, `trailerUrl: null` or `bannerUrl: null` clears the field. |
| `DELETE` | `/api/movies/:id` | Admin | `{ deleted: true, id }`. The movie is hidden (`isActive = 0`), so its bookings and revenue are kept. |

**Movie Object Shape:**

    {
      "id": 1,
      "title": "Avengers: Endgame",
      "duration": 181,
      "price": 450,
      "releaseDate": null,
      "description": "...",
      "poster": "https://...",
      "is3D": true,
      "trailerUrl": null,
      "bannerUrl": null,
      "created_at": "2026-12-25 14:00:00"
    }

---

## 4. Seats
| Method | Endpoint | Auth | Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/seats?movieId=&showDate=&time=` | Public | `{ movieId, showDate, time, rows, seatsPerRow, showtimes, takenSeats: ["A1", "D1"] }` |

*`takenSeats` includes all `paid` bookings plus `pending` bookings whose `hold_expires_at` is still in the future.*

---

## 5. Bookings
| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/bookings` | Customer JWT | **Body:** `{ movieId, showDate, time, seats, paymentMethod? }`. Calculates `totalAmount` server-side. Returns `403` for admins, `409` if any seat is taken. If the customer already holds exactly these seats, that booking is returned again (`200`); if they hold some of them, the old hold is released. |
| `GET` | `/api/bookings/mine` | Customer JWT | Returns logged-in user's bookings, excluding `refunded`. |
| `GET` | `/api/bookings/:id` | Owner or Admin | Single booking by `bookingId`. |
| `POST` | `/api/bookings/:id/cancel` | Owner JWT | Only allowed when `status === 'paid'` and showtime is >= 3 hours away. Sets `status = 'cancelled'` and frees seats. |

**Booking Object Shape:**

    {
      "bookingId": "CN-1766671234567-AB12",
      "userId": 2,
      "userEmail": "user@example.com",
      "userName": "Test User",
      "movieId": 1,
      "movieTitle": "Avengers: Endgame",
      "showDate": "2026-12-26",
      "showTime": "5:00 PM",
      "seats": ["A1", "D1"],
      "totalAmount": 1000,
      "status": "pending",
      "paymentMethod": "eSewa",
      "source": "online",
      "transactionUuid": null,
      "refId": null,
      "hold_expires_at": "2026-12-25T14:20:00.000Z",
      "created_at": "2026-12-25 14:10:00"
    }

---

## 6. Payments (Test Mode)
| Method | Endpoint | Auth | Body / Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/esewa/initiate` | JWT | **Body:** `{ bookingId }` → **200:** `{ formUrl, fields }` (submit via HTML form POST to eSewa sandbox) |
| `POST` | `/api/esewa/verify` | Public | **Body:** `{ data }` (Base64 `?data=` query param from eSewa return) → verifies HMAC-SHA256, the signed fields & amount (and asks eSewa's status API when not simulated), marks booking `paid` |
| `POST` | `/api/khalti/initiate` | JWT | **Body:** `{ bookingId }` → **200:** `{ pidx, payment_url }` |
| `POST` | `/api/khalti/verify` | Public | **Body:** `{ pidx }` → verifies via Khalti `/epayment/lookup/`, marks booking `paid` |

*Redirect URLs point to `/success?gateway=esewa|khalti&bookingId=...` on the website address the customer is using.*

*Every attempt is saved in the `payments` table, so a payment made in an older tab still counts. Verifying twice is safe. A `cancelled` or `refunded` booking never becomes `paid` again (`409`). If the hold ended and someone else bought the seats, the late booking becomes `cancelled` (`409`) so the admin can refund it.*

---

## 7. Admin
| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/stats` | Admin | `{ totalMovies, totalUsers, totalRevenue, bookingsByStatus }` (`totalRevenue` counts `paid` only) |
| `GET` | `/api/admin/bookings` | Admin | All bookings, including `refunded` |
| `PATCH` | `/api/admin/bookings/:id/refund` | Admin | Allowed only when `status === 'cancelled'` → sets `status = 'refunded'` |
| `POST` | `/api/admin/bookings/counter` | Admin | **Body:** `{ movieId, showDate, time, seats, customerName? }` → creates `paid` cash booking (`source: "counter"`, `userId: null`) |

---

## 8. Contact
| Method | Endpoint | Auth | Body / Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/contact` | JWT | **Body:** `{ subject?, message }` → **201** (name and email come from the account) |
| `GET` | `/api/messages` | Admin | Lists all contact messages (newest first) |
| `DELETE` | `/api/messages/:id` | Admin | `{ deleted: true, id }` |

---

## Change Log (Differences from Initial Brief)
1. **SQLite Driver:** Uses Node.js built-in `node:sqlite` (`DatabaseSync`) instead of `better-sqlite3` to avoid native C++ build tool issues on Windows. The SQLite database file (`backend/data/cinenepal.db`) is standard SQLite.
2. **Field Naming:** Uses camelCase JSON fields (`is3D`, `releaseDate`, `trailerUrl`, `bookingId`, `showDate`, `showTime`, `totalAmount`, `paymentMethod`) to match the existing React frontend, while `POST /api/bookings` accepts either `time` or `showTime`.
3. **Extra Local Auth Routes:** Kept `POST /api/auth/register` and `POST /api/auth/login` alongside `POST /api/auth/google` so customers can sign up without a Google account.
4. **Khalti Sandbox URL:** Uses Khalti's current sandbox base URL `https://dev.khalti.com/api/v2`.
