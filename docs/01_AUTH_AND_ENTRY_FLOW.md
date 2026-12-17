# FrostPulse — Module 01: Entry, Authentication & Onboarding Flow

> **Scope:** Home Page (`/`) $\rightarrow$ Auth / Judge Bypass $\rightarrow$ Onboarding (`/app/onboarding`) $\rightarrow$ Unified Mobile App (`/app`) or NGO Command Center (`/admin`).  
> **Owners:** **Saim** (UI + Auth Client + Mock Auth) · **Yash** (Cognito User Pool + Auth/User Lambdas + JWT Authorizer)  
> **Status:** **LOCKED v1.0** (All schema decisions finalized)

---

## 1. End-to-End Page & Route Flow

```text
                        +----------------------------------+
                        |        HOME / ENTRY ( / )        |
                        |  - Login (Email + Password)      |
                        |  - Sign Up (Member or Admin+Code)|
                        |  - Judge Bypass Panel:           |
                        |    [Play as Admin]               |
                        |    [Play as Citizen (Duty OFF)]  |
                        |    [Play as Volunteer (Duty ON)] |
                        +----------------+-----------------+
                                         |
            +----------------------------+----------------------------+
            |                                                         |
     (Role == "admin")                                       (Role == "member")
            |                                                         |
            v                                                         v
   +------------------+                             <onboardingComplete == true?>
   |  /admin          |                                 |                   |
   |  Command Center  |                                NO                  YES
   +------------------+                                 |                   |
                                                        v                   v
                                            +-------------------+   +---------------+
                                            | /app/onboarding   |-->| /app          |
                                            | Ward, GPS & Health|   | Citizen /     |
                                            | + Duty Toggle     |   | Volunteer PWA |
                                            +-------------------+   +---------------+
```

### Boot / Session Restore Rule (Every Page Load)
1. Frontend checks `localStorage` for `frostpulse_id_token`.
2. If token exists $\rightarrow$ calls `GET /users/me` with `Authorization: Bearer <idToken>`.
   * `200 OK` $\rightarrow$ stores `user` in app state and routes to `nextRoute` (`/admin`, `/app/onboarding`, or `/app`).
   * `401 Unauthorized` $\rightarrow$ tries `POST /auth/refresh`; if refresh fails, clears tokens and routes to `/`.
3. If no token exists $\rightarrow$ renders `/` (Entry Page).

---

## 2. Locked Auth & Judge Bypass Rules

1. **Identifiers:** **Email + Password required** for Sign-Up and Login. **Phone is optional** (no SMS OTP—avoids India TRAI DLT carrier blocks).
2. **Fast MVP Onboarding (No Trusted Contacts):** `trustedContacts` is omitted for MVP so `/app/onboarding` takes under 15 seconds (Language, Ward/GPS, Optional Health Conditions, Duty Toggle).
3. **Admin Access Control:**
   * Pre-seeded Admin accounts (`admin@frostpulse.in`) work out of the box.
   * Public Sign-Up defaults to `member`. Selecting **Admin** on Sign-Up requires a valid team invite code (`adminAccessCode`, validated against Lambda env var `ADMIN_INVITE_CODE`).
   * Judges can also enter `/admin` immediately via Judge Bypass.
4. **Ephemeral Per-Click Judge Sessions (Concurrent-Safe):**
   * Clicking any Judge Bypass option (`admin`, `citizen`, or `volunteer`) calls `POST /auth/judge-login`, which creates a **fresh temporary Cognito + DynamoDB user** (`judge_<6hex>@demo.frostpulse.in`, `ttl = now + 4h`) populated with realistic persona data (location in Jahangirpuri with minor coordinate jitter, age/health profile, or volunteer skills).
   * Two judges testing simultaneously never overwrite each other's active SOS, duty toggle, or dispatch state.
   * Inside `/admin` or `/app`, the top **Judge Quick-Switch Bar** calls `POST /auth/judge-login` to switch cleanly into a fresh persona session.

---

## 3. Canonical `UserProfile` Schema (Locked)

```ts
export type UserRole = "admin" | "member";
export type PreferredLang = "hi" | "en";
export type HealthCondition =
  | "HYPERTENSION"
  | "HEART_DISEASE"
  | "ASTHMA_COPD"
  | "DIABETES"
  | "MOBILITY_IMPAIRED"
  | "LIVING_ALONE";

export interface AuthTokens {
  idToken: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // seconds (3600)
}

export interface UserProfile {
  userId: string;            // Cognito sub (e.g. "usr_7f9a2c" or "judge_a41b9c")
  email: string;
  phone?: string;            // Optional, e.g. "+919876543210"
  name: string;
  role: UserRole;            // "admin" | "member"
  volunteerMode: boolean;    // true = Duty ON, false = Citizen Mode
  available: boolean;        // true when ready to accept dispatches
  onboardingComplete: boolean;
  isJudgeDemo: boolean;

  // Location & Language
  lang: PreferredLang;
  zoneId: string;            // e.g. "zone_jahangirpuri"
  lat: number;
  lon: number;
  addressLabel?: string;

  // Citizen / Senior Risk Context (used by Bedrock Triage & Cold-Snap Check-Ins)
  age?: number;
  conditions: HealthCondition[];

  // Volunteer Capabilities (when volunteerMode = true)
  skills: string[];          // e.g. ["First Aid", "Blanket Runner", "Two-Wheeler"]
  organization?: string;     // For NGO Admins / Volunteers

  expiresAt?: number;        // Unix epoch seconds (DynamoDB TTL for ephemeral judge users)
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  tokens: AuthTokens;
  user: UserProfile;
  nextRoute: "/admin" | "/app/onboarding" | "/app";
}
```

