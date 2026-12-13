# MediLink Auth Service

Authentication microservice for the MediLink hospital appointment booking platform.

Handles user registration, login, JWT-based authentication, token refresh, and role-based access control (RBAC) for **patient**, **doctor**, and **admin** roles.

---

## Table of Contents

- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Admin Account Creation](#admin-account-creation)
- [API Endpoints](#api-endpoints)
- [Authentication Flow](#authentication-flow)
- [Middleware (Reusable)](#middleware-reusable)
- [Frontend Integration Notes](#frontend-integration-notes)
- [Future Work](#future-work)

---

## Tech Stack

| Technology          | Purpose                         |
| ------------------- | ------------------------------- |
| Node.js + Express   | HTTP server & routing           |
| MongoDB + Mongoose  | Database & ODM                  |
| bcrypt              | Password hashing                |
| jsonwebtoken        | JWT signing & verification      |
| express-validator   | Input validation & sanitization |
| helmet              | Security headers                |
| cors                | Cross-origin resource sharing   |
| express-rate-limit  | Brute-force protection          |
| morgan              | Request logging (dev)           |
| cookie-parser       | Parse httpOnly cookies          |

---

## Getting Started

### Prerequisites

- **Node.js** v18+
- **MongoDB** (local or Atlas)

### Installation

```bash
cd services/auth-service
npm install
```

### Configuration

```bash
cp .env.example .env
# Edit .env with your actual values (Mongo URI, JWT secrets, etc.)
```

> **Important:** Generate strong, random strings for `JWT_SECRET` and `JWT_REFRESH_SECRET`. Never use the placeholder values in production.

### Create the Admin Account

```bash
npm run seed:admin
```

This reads `ADMIN_EMAIL` and `ADMIN_PASSWORD` from your `.env` file and creates the initial admin user. The script is idempotent.

### Run in Development

```bash
npm run dev
```

The service starts on the port defined in `.env` (default: `5001`).

### Run in Production

```bash
npm start
```

---

## Environment Variables

| Variable               | Description                              | Example                            |
| ---------------------- | ---------------------------------------- | ---------------------------------- |
| `PORT`                 | Server port                              | `5001`                             |
| `NODE_ENV`             | Environment (`development`/`production`) | `development`                      |
| `MONGO_URI`            | MongoDB connection string                | `mongodb://localhost:27017/auth-db` |
| `JWT_SECRET`           | Access token signing secret              | _(random string)_                  |
| `JWT_REFRESH_SECRET`   | Refresh token signing secret             | _(random string)_                  |
| `JWT_EXPIRES_IN`       | Access token lifetime                    | `15m`                              |
| `JWT_REFRESH_EXPIRES_IN` | Refresh token lifetime                 | `7d`                               |
| `FRONTEND_ORIGIN`      | Allowed CORS origin                      | `http://localhost:3000`            |
| `ADMIN_EMAIL`          | Initial admin email (for seed script)    | `admin@medilink.com`               |
| `ADMIN_PASSWORD`       | Initial admin password (for seed script) | _(strong password)_                |

---

## Admin Account Creation

Admin accounts **cannot** be created via the `/register` endpoint. This is by design — the registration endpoint only allows `patient` and `doctor` roles.

To create the initial admin account:

```bash
npm run seed:admin
```

For creating additional admin accounts in the future, a protected admin-creation route (e.g., `POST /api/auth/admin/create` guarded by `requireRole('admin')`) can be added.

---

## API Endpoints

All endpoints are prefixed with `/api/auth`.

### `POST /api/auth/register`

Register a new patient or doctor account.

**Rate limited:** 10 requests / 15 min per IP.

**Request body:**

```json
{
  "name": "Jane Doe",
  "email": "jane@example.com",
  "password": "SecurePass1",
  "role": "patient"
}
```

**Success response (201):**

```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": {
      "id": "64f1a2b3c4d5e6f7a8b9c0d1",
      "name": "Jane Doe",
      "email": "jane@example.com",
      "role": "patient"
    }
  }
}
```

**Error responses:**

- `400` — Validation failed (missing fields, weak password, invalid role)
- `403` — Attempted to register as admin
- `409` — Email already exists

---

### `POST /api/auth/login`

Authenticate with email and password.

**Rate limited:** 10 requests / 15 min per IP.

**Request body:**

```json
{
  "email": "jane@example.com",
  "password": "SecurePass1"
}
```

**Success response (200):**

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "64f1a2b3c4d5e6f7a8b9c0d1",
      "name": "Jane Doe",
      "email": "jane@example.com",
      "role": "patient"
    }
  }
}
```

A `refreshToken` is also set as an **httpOnly cookie** (not in the response body).

**Error responses:**

- `400` — Validation failed
- `401` — Invalid email or password (generic message — does not reveal which is wrong)

---

### `POST /api/auth/refresh`

Exchange a valid refresh token (sent automatically via cookie) for a new access token.

The refresh token is **rotated** on each use: the old token is invalidated and a new one is issued. If a previously-used token is presented (potential replay attack), **all sessions for that user are revoked**.

**Request:** No body required. The refresh token is read from the `refreshToken` httpOnly cookie.

**Success response (200):**

```json
{
  "success": true,
  "message": "Token refreshed successfully",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

A new `refreshToken` cookie is set.

**Error responses:**

- `401` — No refresh token, expired, invalid, or reuse detected

---

### `POST /api/auth/logout`

Revoke the current device's refresh token and clear the cookie.

**Request:** No body required.

**Success response (200):**

```json
{
  "success": true,
  "message": "Logged out successfully"
}
```

---

### `GET /api/auth/me`

Get the current authenticated user's profile.

**Headers:**

```
Authorization: Bearer <accessToken>
```

**Success response (200):**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "64f1a2b3c4d5e6f7a8b9c0d1",
      "name": "Jane Doe",
      "email": "jane@example.com",
      "role": "patient",
      "isVerified": false,
      "authProvider": "local",
      "createdAt": "2024-01-15T10:30:00.000Z"
    }
  }
}
```

**Error responses:**

- `401` — No token, invalid token, or expired token
- `404` — User not found

---

### `GET /health`

Health check endpoint (no auth required).

**Response (200):**

```json
{
  "status": "ok",
  "service": "auth-service"
}
```

---

## Authentication Flow

```
1. Client → POST /register (creates account)
2. Client → POST /login (gets accessToken in body + refreshToken in cookie)
3. Client → GET /me (sends accessToken in Authorization header)
4. When accessToken expires → POST /refresh (cookie auto-sent, gets new accessToken + rotated cookie)
5. Client → POST /logout (revokes refresh token, clears cookie)
```

---

## Middleware (Reusable)

The following middleware can be shared with other microservices that need to verify Auth Service JWTs:

### `verifyToken`

Validates the JWT access token from the `Authorization: Bearer <token>` header. Attaches `{ userId, role }` to `req.user`.

### `requireRole(...roles)`

Checks `req.user.role` against allowed roles. Must be used **after** `verifyToken`.

**Example:**

```javascript
router.get(
  '/admin-dashboard',
  verifyToken,
  requireRole('admin'),
  adminDashboardHandler
);
```

---

## Frontend Integration Notes

> **Important:** Because the refresh token is stored as an `httpOnly` cookie, your frontend **must** send requests with credentials included for cookie-based endpoints (`/login`, `/refresh`, `/logout`) to work correctly.

### Using `fetch`

```javascript
fetch('http://localhost:5001/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include', // ← Required for cookies
  body: JSON.stringify({ email, password }),
});
```

### Using `axios`

```javascript
axios.post(
  'http://localhost:5001/api/auth/login',
  { email, password },
  { withCredentials: true } // ← Required for cookies
);

