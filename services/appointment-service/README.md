# MediLink Appointment Service

Appointment microservice for the MediLink hospital appointment booking platform.

Manages appointment booking records and lookups (`appointment-db`).

---

## Table of Contents

- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [API Endpoints](#api-endpoints)

---

## Tech Stack

| Technology          | Purpose                          |
| ------------------- | -------------------------------- |
| Node.js + Express   | HTTP server & routing            |
| MongoDB + Mongoose  | Database & ODM (`appointment-db`) |
| helmet              | Security headers                 |
| cors                | Cross-origin resource sharing    |
| morgan              | Request logging (dev)            |

---

## Getting Started

### Prerequisites

- **Node.js** v18+
- **MongoDB** (local or Atlas)

### Installation

```bash
cd services/appointment-service
npm install
```

### Configuration

```bash
cp .env.example .env
# Edit .env with your MongoDB URI (local or Atlas)
```

### Run in Development

```bash
npm run dev
```

The service starts on port **5003** (or specified `PORT`).

---

## Environment Variables

| Variable    | Description                               | Default                                   |
| ----------- | ----------------------------------------- | ----------------------------------------- |
| `PORT`      | Server port                               | `5003`                                    |
| `NODE_ENV`  | Environment (`development`/`production`)  | `development`                             |
| `MONGO_URI` | Appointment Service MongoDB database URI  | `mongodb://localhost:27017/appointment-db` |

---

## API Endpoints

All endpoints are prefixed with `/api/appointments`.

### 1. List Appointments for a Doctor

**`GET /api/appointments/doctor/:doctorId`**

**Response (200 OK):**
```json
{
  "success": true,
  "count": 0,
  "data": []
}
```

---

### 2. List Appointments for a Patient

**`GET /api/appointments/patient/:patientId`**

**Response (200 OK):**
```json
{
  "success": true,
  "count": 0,
  "data": []
}
```

---

### 3. Health Check

**`GET /health`**

**Response (200 OK):**
```json
{
  "status": "ok",
  "service": "appointment-service"
}
```
