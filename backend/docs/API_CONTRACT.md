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
| `POST` | `/api/auth/register` | Public | **Body:** `{ name, email, password }` → **201:** `{ user, token }` |
| `POST` | `/api/auth/login` | Public | **Body:** `{ email, password }` → **200:** `{ user, token }` |
| `GET` | `/api/auth/me` | JWT | **200:** `{ user }` |

*Admins are determined by matching `email` against `ADMIN_EMAILS` in `.env` (or `role === 'admin'`).*

---

## 3. Movies
| Method | Endpoint | Auth | Body / Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/movies` | Public | Array of movie objects |
| `GET` | `/api/movies/:id` | Public | Single movie object (`404` if missing) |
| `POST` | `/api/movies` | Admin | **Body:** `{ title, duration, price?, releaseDate?, description, poster, is3D?, trailerUrl? }` → **201** |
| `PUT` | `/api/movies/:id` | Admin | Partial/full movie fields. Sending `releaseDate: null` or `trailerUrl: null` clears the field. |
| `DELETE` | `/api/movies/:id` | Admin | `{ deleted: true, id }` |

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
| `POST` | `/api/bookings` | Customer JWT | **Body:** `{ movieId, showDate, time, seats, paymentMethod? }`. Calculates `totalAmount` server-side. Returns `403` for admins, `409` if any seat is taken. |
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
| `POST` | `/api/esewa/verify` | Public | **Body:** `{ data }` (Base64 `?data=` query param from eSewa return) → verifies HMAC-SHA256 & amount, marks booking `paid` |
| `POST` | `/api/khalti/initiate` | JWT | **Body:** `{ bookingId }` → **200:** `{ pidx, payment_url }` |
| `POST` | `/api/khalti/verify` | Public | **Body:** `{ pidx }` → verifies via Khalti `/epayment/lookup/`, marks booking `paid` |

*Redirect URLs point to `http://localhost:5173/success?gateway=esewa|khalti&bookingId=...`.*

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
| `POST` | `/api/contact` | Public | **Body:** `{ name, email, subject?, message }` → **201** |
| `GET` | `/api/messages` | Admin | Lists all contact messages (newest first) |

---

## Change Log (Differences from Initial Brief)
1. **SQLite Driver:** Uses Node.js built-in `node:sqlite` (`DatabaseSync`) instead of `better-sqlite3` to avoid native C++ build tool issues on Windows. The SQLite database file (`backend/data/cinenepal.db`) is standard SQLite.
2. **Field Naming:** Uses camelCase JSON fields (`is3D`, `releaseDate`, `trailerUrl`, `bookingId`, `showDate`, `showTime`, `totalAmount`, `paymentMethod`) to match the existing React frontend, while `POST /api/bookings` accepts either `time` or `showTime`.
3. **Extra Local Auth Routes:** Kept `POST /api/auth/register` and `POST /api/auth/login` alongside `POST /api/auth/google` so endpoints can be tested locally without needing a live Google OAuth token.
4. **Khalti Sandbox URL:** Uses Khalti's current sandbox base URL `https://dev.khalti.com/api/v2`.