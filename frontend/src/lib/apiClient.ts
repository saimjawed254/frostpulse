import {
  fetchLiveDelhiWeather,
  type WeatherGridPoint,
} from "@/lib/weatherApi";
import { makeMockJudgeUser } from "@/lib/mockData";
import {
  getNearestForIncident,
  haversineM,
  mockAssignIncident,
  mockCreateSos,
  mockReportUnhoused,
  mockResetDb,
  mockRespondCheckin,
  mockSendBroadcast,
  mockTriggerColdSnap,
  mockTriggerZoneCheckin,
  mockUpdateCampStatus,
  mockUpdateIncidentStatus,
  readDb,
  writeDb,
} from "@/lib/mockStore";
import type {
  AdminTier,
  AuthResponse,
  BroadcastAlert,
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

// Flip individual slices to `true` as Varun and Yash ship each live AWS Lambda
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

const STORAGE_TOKEN_KEY = "frostpulse_tab_id_token";
const STORAGE_USER_KEY = "frostpulse_tab_user";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token =
    typeof window !== "undefined" ? sessionStorage.getItem(STORAGE_TOKEN_KEY) : null;
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<T>;
}

// Per-tab sessionStorage lets you open multiple browser tabs acting as Admin, Citizen, Volunteer, and Camp Desk simultaneously!
export function saveSession(auth: AuthResponse) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(STORAGE_TOKEN_KEY, auth.tokens.idToken);
  sessionStorage.setItem(STORAGE_USER_KEY, JSON.stringify(auth.user));
}

export function loadStoredUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(STORAGE_USER_KEY);
  return raw ? (JSON.parse(raw) as UserProfile) : null;
}

