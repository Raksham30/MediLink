# MediLink Hospital Service

Hospital microservice for the MediLink hospital appointment booking platform.

Manages hospital data, departments, and doctor-hospital associations (`hospital-db`).

---

## Table of Contents

- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Seeding Data](#seeding-data)
- [API Endpoints](#api-endpoints)
- [Doctor-Hospital Denormalization](#doctor-hospital-denormalization)

---

## Tech Stack

| Technology          | Purpose                       |
| ------------------- | ----------------------------- |
| Node.js + Express   | HTTP server & routing         |
| MongoDB + Mongoose  | Database & ODM (`hospital-db`) |
| helmet              | Security headers              |
| cors                | Cross-origin resource sharing |
| morgan              | Request logging (dev)         |

---

## Getting Started

### Prerequisites

- **Node.js** v18+
- **MongoDB** (local or Atlas)

### Installation

```bash
cd services/hospital-service
npm install
```

### Configuration

```bash
cp .env.example .env
# Edit .env with your MongoDB URIs (local or Atlas)
```

### Run in Development

```bash
npm run dev
```

The service starts on port **5002** (or specified `PORT`).

---

## Environment Variables

| Variable         | Description                                     | Default                                 |
| ---------------- | ----------------------------------------------- | --------------------------------------- |
| `PORT`           | Server port                                     | `5002`                                  |
| `NODE_ENV`       | Environment (`development`/`production`)        | `development`                           |
| `MONGO_URI`      | Hospital Service MongoDB database URI           | `mongodb://localhost:27017/hospital-db` |
| `AUTH_MONGO_URI` | Auth Service MongoDB database URI (for seeding) | `mongodb://localhost:27017/auth-db`     |

---

## Seeding Data

To seed the initial hospital data and link the doctor account (`doc@gmail.com`):

1. Ensure the Auth Service fixed users are seeded first:
   ```bash
   cd ../auth-service
   npm run seed:fixed-users
   ```

2. Run the Hospital Service seed script:
   ```bash
   cd ../hospital-service
   npm run seed:hospital
   ```

This creates `"MediLink General Hospital"` with sample departments and wires the doctor user's `_id` and name into the hospital's `doctors` array.

---

## API Endpoints

All endpoints are prefixed with `/api/hospitals`.

### 1. List All Hospitals

**`GET /api/hospitals`**

**Response (200 OK):**
```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
      "name": "MediLink General Hospital",
      "address": "123 Healthcare Blvd, Medical District, NY 10001",
      "departments": [
        "General Medicine",
        "Cardiology",
        "Neurology",
        "Pediatrics"
      ],
      "doctors": [
        {
          "doctorId": "64f1a2b3c4d5e6f7a8b9c0a1",
          "name": "Dr. John Smith",
          "specialization": "Cardiology"
        }
      ],
      "createdAt": "2026-08-11T12:00:00.000Z",
      "updatedAt": "2026-08-11T12:00:00.000Z"
    }
  ]
}
```

---

### 2. Get Hospital Detail

**`GET /api/hospitals/:id`**

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
    "name": "MediLink General Hospital",
    "address": "123 Healthcare Blvd, Medical District, NY 10001",
    "departments": [
      "General Medicine",
      "Cardiology",
      "Neurology",
      "Pediatrics"
    ],
    "doctors": [
      {
        "doctorId": "64f1a2b3c4d5e6f7a8b9c0a1",
        "name": "Dr. John Smith",
        "specialization": "Cardiology"
      }
    ]
  }
}
```

---

### 3. Get Hospital by Doctor ID

**`GET /api/hospitals/by-doctor/:doctorId`**

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
    "name": "MediLink General Hospital",
    "address": "123 Healthcare Blvd, Medical District, NY 10001",
    "adminId": "64f1a2b3c4d5e6f7a8b9c001",
    "departments": [
      "General Medicine",
      "Cardiology",
      "Neurology",
      "Pediatrics"
    ],
    "doctors": [
      {
        "doctorId": "64f1a2b3c4d5e6f7a8b9c0a1",
        "name": "Dr. John Smith",
        "specialization": "Cardiology"
      }
    ]
  }
}
```

---

### 4. Get Hospitals by Admin ID

**`GET /api/hospitals/by-admin/:adminId`**

**Response (200 OK):**
```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
      "name": "MediLink General Hospital",
      "address": "123 Healthcare Blvd, Medical District, NY 10001",
      "adminId": "64f1a2b3c4d5e6f7a8b9c001",
      "departments": [
        "General Medicine",
        "Cardiology",
        "Neurology",
        "Pediatrics"
      ],
      "doctors": [
        {
          "doctorId": "64f1a2b3c4d5e6f7a8b9c0a1",
          "name": "Dr. John Smith",
          "specialization": "Cardiology"
        }
      ]
    }
  ]
}
```

---

### 5. Add Doctor to Hospital

**`POST /api/hospitals/:hospitalId/doctors`**

**Request Body:**
```json
{
  "doctorId": "64f1a2b3c4d5e6f7a8b9c0a2",
  "name": "Dr. Alice Green",
  "specialization": "Cardiology"
}
```

**Response (201 Created):**
```json
{
  "success": true,
  "message": "Doctor successfully added to hospital",
  "data": { ... }
}
```

**Error Responses:**
- `400 Bad Request`: Missing `doctorId` or `name`
- `404 Not Found`: Hospital not found
- `409 Conflict`: Doctor already assigned to this hospital

---

### 6. Remove Doctor from Hospital

**`DELETE /api/hospitals/:hospitalId/doctors/:doctorId`**

Removes the doctor from this hospital's `doctors` array without deleting their account in `auth-service`.

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Doctor successfully removed from hospital",
  "data": { ... }
}
```

**Error Responses:**
- `404 Not Found`: Hospital or Doctor not found in this hospital

---

## Doctor-Hospital Denormalization

Because `hospital-db` and `auth-db` are separate microservice databases, doctor profile information (`doctorId`, `name`, `specialization`) is denormalized directly inside the `Hospital` model's `doctors` array. This enables fast single-query hospital lookups without requiring cross-service database joins or synchronous HTTP calls during read operations.