---

## 4. Complete API Specification for Entry, Auth & Onboarding

**Base URL:** `https://<http-api-id>.execute-api.<region>.amazonaws.com`

### 1) `POST /auth/signup` (Public)
Creates a Cognito user (`member` by default, or `admin` if `accountType === "admin"` with valid `adminAccessCode`), auto-confirms via `PreSignUp` trigger, writes the initial `FrostPulse_Users` item, and returns JWT tokens + `UserProfile`.

```json
// Request
{
  "name": "Priya Nair",
  "email": "priya@example.com",
  "phone": "+919811223344",
  "password": "StrongPassword@123",
  "accountType": "member",
  "adminAccessCode": null
}

// Response (201 Created)
{
  "tokens": {
    "idToken": "<cognito-jwt-id-token>",
    "accessToken": "<cognito-jwt-access-token>",
    "refreshToken": "<cognito-refresh-token>",
    "expiresIn": 3600
  },
  "user": {
    "userId": "usr_7f9a2c",
    "email": "priya@example.com",
    "phone": "+919811223344",
    "name": "Priya Nair",
    "role": "member",
    "volunteerMode": false,
    "available": false,
    "onboardingComplete": false,
    "isJudgeDemo": false,
    "lang": "en",
    "zoneId": "zone_jahangirpuri",
    "lat": 28.7299,
    "lon": 77.1636,
    "conditions": [],
    "skills": [],
    "createdAt": "2026-12-17T16:20:00Z",
    "updatedAt": "2026-12-17T16:20:00Z"
  },
  "nextRoute": "/app/onboarding"
}
```
*If `accountType === "admin"` with valid `adminAccessCode`:* `onboardingComplete` is set to `true` and `nextRoute` is `"/admin"`.  
*Error Codes:* `400 VALIDATION_ERROR` | `403 INVALID_ADMIN_CODE` | `409 EMAIL_ALREADY_EXISTS`.

---

### 2) `POST /auth/login` (Public)
Authenticates `email` + `password` with Cognito, loads the user's `FrostPulse_Users` item, and returns tokens, `user`, and `nextRoute`.

```json
// Request
{
  "email": "priya@example.com",
  "password": "StrongPassword@123"
}

// Response (200 OK)
{
  "tokens": {
    "idToken": "<cognito-jwt-id-token>",
    "accessToken": "<cognito-jwt-access-token>",
    "refreshToken": "<cognito-refresh-token>",
    "expiresIn": 3600
  },
  "user": { "...full UserProfile object..." },
  "nextRoute": "/app"
}
```
*Routing Rule:* `"/admin"` if `role === "admin"`; `"/app/onboarding"` if `role === "member" && !onboardingComplete`; else `"/app"`.  
*Error Codes:* `401 INVALID_CREDENTIALS` | `404 PROFILE_NOT_FOUND`.

---

### 3) `POST /auth/judge-login` (Public — Ephemeral Concurrent-Safe Bypass)
Creates a fresh temporary Cognito + DynamoDB user for the chosen persona (`expiresAt = now + 4h`) so multiple judges/testers can demo simultaneously with real JWTs and rich user data without colliding.