export function clearSession() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(STORAGE_TOKEN_KEY);
  sessionStorage.removeItem(STORAGE_USER_KEY);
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
      const db = readDb();
      db.users[user.userId] = user;
      // Unified peer-rescue network: every connected member is both a potential requester and nearby responder
      if (user.role === "member" && !db.volunteers.some((v) => v.userId === user.userId)) {
        db.volunteers.push({
          userId: user.userId,
          name: user.name,
          unitRole: "VOLUNTEER",
          zoneId: user.zoneId,
          lat: user.lat,
          lon: user.lon,
          available: user.available,
          skills: user.skills.length ? user.skills : ["Community Member"],
          activeIncidentId: null,
        });
      }
      writeDb(db);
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
      const db = readDb();
      const matched = Object.values(db.users).find(
        (u) => u.email.toLowerCase() === email.toLowerCase()
      );
      if (matched) {
        const nextRoute =
          matched.role === "admin"
            ? "/admin"
            : matched.onboardingComplete
            ? "/app"
            : "/app/onboarding";
        const res: AuthResponse = {
          tokens: { idToken: `mock-${matched.userId}`, accessToken: "a", refreshToken: "r", expiresIn: 3600 },
          user: matched,
          nextRoute,
        };
        saveSession(res);
        return res;
      }
      const isAdmin = email.toLowerCase().includes("admin");
      const user = makeMockJudgeUser(isAdmin ? "admin" : "citizen");
      user.email = email;
      user.isJudgeDemo = false;
      const res: AuthResponse = {
        tokens: { idToken: `mock-${user.userId}`, accessToken: "a", refreshToken: "r", expiresIn: 3600 },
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
      if (payload.accountType === "admin" && payload.adminAccessCode !== "FROST-ADMIN-2026") {
        throw new Error("Invalid Admin Invite Code (use FROST-ADMIN-2026 for demo)");
      }
      const isAdmin = payload.accountType === "admin";
      const user = makeMockJudgeUser(isAdmin ? "admin" : "citizen");
      user.name = payload.name;
      user.email = payload.email;
      user.phone = payload.phone;
      user.isJudgeDemo = false;
      user.onboardingComplete = isAdmin;
      const db = readDb();
      db.users[user.userId] = user;
      writeDb(db);
      const res: AuthResponse = {
        tokens: { idToken: `mock-${user.userId}`, accessToken: "a", refreshToken: "r", expiresIn: 3600 },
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
      const updated: UserProfile = {
        ...existing,
        ...profile,
        onboardingComplete: true,
        updatedAt: new Date().toISOString(),
      };
      sessionStorage.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
      const db = readDb();
      db.users[updated.userId] = updated;
      if (updated.volunteerMode) {
        const idx = db.volunteers.findIndex((v) => v.userId === updated.userId);
        const entry: MapVolunteer = {
          userId: updated.userId,
          name: updated.name,
          unitRole: "VOLUNTEER",
          zoneId: updated.zoneId,
          lat: updated.lat,
          lon: updated.lon,
          available: updated.available,
          skills: updated.skills.length ? updated.skills : ["Community Responder"],
        };
        if (idx >= 0) db.volunteers[idx] = entry;
        else db.volunteers.push(entry);
      }
      writeDb(db);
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
      const updated: UserProfile = {
        ...existing,
        ...payload,
        updatedAt: new Date().toISOString(),
      };
      sessionStorage.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
      const db = readDb();
      db.users[updated.userId] = updated;
      const idx = db.volunteers.findIndex((v) => v.userId === updated.userId);
      if (payload.volunteerMode) {
        const entry: MapVolunteer = {
          userId: updated.userId,
          name: updated.name,
          unitRole: "VOLUNTEER",
          zoneId: updated.zoneId,
          lat: payload.lat,
          lon: payload.lon,
          available: payload.available,
          skills: updated.skills.length ? updated.skills : ["Community Responder"],
        };
        if (idx >= 0) db.volunteers[idx] = entry;
        else db.volunteers.push(entry);
      } else if (idx >= 0) {
        db.volunteers[idx] = { ...db.volunteers[idx], available: false };
      }
      writeDb(db);
      return updated;
    },
  },

  zones: {
    async list(): Promise<Zone[]> {
      if (LIVE_ENDPOINTS.zones) {
        const res = await request<{ zones: Zone[] }>("/zones");
        return res.zones;
      }
      const db = readDb();
      const live = await fetchLiveDelhiWeather(db.zones);
      db.zones = live.zones;
      writeDb(db);
      return live.zones;
    },

    async liveGrid(): Promise<{ zones: Zone[]; gridPoints: WeatherGridPoint[]; source: string }> {
      const db = readDb();
      const live = await fetchLiveDelhiWeather(db.zones);
      db.zones = live.zones;
      writeDb(db);
      return live;
    },
  },

  shelters: {
    async list(lat?: number, lon?: number): Promise<Shelter[]> {
      if (LIVE_ENDPOINTS.shelters) {
        const qs = lat != null && lon != null ? `?lat=${lat}&lon=${lon}` : "";
        const res = await request<{ shelters: Shelter[] }>(`/shelters${qs}`);
        return res.shelters;
      }
      return readDb()
        .shelters.map((s) => ({
          ...s,
          distanceM: lat != null && lon != null ? haversineM(lat, lon, s.lat, s.lon) : undefined,
        }))
        .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
    },
  },

  volunteers: {
    async list(): Promise<MapVolunteer[]> {
      if (LIVE_ENDPOINTS.volunteers) {
        const res = await request<{ volunteers: MapVolunteer[] }>("/volunteers");
        return res.volunteers;
      }
      return readDb().volunteers;
    },
  },

  members: {
    async list(): Promise<MapMemberPin[]> {
      return readDb().members;
    },
  },

  incidents: {
    async list(status: "ACTIVE" | "ALL" = "ACTIVE"): Promise<Incident[]> {
      if (LIVE_ENDPOINTS.incidents) {
        const res = await request<{ incidents: Incident[] }>(`/incidents?status=${status}`);
        return res.incidents;
      }
      const list = readDb().incidents;
      return status === "ALL" ? list : list.filter((i) => i.status !== "RESOLVED");
    },

    async nearest(incidentId: string): Promise<{ volunteers: NearestVolunteer[]; shelters: Shelter[] }> {
      if (LIVE_ENDPOINTS.dispatch) {
        return request(`/incidents/${incidentId}/nearest`);
      }
      return getNearestForIncident(incidentId);
    },

    async createSos(payload: {
      userId: string;
      reporterName?: string;
      lat: number;
      lon: number;
      lang: "hi" | "en";
      symptomNotes: string;
      demoFastMode?: boolean;
    }): Promise<{ deduplicated: boolean; incident: Incident }> {
      if (LIVE_ENDPOINTS.incidents) {
        return request("/sos", { method: "POST", body: JSON.stringify(payload) });
      }
      const user = loadStoredUser();
      return mockCreateSos({
        ...payload,
        reporterName: payload.reporterName || user?.name || "Citizen",
      });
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
      return mockAssignIncident(incidentId, payload);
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
      return mockUpdateIncidentStatus(incidentId, payload);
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
      return mockUpdateCampStatus(incidentId, payload);
    },

    async requestBackup(incidentId: string, reason: string): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await request<{ incident: Incident }>(`/incidents/${incidentId}/request-backup`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        return res.incident;
      }
      const db = readDb();
      let updated: Incident | null = null;
      db.incidents = db.incidents.map((inc) => {
        if (inc.incidentId !== incidentId) return inc;
        updated = {
          ...inc,
          hqBackupRequested: true,
          timeline: [
            ...inc.timeline,
            { at: new Date().toISOString(), event: "HQ_BACKUP_REQUESTED", detail: reason },
          ],
        };
        return updated;
      });
      writeDb(db);
      return updated!;
    },
  },

  checkins: {
    async list(zoneId?: string): Promise<CheckIn[]> {
      if (LIVE_ENDPOINTS.checkins) {
        const qs = zoneId ? `?zoneId=${zoneId}` : "";
        const res = await request<{ checkins: CheckIn[] }>(`/checkins${qs}`);
        return res.checkins;
      }
      const all = readDb().checkins;
      return zoneId ? all.filter((c) => c.zoneId === zoneId) : all;
    },

    async trigger(zoneId: string): Promise<{ triggeredCount: number; checkins: CheckIn[] }> {
      if (LIVE_ENDPOINTS.checkins) {
        return request("/checkins/trigger", { method: "POST", body: JSON.stringify({ zoneId }) });
      }
      const checkins = mockTriggerZoneCheckin(zoneId);
      return { triggeredCount: checkins.length, checkins };
    },

    async respond(
      checkinId: string,
      payload: { response: "OK" | "NEED_RUNNER"; needType?: string }
    ) {
      if (LIVE_ENDPOINTS.checkins) {
        return request(`/checkins/${checkinId}/respond`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      return mockRespondCheckin(checkinId, payload);
    },
  },

  reports: {
    async unhoused(payload: {
      reporterId: string;
      reporterName: string;
      lat: number;
      lon: number;
      peopleCount: number;
      needsBlanket: boolean;
      needsMedical: boolean;
      notes: string;
      photoPreviewUrl?: string | null;
    }) {
      if (LIVE_ENDPOINTS.reports) {
        return request<{ incident: Incident; nearestShelter: Shelter; photoUploadUrl?: string }>(
          "/reports/unhoused",
          { method: "POST", body: JSON.stringify(payload) }
        );
      }
      return mockReportUnhoused(payload);
    },
  },

  broadcasts: {
    async list(): Promise<BroadcastAlert[]> {
      return readDb().broadcasts || [];
    },
    async send(payload: {
      senderTier: AdminTier;
      zoneId: string | null;
      message: string;
      severity: "INFO" | "WARNING" | "CRITICAL";
    }): Promise<BroadcastAlert> {
      return mockSendBroadcast(payload);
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
      return mockTriggerColdSnap(payload);
    },

    async reset(): Promise<{ reset: boolean }> {
      if (LIVE_ENDPOINTS.simulator) {
        return request("/simulate/reset", { method: "POST" });
      }
      mockResetDb();
      return { reset: true };
    },
  },
};
