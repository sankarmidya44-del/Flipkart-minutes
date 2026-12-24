# Rider Device Permissions & Operational Setup

## Required Rider Device Permissions
1. **Browser / Device Geolocation Permission**:
   - Riders use `/rider` on a mobile browser over **HTTPS** (browsers block `navigator.geolocation` on insecure HTTP except `localhost`).
   - When the rider clicks **Consent & Start Live GPS**, the browser prompts for location access (`Allow while using the app`).
   - If permission is denied, `/rider` displays the exact geolocation error and does **not** transmit fake coordinates.
2. **Explicit Consent Gate**:
   - The server enforces `rider_tracking.consent_granted = true` and `tracking_enabled = true` via `POST /api/rider/tracking` before `POST /api/rider/location` accepts coordinates.
   - Coordinates are only accepted while the order status is `OUT_FOR_DELIVERY` or `ARRIVED_AT_LOCATION`.
   - Once OTP verification marks the order `DELIVERED`, `tracking_enabled` is automatically disabled server-side.

## Operational Workflow
1. Customer places an order (`ORDER_CONFIRMED` for COD, or `PENDING_PAYMENT` -> `ORDER_CONFIRMED` upon verified Razorpay/Stripe webhook).
2. Dark Store staff (`DARK_STORE_PICKER` or `ADMIN`) sign in to `/admin`, start packing (`PACKING_AT_DARK_STORE`), select an active `DELIVERY_RIDER`, and click **Dispatch to Rider** (`OUT_FOR_DELIVERY`).
3. The assigned rider signs in to `/rider`, sees the dispatched order via SSE, enables GPS sharing, and proceeds to the customer's address.
4. On arrival, the rider clicks **Mark Arrived at Gate** (`ARRIVED_AT_LOCATION`), collects the 4-digit OTP from the customer (delivered via configured Email/SMS), and submits it via **Verify OTP & Deliver**.

## Staleness & Offline Semantics
- **LIVE**: Last GPS ping received within 30 seconds.
- **STALE**: Last GPS ping between 30 and 120 seconds old.
- **OFFLINE**: No GPS ping received yet or last ping older than 120 seconds.
- **CONSENT_PENDING**: Rider has not enabled live location sharing.