```json
// Request
{
  "persona": "citizen" // "admin" | "citizen" | "volunteer"
}

// Response (200 OK)
{
  "tokens": {
    "idToken": "<cognito-jwt-id-token>",
    "accessToken": "<cognito-jwt-access-token>",
    "refreshToken": "<cognito-refresh-token>",
    "expiresIn": 3600
  },
  "user": {
    "userId": "judge_c94e12",
    "email": "judge_c94e12@demo.frostpulse.in",
    "name": "Ramesh Verma (Demo)",
    "role": "member",
    "volunteerMode": false,
    "available": false,
    "onboardingComplete": true,
    "isJudgeDemo": true,
    "lang": "hi",
    "zoneId": "zone_jahangirpuri",
    "lat": 28.7296,
    "lon": 77.1641,
    "age": 74,
    "conditions": ["HYPERTENSION", "LIVING_ALONE"],
    "skills": [],
    "expiresAt": 1797520800,
    "createdAt": "2026-12-17T16:25:00Z",
    "updatedAt": "2026-12-17T16:25:00Z"
  },
  "nextRoute": "/app"
}
```
*Persona Defaults:*
* `"admin"` $\rightarrow$ `role: "admin"`, `name: "Nisha Coordinator (Demo)"`, `organization: "Delhi Winter Relief Cell"`, `nextRoute: "/admin"`.
* `"citizen"` $\rightarrow$ `role: "member"`, `volunteerMode: false`, `age: 74`, `conditions: ["HYPERTENSION", "LIVING_ALONE"]`, `nextRoute: "/app"`.
* `"volunteer"` $\rightarrow$ `role: "member"`, `volunteerMode: true`, `available: true`, `skills: ["First Aid", "Two-Wheeler"]`, located ~240m from Jahangirpuri center, `nextRoute: "/app"`.

---

### 4) `POST /auth/refresh` (Public)
Exchanges `refreshToken` for fresh `idToken` and `accessToken`.

```json
// Request
{ "refreshToken": "<cognito-refresh-token>", "userId": "judge_c94e12" }

// Response (200 OK)
{
  "idToken": "<new-cognito-jwt-id-token>",
  "accessToken": "<new-cognito-jwt-access-token>",
  "expiresIn": 3600
}
```
*Error Codes:* `401 REFRESH_EXPIRED`.

---

### 5) `GET /users/me` (Protected — `Authorization: Bearer <idToken>`)
Called on app boot/refresh to restore the active `UserProfile` from `claims.sub` and determine `nextRoute`.

```json
// Response (200 OK)
{
  "user": { "...full UserProfile object..." },
  "nextRoute": "/app"
}
```

---

### 6) `PUT /users/me/profile` (Protected — `Authorization: Bearer <idToken>`)
Called on `/app/onboarding` submission and profile edits inside `/app`. Marks `onboardingComplete: true`.

```json
// Request
{
  "name": "Priya Nair",
  "phone": "+919811223344",
  "age": 68,
  "lang": "hi",
  "zoneId": "zone_jahangirpuri",
  "lat": 28.7299,
  "lon": 77.1636,
  "addressLabel": "Block B, Jahangirpuri",
  "conditions": ["HYPERTENSION", "LIVING_ALONE"],
  "volunteerMode": false,
  "skills": []
}

// Response (200 OK)
{
  "user": { "...updated UserProfile with onboardingComplete: true..." },
  "nextRoute": "/app"
}
```

---

### 7) `PATCH /users/me/duty` (Protected — `Authorization: Bearer <idToken>`)
Toggles `volunteerMode` / `available` and updates live GPS coordinates from `/app`.

```json
// Request
{
  "volunteerMode": true,
  "available": true,
  "lat": 28.7310,
  "lon": 77.1658
}

// Response (200 OK)
{
  "userId": "usr_7f9a2c",
  "volunteerMode": true,
  "available": true,
  "lat": 28.7310,
  "lon": 77.1658,
  "updatedAt": "2026-12-17T16:30:00Z"
}
```

---

## 5. Backend Implementation Checklist (For Yash)
1. **Cognito User Pool:**
   * Sign-in identifier: `email`.
   * Groups: `admin` and `member`.
   * `PreSignUp` Lambda trigger: auto-confirms & verifies email (`autoConfirmUser = True`, `autoVerifyEmail = True`) so `POST /auth/signup` works instantaneously without inbox OTPs.
   * App Client: Enable `ALLOW_USER_PASSWORD_AUTH`, `ALLOW_ADMIN_USER_PASSWORD_AUTH`, and `ALLOW_REFRESH_TOKEN_AUTH` (no client secret so public/Lambda calls stay simple).
2. **Ephemeral Judge User Creation (`POST /auth/judge-login`):**
   * Generate `judge_<6hex>@demo.frostpulse.in`, call `cognito.admin_create_user` + `admin_set_user_password` + `admin_add_user_to_group`, call `admin_initiate_auth` to get real JWTs (`sub` = Cognito userId), and write the `FrostPulse_Users` item with `expiresAt = int(time.time()) + 14400` (DynamoDB TTL enabled on `expiresAt`).
3. **API Gateway HTTP API v2 JWT Authorizer:**
   * Attach to `/users/*`, `/sos`, `/incidents/*`, `/reports/*`, `/checkins/*`, and `/simulate/*`.
   * Keep `/auth/*`, `/health`, `/zones`, and `/shelters` public.
   * Enforce `"admin" in claims.get("cognito:groups", [])` inside `PATCH /incidents/{id}/assign` and `POST /simulate/*`.
4. **Admin Invite Code:**
   * Store `ADMIN_INVITE_CODE` as a Lambda environment variable (e.g. `FROST-ADMIN-2026`)—never hardcode in frontend.