// Or set globally:
axios.defaults.withCredentials = true;
```

### Cookie Behavior by Environment

| Setting    | Development (`NODE_ENV=development`) | Production (`NODE_ENV=production`) |
| ---------- | ------------------------------------ | ---------------------------------- |
| `secure`   | `false` (works over HTTP)            | `true` (HTTPS only)                |
| `sameSite` | `lax`                                | `strict`                           |
| `httpOnly` | `true`                               | `true`                             |
| `path`     | `/api/auth`                          | `/api/auth`                        |

---

## Future Work

- **Google OAuth login** — The `User` schema already includes `googleId` and `authProvider` fields for this. Implementation is planned but not yet built.
- Registration requires email OTP verification before account creation.
- **Admin-creates-admin route** — A protected endpoint for existing admins to create new admin accounts.
- **Password reset flow** — Forgot password / reset password via email.
- **Logout from all devices** — Revoke all refresh tokens for a user.

## Transactional email

Use Node.js 18+ for native fetch. Startup validates the selected provider.
SMTP is the default and requires SMTP_HOST or SMTP_SERVICE plus SMTP_USER
and SMTP_PASS. Gmail can use smtp.gmail.com on port 587 with SMTP_SECURE=false
and an app password. SMTP_FROM overrides the sender.

For Railway set these variables on the Auth Service only.

    NODE_ENV=production
    EMAIL_PROVIDER=brevo
    BREVO_API_KEY=<set privately in Railway>
    BREVO_SENDER_EMAIL=rakshamshar@gmail.com
    BREVO_SENDER_NAME=MediLink
    BREVO_TIMEOUT_MS=15000

Use the verified sender and a transactional key. Keep existing database, JWT,
phone verification and security settings. Never put the key in Vite variables.
The name and timeout above are defaults. Brevo uses HTTPS POST to
https://api.brevo.com/v3/smtp/email with no SMTP fallback.
EMAIL_PROVIDER also replaces the former profile EMAIL_VERIFICATION_PROVIDER
mock. Profile codes now arrive by email even in development.

Run npm test for local mocked checks. After redeployment, use a controlled inbox
to register a patient, wait for the cooldown, resend and verify the latest code.
Confirm the welcome message. Repeat login, resend and verification. Check the
Brevo transactional logs for delivery or rejection. API acceptance alone does
not confirm inbox delivery. For 401/403 check key permissions and sender approval,
for 400 check the verified sender and request, and for 429 wait before retrying.
If a resend fails, restart registration or login to obtain a new session.
