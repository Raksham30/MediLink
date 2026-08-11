# Auth Service — Test Verification UI

> ⚠️ **Note:** This is a temporary, throwaway verification frontend for visually confirming role-based authentication and JWT cookie flows against the MediLink Auth Service. It is **not** the production frontend.

---

## Features

- **Login Form**: Authenticates against `POST /api/auth/login`, receives JWT access token in memory and httpOnly refresh token cookie.
- **Signup Form**: Registers a new user with default `patient` role against `POST /api/auth/register`.
- **Role-Based Welcome Screen**: Fetches `GET /api/auth/me` using access token and displays:
  - `Welcome, Patient` for patient accounts
  - `Welcome, Doctor` for doctor accounts
  - `Welcome, Admin` for admin accounts
- **Logout**: Revokes session via `POST /api/auth/logout` and clears refresh cookie.

---

## Running Locally

1. Navigate to this directory:
   ```bash
   cd apps/auth-test-ui
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. (Optional) Configure API URL:
   Copy `.env.example` to `.env` if your Auth Service runs on a port other than `5001`:
   ```bash
   VITE_AUTH_API_URL=http://localhost:5001
   ```

4. Start dev server:
   ```bash
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000) in your browser.
