# Phase 5 — Geographic Dataset, Demo Seeding & Location Discovery

## Geographic Reference Dataset (`services/hospital-service/src/data/indianLocations.json`)
- **Source**: GeoNames India (`https://download.geonames.org/export/dump/IN.zip`), Creative Commons Attribution 4.0 License (CC BY 4.0).
- **Attribution**: Data © GeoNames (https://www.geonames.org), licensed under CC BY 4.0.
- **Coverage**: 16 States/UTs (including Chandigarh as UT `CH`), 54 cities, 646 localities, totaling 300 demo hospital slots.
- **Validation**: `npm --prefix services/hospital-service run validate:locations` verifies India bounding box (`lat 6.5..37.5`, `lng 68.0..97.5`), locality-to-city proximity (`<= 30 km`), UT mapping, and uniqueness.

## Hospital Schema & Indexes (`services/hospital-service/src/models/Hospital.js`)
- `address`: backward-compatible (supports legacy `String` and structured `{ street, locality, city, state, pincode, country }`).
- `location`: GeoJSON `{ type: "Point", coordinates: [lng, lat] }` (never `[0, 0]`; omitted when coordinates are absent).
- Metadata: `cityId`, `stateCode`, `isActive`, `isArchived`, `isDemo`, `demoHospitalCode`, `dataSource` (`REAL | SYNTHETIC`), `demoDatasetVersion`.
- Indexes: partial `2dsphere` on `location`, `address.state`, `address.city`, `stateCode`, `cityId`, `isActive`, `isDemo`, `demoDatasetVersion`, unique partial `demoHospitalCode`.

## Scripts
- `npm --prefix services/hospital-service run validate:locations`
- `npm --prefix services/hospital-service run seed:demo:dry-run`
- `npm --prefix services/hospital-service run seed:demo` (idempotent batch upsert by `demoHospitalCode`)
- `npm --prefix services/hospital-service run seed:demo:validate`
- `npm --prefix services/hospital-service run seed:demo:cleanup` (dry-run by default; pass `--confirm` to archive/delete demo records only)
- `npm --prefix services/auth-service run seed:demo-accounts` (provisions 5 demo doctors + 2 demo admins; password from `DEMO_ACCOUNT_PASSWORD` or generated securely at runtime)

### Demo Dashboard Accounts
- Doctors: `demo.doc1@medilink.demo` .. `demo.doc5@medilink.demo`
- Hospital Admins: `demo.admin1@medilink.demo`, `demo.admin2@medilink.demo`

## Endpoints
- `GET /api/locations/states`
- `GET /api/locations/cities?stateCode=PB`
- `GET /api/locations/search?q=chandigarh`
- `GET /api/locations/reverse-geocode?lat=...&lng=...`
- `GET /api/hospitals/discover?lat=&lng=&state=&city=&page=&limit=&search=`
- `PATCH /api/hospitals/:hospitalId/location` (Admin owner only)
- `GET /api/hospitals/public` (Preserved backward-compatible endpoint)

## Demo Booking Safeguard
- `services/payment-service/src/services/paymentService.js` rejects `createOrReuseOrder` with HTTP 403 (`DEMO_BOOKING_BLOCKED`) when `hospitalInfo.isDemo` is true and `RAZORPAY_KEY_ID` starts with `rzp_live_` or `NODE_ENV=production` without `DEMO_DATASET_ENABLED=true`.
