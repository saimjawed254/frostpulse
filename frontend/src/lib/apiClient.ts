import {
  makeMockJudgeUser,
  MOCK_CHECKINS,
  MOCK_INCIDENTS,
  MOCK_MEMBERS,
  MOCK_SHELTERS,
  MOCK_VOLUNTEERS,
  MOCK_ZONES,
} from "@/lib/mockData";
import type {
  AdminTier,
  AuthResponse,
  CampStatus,
  CheckIn,
  Incident,
  IncidentStatus,
  MapMemberPin,
  MapVolunteer,
  NearestVolunteer,
  Shelter,
  UserProfile,
  Zone,
} from "@/types/frostpulse";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
const DEFAULT_MOCK = process.env.NEXT_PUBLIC_USE_MOCK !== "false" || !API_BASE;

// Flip individual slices to `true` (live) as Varun and Yash deploy each Lambda!
export const LIVE_ENDPOINTS = {
  auth: !DEFAULT_MOCK && false,
  zones: !DEFAULT_MOCK && false,
  shelters: !DEFAULT_MOCK && false,
  volunteers: !DEFAULT_MOCK && false,
  incidents: !DEFAULT_MOCK && false,
  dispatch: !DEFAULT_MOCK && false,
  simulator: !DEFAULT_MOCK && false,
  checkins: !DEFAULT_MOCK && false,
  reports: !DEFAULT_MOCK && false,
};

const STORAGE_TOKEN_KEY = "frostpulse_id_token";
const STORAGE_USER_KEY = "frostpulse_user";

