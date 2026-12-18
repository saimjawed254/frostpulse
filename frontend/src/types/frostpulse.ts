// Synced 1:1 with contracts/types.ts so AWS Amplify (appRoot: frontend) builds standalone.

export type UserRole = "admin" | "member";
export type AdminTier = "HQ" | "WARD" | "CAMP";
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
  expiresIn: number;
}

export interface TrustedContact {
  contactId: string;
  name: string;
  relation: string;
  phone: string;
  email?: string;
}

export interface UserProfile {
  userId: string;
  email: string;
  phone?: string;
  name: string;
  role: UserRole;
  adminTier?: AdminTier;
  scopeId?: string | null;
  volunteerMode: boolean;
  available: boolean;
  onboardingComplete: boolean;
  isJudgeDemo: boolean;
  lang: PreferredLang;
  zoneId: string;
  lat: number;
  lon: number;
  addressLabel?: string;
  age?: number;
  conditions: HealthCondition[];
  medicalInstructions?: string;
  trustedContacts?: TrustedContact[];
  skills: string[];
  organization?: string;
  expiresAt?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SignupPendingResponse {
  email: string;
  verificationRequired: true;
}

export interface AuthResponse {
  tokens: AuthTokens;
  user: UserProfile;
  nextRoute: "/admin" | "/app/onboarding" | "/app";
}

export type ZoneRiskLevel = "NORMAL" | "WATCH" | "CRITICAL";

export interface SubZone {
  subZoneId: string;
  zoneId: string;
  code: string; // e.g. "N-04.A"
  name: string;
  polygonCoords: [number, number][]; // [lat, lon]
  riskLevel: ZoneRiskLevel;
  tempC: number;
  activeAlerts: number;
}

export interface Zone {
  zoneId: string;
  name: string;
  wardCode: string;
  lat: number;
  lon: number;
  radiusM: number;
  polygonCoords: [number, number][];
  subZones?: SubZone[];
  tempC: number;
  feelsLikeC: number;
  deltaT6h: number;
  visibilityM: number;
  fogWarning: boolean;
  riskLevel: ZoneRiskLevel;
  isSimulated: boolean;
  tempHistory6h: number[];
  activeIncidentCount: number;
  pendingCheckinCount: number;
  updatedAt: string;
}

export type ShelterType = "SHELTER" | "CLINIC" | "RELIEF_CAMP";

export interface Shelter {
  shelterId: string;
  zoneId: string;
  name: string;
  type: ShelterType;
  managedByOrg: string;
  lat: number;
  lon: number;
  address: string;
  bedsTotal: number;
  bedsOpen: number;
  blanketsOpen: number;
  isOpen: boolean;
  hasMedicalAid: boolean;
  distanceM?: number;
}

export type IncidentType = "SOS" | "UNHOUSED" | "MED_CHECK";
export type IncidentStatus =
  | "OPEN"
  | "RINGING_500M"
  | "ESCALATED_2KM"
  | "DISPATCHED"
  | "EN_ROUTE"
  | "RESOLVED"
  | "DECLINED";

export type CampStatus = "NONE" | "NOTIFIED" | "PREPARING" | "HANDED_OVER" | "ARRIVED";
export type DispatchType = "MEDICAL_CLINIC" | "BLANKET_SHELTER_TRANSFER" | "PHARMACY_RUNNER";

export interface CommunicationBrief {
  text: string;
  language: "en" | "hi";
  topics: Array<"CHEST_TIGHTNESS" | "BREATHING_TROUBLE" | "ACCIDENT_OR_FALL" | "SHIVERING">;
  source: "bedrock" | "template";
  audioUrl: string | null;
  expiresIn: number | null;
}

export interface ClinicalTriage {
  severityScore: number;
  confidence: number;
  dispatchType: DispatchType;
  rationale: string;
  checklist: string[];
  hindiVoiceScript: string;
  englishVoiceScript: string;
}

export interface TimelineEntry {
  at: string;
  event: string;
  detail: string;
}

export interface Incident {
  incidentId: string;
  type: IncidentType;
  status: IncidentStatus;
  reporterId: string;
  reporterName: string;
  zoneId: string;
  zoneName: string;
  lat: number;
  lon: number;
  notes: string;
  triage: ClinicalTriage;
  audioUrl?: string | null;
  photoUrl?: string | null;
  stepFunction?: {
    executionArn: string;
    stage: string;
    escalateInSec?: number;
  } | null;
  assignedVolunteer?: {
    userId: string;
    name: string;
    distanceM?: number;
    etaMin?: number;
  } | null;
  targetShelterId?: string | null;
  targetShelterName?: string | null;
  reliefItems?: string[];
  campStatus: CampStatus;
  hqBackupRequested: boolean;
  timeline: TimelineEntry[];
  createdAt: string;
}

export type MapUnitRole = "RELIEF_DRIVER" | "VOLUNTEER" | "MEMBER" | "ADMIN_NODE";

export interface MapVolunteer {
  userId: string;
  name: string;
  unitRole?: MapUnitRole;
  zoneId: string;
  lat: number;
  lon: number;
  available: boolean;
  skills: string[];
  vehicle?: string;
  activeIncidentId?: string | null;
}

export interface MapMemberPin {
  userId: string;
  name: string;
  zoneId: string;
  lat: number;
  lon: number;
  age: number;
  riskTag: string;
  checkinStatus: "OK" | "PENDING" | "NEED_RUNNER";
}

export interface NearestVolunteer {
  userId: string;
  name: string;
  zoneId: string;
  skills: string[];
  distanceM: number;
  etaMin: number;
  ringRadius: "0-500m" | "500m-2km" | ">2km";
  available: boolean;
  lat: number;
  lon: number;
  fogRouteWarning?: string;
}

export interface CheckIn {
  checkinId: string;
  userId: string;
  userName: string;
  zoneId: string;
  status: "PENDING" | "OK" | "NEED_RUNNER";
  hindiScript: string;
  englishScript: string;
  audioUrl?: string | null;
  createdIncidentId?: string | null;
  createdAt: string;
}

export interface BroadcastAlert {
  alertId: string;
  senderTier: AdminTier;
  zoneId: string | null; // null = city-wide
  message: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  createdAt: string;
}

export type WsEventType =
  | "ZONE_ALERT"
  | "CHECKIN_ALERT"
  | "SOS_CREATED"
  | "SIM_TICK"
  | "TRUSTED_CONTACT_NOTIFIED"
  | "VOICE_CALL_INCOMING"
  | "ESCALATION_2KM"
  | "CAMP_TASK_ASSIGNED"
  | "BROADCAST_ALERT"
  | "INCIDENT_UPDATED";

export interface WsEnvelope<T = unknown> {
  event: WsEventType;
  payload: T;
  timestamp: string;
}

export function isInJurisdiction(
  target: { zoneId?: string; shelterId?: string; targetShelterId?: string },
  admin: UserProfile | null
): boolean {
  if (!admin || admin.role !== "admin") return false;
  if (admin.adminTier === "HQ") return true;
  if (!admin.scopeId) return false;
  if (admin.adminTier === "WARD") return target.zoneId === admin.scopeId;
  if (admin.adminTier === "CAMP") {
    return (
      target.shelterId === admin.scopeId ||
      target.targetShelterId === admin.scopeId
    );
  }
  return false;
}