// Mutable in-memory mock state so local interactions feel completely real
let mockZones: Zone[] = structuredClone(MOCK_ZONES);
let mockIncidents: Incident[] = structuredClone(MOCK_INCIDENTS);
let mockCheckins: CheckIn[] = structuredClone(MOCK_CHECKINS);

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token =
    typeof window !== "undefined" ? localStorage.getItem(STORAGE_TOKEN_KEY) : null;
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API ${res.status}: ${errText}`);
  }
  return res.json() as Promise<T>;
}

export function saveSession(auth: AuthResponse) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_TOKEN_KEY, auth.tokens.idToken);
  localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(auth.user));
}

export function loadStoredUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(STORAGE_USER_KEY);
  return raw ? (JSON.parse(raw) as UserProfile) : null;
}

export function clearSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_USER_KEY);
}

export const api = {
  auth: {
    async judgeLogin(
      persona: "admin" | "citizen" | "volunteer",
      adminTier: AdminTier = "HQ",
      scopeId: string | null = null
    ): Promise<AuthResponse> {
      if (LIVE_ENDPOINTS.auth) {
        const res = await request<AuthResponse>("/auth/judge-login", {
          method: "POST",
          body: JSON.stringify({ persona, adminTier, scopeId }),
        });
        saveSession(res);
        return res;
      }
      const user = makeMockJudgeUser(persona, adminTier, scopeId);
      const res: AuthResponse = {
        tokens: {
          idToken: `mock-jwt-${user.userId}`,
          accessToken: "mock-access",
          refreshToken: "mock-refresh",
          expiresIn: 3600,
        },
        user,
        nextRoute: persona === "admin" ? "/admin" : "/app",
      };
      saveSession(res);
      return res;
    },

    async login(email: string, password: string): Promise<AuthResponse> {
      if (LIVE_ENDPOINTS.auth) {
        const res = await request<AuthResponse>("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        saveSession(res);
        return res;
      }
      const isAdmin = email.toLowerCase().includes("admin");
      const user = makeMockJudgeUser(isAdmin ? "admin" : "citizen");
      user.email = email;
      user.isJudgeDemo = false;
      const res: AuthResponse = {
        tokens: { idToken: `mock-${email}`, accessToken: "a", refreshToken: "r", expiresIn: 3600 },
        user,
        nextRoute: isAdmin ? "/admin" : "/app",
      };
      saveSession(res);
      return res;
    },

    async signup(payload: {
      name: string;
      email: string;
      phone?: string;
      password: string;
      accountType: "member" | "admin";
      adminAccessCode?: string | null;
    }): Promise<AuthResponse> {
      if (LIVE_ENDPOINTS.auth) {
        const res = await request<AuthResponse>("/auth/signup", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        saveSession(res);
        return res;
      }
      const isAdmin = payload.accountType === "admin";
      const user = makeMockJudgeUser(isAdmin ? "admin" : "citizen");
      user.name = payload.name;
      user.email = payload.email;
      user.phone = payload.phone;
      user.isJudgeDemo = false;
      user.onboardingComplete = isAdmin;
      const res: AuthResponse = {
        tokens: { idToken: `mock-${payload.email}`, accessToken: "a", refreshToken: "r", expiresIn: 3600 },
        user,
        nextRoute: isAdmin ? "/admin" : "/app/onboarding",
      };
      saveSession(res);
      return res;
    },

    async updateProfile(profile: Partial<UserProfile>): Promise<{ user: UserProfile; nextRoute: "/app" }> {
      if (LIVE_ENDPOINTS.auth) {
        return request("/users/me/profile", { method: "PUT", body: JSON.stringify(profile) });
      }
      const existing = loadStoredUser() || makeMockJudgeUser("citizen");
      const updated = { ...existing, ...profile, onboardingComplete: true, updatedAt: new Date().toISOString() };
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
      return { user: updated, nextRoute: "/app" };
    },

    async toggleDuty(payload: {
      volunteerMode: boolean;
      available: boolean;
      lat: number;
      lon: number;
    }): Promise<UserProfile> {
      if (LIVE_ENDPOINTS.auth) {
        await request("/users/me/duty", { method: "PATCH", body: JSON.stringify(payload) });
      }
      const existing = loadStoredUser() || makeMockJudgeUser("citizen");
      const updated = { ...existing, ...payload, updatedAt: new Date().toISOString() };
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
      return updated;
    },
  },

  zones: {
    async list(): Promise<Zone[]> {
      if (LIVE_ENDPOINTS.zones) {
        const res = await request<{ zones: Zone[] }>("/zones");
        return res.zones;
      }
      return mockZones;
    },
  },

  shelters: {
    async list(lat?: number, lon?: number): Promise<Shelter[]> {
      if (LIVE_ENDPOINTS.shelters) {
        const qs = lat != null && lon != null ? `?lat=${lat}&lon=${lon}` : "";
        const res = await request<{ shelters: Shelter[] }>(`/shelters${qs}`);
        return res.shelters;
      }
      return MOCK_SHELTERS.map((s) => ({
        ...s,
        distanceM: lat != null && lon != null ? haversineM(lat, lon, s.lat, s.lon) : undefined,
      })).sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
    },
  },

  volunteers: {
    async list(): Promise<MapVolunteer[]> {
      if (LIVE_ENDPOINTS.volunteers) {
        const res = await request<{ volunteers: MapVolunteer[] }>("/volunteers");
        return res.volunteers;
      }
      return MOCK_VOLUNTEERS;
    },
  },

  members: {
    async list(): Promise<MapMemberPin[]> {
      return MOCK_MEMBERS;
    },
  },

  incidents: {
    async list(status: "ACTIVE" | "ALL" = "ACTIVE"): Promise<Incident[]> {
      if (LIVE_ENDPOINTS.incidents) {
        const res = await request<{ incidents: Incident[] }>(`/incidents?status=${status}`);
        return res.incidents;
      }
      return status === "ALL"
        ? mockIncidents
        : mockIncidents.filter((i) => i.status !== "RESOLVED");
    },

    async nearest(incidentId: string): Promise<{ volunteers: NearestVolunteer[]; shelters: Shelter[] }> {
      if (LIVE_ENDPOINTS.dispatch) {
        return request(`/incidents/${incidentId}/nearest`);
      }
      const inc = mockIncidents.find((i) => i.incidentId === incidentId) || mockIncidents[0];
      const volunteers: NearestVolunteer[] = MOCK_VOLUNTEERS.filter((v) => v.available)
        .map((v) => {
          const distanceM = haversineM(inc.lat, inc.lon, v.lat, v.lon);
          return {
            ...v,
            distanceM,
            etaMin: Math.max(1, Math.round(distanceM / 120)),
            ringRadius: (distanceM <= 500 ? "0-500m" : distanceM <= 2000 ? "500m-2km" : ">2km") as
              | "0-500m"
              | "500m-2km"
              | ">2km",
            fogRouteWarning: "Dense fog — caution advised",
          };
        })
        .sort((a, b) => a.distanceM - b.distanceM);

      const shelters = MOCK_SHELTERS.map((s) => ({
        ...s,
        distanceM: haversineM(inc.lat, inc.lon, s.lat, s.lon),
      })).sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
      return { volunteers, shelters };
    },

    async createSos(payload: {
      userId: string;
      lat: number;
      lon: number;
      lang: "hi" | "en";
      symptomNotes: string;
      demoFastMode?: boolean;
    }): Promise<{ deduplicated: boolean; incident: Incident }> {
      if (LIVE_ENDPOINTS.incidents) {
        return request("/sos", { method: "POST", body: JSON.stringify(payload) });
      }
      const nowIso = new Date().toISOString();
      const newInc: Incident = {
        ...MOCK_INCIDENTS[0],
        incidentId: `inc_${Math.random().toString(16).slice(2, 6)}`,
        reporterId: payload.userId,
        lat: payload.lat,
        lon: payload.lon,
        notes: payload.symptomNotes || "Emergency SOS triggered",
        status: "RINGING_500M",
        createdAt: nowIso,
        timeline: [{ at: nowIso, event: "SOS_TRIGGERED", detail: "Mock SOS created locally" }],
      };
      mockIncidents = [newInc, ...mockIncidents];
      return { deduplicated: false, incident: newInc };
    },

    async assign(
      incidentId: string,
      payload: { volunteerId: string; targetShelterId?: string | null; reliefItems?: string[] }
    ): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await request<{ incident: Incident }>(`/incidents/${incidentId}/assign`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        return res.incident;
      }
      const vol = MOCK_VOLUNTEERS.find((v) => v.userId === payload.volunteerId);
      const shl = MOCK_SHELTERS.find((s) => s.shelterId === payload.targetShelterId);
      mockIncidents = mockIncidents.map((inc) =>
        inc.incidentId !== incidentId
          ? inc
          : {
              ...inc,
              status: "DISPATCHED",
              assignedVolunteer: vol
                ? { userId: vol.userId, name: vol.name, distanceM: 240, etaMin: 2 }
                : inc.assignedVolunteer,
              targetShelterId: shl?.shelterId ?? inc.targetShelterId,
              targetShelterName: shl?.name ?? inc.targetShelterName,
              reliefItems: payload.reliefItems ?? inc.reliefItems,
              campStatus: shl ? "NOTIFIED" : inc.campStatus,
              timeline: [
                ...inc.timeline,
                {
                  at: new Date().toISOString(),
                  event: "DISPATCHED",
                  detail: `Assigned ${vol?.name ?? payload.volunteerId}${shl ? ` + ${shl.name}` : ""}`,
                },
              ],
            }
      );
      return mockIncidents.find((i) => i.incidentId === incidentId)!;
    },

    async updateStatus(
      incidentId: string,
      payload: { status: IncidentStatus; actorId: string; note?: string }
    ): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await request<{ incident: Incident }>(`/incidents/${incidentId}/status`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        return res.incident;
      }
      mockIncidents = mockIncidents.map((inc) =>
        inc.incidentId !== incidentId
          ? inc
          : {
              ...inc,
              status: payload.status,
              timeline: [
                ...inc.timeline,
                { at: new Date().toISOString(), event: payload.status, detail: payload.note || payload.status },
              ],
            }
      );
      return mockIncidents.find((i) => i.incidentId === incidentId)!;
    },

    async updateCampStatus(
      incidentId: string,
      payload: { campStatus: CampStatus; note?: string }
    ): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await request<{ incident: Incident }>(`/incidents/${incidentId}/camp-status`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        return res.incident;
      }
      mockIncidents = mockIncidents.map((inc) =>
        inc.incidentId !== incidentId
          ? inc
          : {
              ...inc,
              campStatus: payload.campStatus,
              timeline: [
                ...inc.timeline,
                {
                  at: new Date().toISOString(),
                  event: `CAMP_${payload.campStatus}`,
                  detail: payload.note || `Camp status -> ${payload.campStatus}`,
                },
              ],
            }
      );
      return mockIncidents.find((i) => i.incidentId === incidentId)!;
    },

    async requestBackup(incidentId: string, reason: string): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await request<{ incident: Incident }>(`/incidents/${incidentId}/request-backup`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        return res.incident;
      }
      mockIncidents = mockIncidents.map((inc) =>
        inc.incidentId !== incidentId
          ? inc
          : {
              ...inc,
              hqBackupRequested: true,
              timeline: [...inc.timeline, { at: new Date().toISOString(), event: "HQ_BACKUP_REQUESTED", detail: reason }],
            }
      );
      return mockIncidents.find((i) => i.incidentId === incidentId)!;
    },
  },

  simulator: {
    async triggerColdSnap(payload: {
      zoneId: string;
      tempDropC: number;
      newTempC: number;
      visibilityM: number;
      triggerSeniorCheckins: boolean;
    }): Promise<{ zone: Zone; triggeredCheckins: CheckIn[] }> {
      if (LIVE_ENDPOINTS.simulator) {
        return request("/simulate/cold-snap", { method: "POST", body: JSON.stringify(payload) });
      }
      mockZones = mockZones.map((z) =>
        z.zoneId !== payload.zoneId
          ? z
          : {
              ...z,
              tempC: payload.newTempC,
              feelsLikeC: Number((payload.newTempC - 2.6).toFixed(1)),
              deltaT6h: -Math.abs(payload.tempDropC),
              visibilityM: payload.visibilityM,
              fogWarning: payload.visibilityM <= 200,
              riskLevel: "CRITICAL",
              isSimulated: true,
              tempHistory6h: [...z.tempHistory6h.slice(1), payload.newTempC],
              pendingCheckinCount: z.pendingCheckinCount + 1,
              updatedAt: new Date().toISOString(),
            }
      );
      const zone = mockZones.find((z) => z.zoneId === payload.zoneId)!;
      return { zone, triggeredCheckins: mockCheckins };
    },

    async reset(): Promise<{ reset: boolean }> {
      if (LIVE_ENDPOINTS.simulator) {
        return request("/simulate/reset", { method: "POST" });
      }
      mockZones = structuredClone(MOCK_ZONES);
      mockIncidents = structuredClone(MOCK_INCIDENTS);
      mockCheckins = structuredClone(MOCK_CHECKINS);
      return { reset: true };
    },
  },
};
