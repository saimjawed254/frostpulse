import {
  fetchPatnaWeather,
  type WeatherGridPoint,
} from "@/lib/weatherApi";
import { makeMockJudgeUser } from "@/lib/mockData";
import {
  broadcastMockEvent,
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
  mockUpdateIncidentDetails,
  mockUpdateIncidentStatus,
  readDb,
  writeDb,
} from "@/lib/mockStore";
import type {
  AdminTier,
  AuthResponse,
  AuthTokens,
  SignupPendingResponse,
  BroadcastAlert,
  CampStatus,
  CheckIn,
  CommunicationBrief,
  Incident,
  IncidentStatus,
  MapMemberPin,
  MapVolunteer,
  NearestVolunteer,
  Shelter,
  UserProfile,
  Zone,
} from "@/types/frostpulse";

export const IN_SANDBOX_FRAME =
  typeof window !== "undefined" &&
  window.parent !== window &&
  window.name.startsWith("frostpulse-demo-") &&
  (() => {
    try {
      return (
        window.parent.location.origin === window.location.origin &&
        window.parent.location.pathname.startsWith("/sandbox")
      );
    } catch {
      return false;
    }
  })();

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
const DEFAULT_MOCK = process.env.NEXT_PUBLIC_USE_MOCK !== "false" || !API_BASE || IN_SANDBOX_FRAME;
const WEATHER_LIVE = !DEFAULT_MOCK && process.env.NEXT_PUBLIC_ENABLE_WEATHER === "true";
const SOS_LIVE = !DEFAULT_MOCK && process.env.NEXT_PUBLIC_ENABLE_SOS_DISPATCH === "true";

// Flip individual slices to `true` as Varun and Yash ship each live AWS Lambda
export const LIVE_ENDPOINTS = {
  auth: !DEFAULT_MOCK,
  zones: WEATHER_LIVE,
  shelters: SOS_LIVE,
  volunteers: SOS_LIVE,
  members: SOS_LIVE,
  incidents: SOS_LIVE,
  dispatch: SOS_LIVE,
  simulator: WEATHER_LIVE,
  checkins: WEATHER_LIVE,
  voice: !DEFAULT_MOCK && process.env.NEXT_PUBLIC_ENABLE_AI_VOICE === "true",
  reports: SOS_LIVE,
};

export const DEMO_AUTH =
  IN_SANDBOX_FRAME || (DEFAULT_MOCK && process.env.NEXT_PUBLIC_ENABLE_JUDGE_DEMO !== "false");

// Same-origin sandbox frames share a tab's sessionStorage. Each mock frame has its own key space.
function frameKey(key: string) {
  return DEMO_AUTH && window.parent !== window && window.name.startsWith("frostpulse-demo-")
    ? `${window.name}:${key}` : key;
}
const sessionKeyStore = {
  getItem: (key: string) => sessionStorage.getItem(frameKey(key)),
  setItem: (key: string, value: string) => sessionStorage.setItem(frameKey(key), value),
  removeItem: (key: string) => sessionStorage.removeItem(frameKey(key)),
};

const STORAGE_TOKEN_KEY = "frostpulse_tab_id_token";
const STORAGE_ACCESS_KEY = "frostpulse_tab_access_token";
const STORAGE_USER_KEY = "frostpulse_tab_user";
const REFRESH_KEY = "frostpulse_tab_refresh";
type SessionProfile = Pick<AuthResponse, "user" | "nextRoute">;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit, authenticated = !path.startsWith("/auth/")): Promise<T> {
  const token = authenticated && typeof window !== "undefined" ? sessionKeyStore.getItem(STORAGE_TOKEN_KEY) : null;
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new ApiError(res.status, error.code ?? "REQUEST_FAILED", error.message ?? "Request failed.");
  }
  return res.json() as Promise<T>;
}

function post<T>(path: string, body: unknown): Promise<T> {
  if (!LIVE_ENDPOINTS.auth) throw new Error("Configure the FrostPulse authentication API to continue.");
  return request(path, { method: "POST", body: JSON.stringify(body) });
}

let refreshing: Promise<void> | undefined;
async function sessionRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const previous = sessionKeyStore.getItem(STORAGE_TOKEN_KEY);
  const refreshToken = sessionKeyStore.getItem(REFRESH_KEY);
  try {
    return await request<T>(path, init, true);
  } catch (error) {
    const userId = loadStoredUser()?.userId;
    if (!(error instanceof ApiError) || error.status !== 401 || !refreshToken || !userId) throw error;
    if (sessionKeyStore.getItem(REFRESH_KEY) !== refreshToken) throw error;
    if (sessionKeyStore.getItem(STORAGE_TOKEN_KEY) === previous) {
      refreshing ??= post<Omit<AuthTokens, "refreshToken">>("/auth/refresh", { refreshToken, userId })
        .then(({ idToken, accessToken }) => {
          if (sessionKeyStore.getItem(REFRESH_KEY) === refreshToken) {
            sessionKeyStore.setItem(STORAGE_TOKEN_KEY, idToken);
            if (accessToken) {
              sessionKeyStore.setItem(STORAGE_ACCESS_KEY, accessToken);
            }
          }
        })
        .finally(() => { refreshing = undefined; });
      await refreshing;
    }
    if (sessionKeyStore.getItem(REFRESH_KEY) !== refreshToken) throw error;
    return request<T>(path, init, true);
  }
}

export function saveSession(auth: AuthResponse) {
  sessionKeyStore.setItem(STORAGE_TOKEN_KEY, auth.tokens.idToken);
  if (auth.tokens.accessToken) {
    sessionKeyStore.setItem(STORAGE_ACCESS_KEY, auth.tokens.accessToken);
  }
  sessionKeyStore.setItem(STORAGE_USER_KEY, JSON.stringify(auth.user));
  if (auth.user.isJudgeDemo) sessionKeyStore.removeItem(REFRESH_KEY);
  else sessionKeyStore.setItem(REFRESH_KEY, auth.tokens.refreshToken);
}

export function loadAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionKeyStore.getItem(STORAGE_ACCESS_KEY);
}

export function loadStoredUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionKeyStore.getItem(STORAGE_USER_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

export function clearSession() {
  if (typeof window === "undefined") return;
  sessionKeyStore.removeItem(STORAGE_TOKEN_KEY);
  sessionKeyStore.removeItem(STORAGE_ACCESS_KEY);
  sessionKeyStore.removeItem(STORAGE_USER_KEY);
  sessionKeyStore.removeItem(REFRESH_KEY);
}

export const api = {
  auth: {
    async judgeLogin(
      persona: "admin" | "citizen" | "volunteer",
      adminTier: AdminTier = "HQ",
      scopeId: string | null = null
    ): Promise<AuthResponse> {
      if (!DEMO_AUTH) throw new Error("Judge demo is disabled.");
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
      const res = await post<AuthResponse>("/auth/login", { email, password });
      saveSession(res);
      return res;
    },

    signup(payload: {
      name: string;
      email: string;
      phone?: string;
      password: string;
      accountType: "member" | "admin";
      adminAccessCode?: string | null;
    }): Promise<SignupPendingResponse> {
      return post("/auth/signup", payload);
    },

    verify(email: string, code: string): Promise<{ verified: true }> {
      return post("/auth/verify", { email, code });
    },

    resendVerification(email: string): Promise<{ sent: true }> {
      return post("/auth/resend-verification", { email });
    },

    async me(): Promise<SessionProfile | null> {
      if (LIVE_ENDPOINTS.auth && sessionKeyStore.getItem(STORAGE_TOKEN_KEY)) {
        try {
          const result = await sessionRequest<SessionProfile>("/users/me");
          sessionKeyStore.setItem(STORAGE_USER_KEY, JSON.stringify(result.user));
          return result;
        } catch (error) {
          if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error;
          clearSession();
          return null;
        }
      }
      const user = loadStoredUser();
      if (!DEMO_AUTH || !user?.isJudgeDemo) return null;
      return { user, nextRoute: user.role === "admin" ? "/admin" : "/app" };
    },

    async logout(): Promise<void> {
      const refreshToken = sessionKeyStore.getItem(REFRESH_KEY);
      try {
        if (LIVE_ENDPOINTS.auth && refreshToken) await post("/auth/logout", { refreshToken });
      } finally {
        clearSession();
      }
    },

    async updateProfile(profile: Partial<UserProfile>): Promise<{ user: UserProfile; nextRoute: "/app" }> {
      if (LIVE_ENDPOINTS.auth) {
        const result = await sessionRequest<{ user: UserProfile; nextRoute: "/app" }>(
          "/users/me/profile", { method: "PUT", body: JSON.stringify(profile) }
        );
        sessionKeyStore.setItem(STORAGE_USER_KEY, JSON.stringify(result.user));
        return result;
      }
      const existing = loadStoredUser();
      if (!DEMO_AUTH || !existing?.isJudgeDemo) throw new Error("Sign in to continue.");
      const updated: UserProfile = {
        ...existing,
        ...profile,
        onboardingComplete: true,
        updatedAt: new Date().toISOString(),
      };
      sessionKeyStore.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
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
        const updated = await sessionRequest<UserProfile>("/users/me/duty", {
          method: "PATCH", body: JSON.stringify(payload),
        });
        sessionKeyStore.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
        return updated;
      }
      const existing = loadStoredUser();
      if (!DEMO_AUTH || !existing?.isJudgeDemo) throw new Error("Sign in to continue.");
      const updated: UserProfile = {
        ...existing,
        ...payload,
        updatedAt: new Date().toISOString(),
      };
      sessionKeyStore.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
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
        const res = await request<{ zones: Zone[] }>("/zones", undefined, false);
        return res.zones;
      }
      const db = readDb();
      if (DEMO_AUTH) return db.zones;
      return (await fetchPatnaWeather(db.zones)).zones;
    },

    async liveGrid(): Promise<{ zones: Zone[]; gridPoints: WeatherGridPoint[]; source: string }> {
      if (LIVE_ENDPOINTS.zones) return request("/zones", undefined, false);
      const db = readDb();
      if (DEMO_AUTH) return { zones: db.zones, gridPoints: db.zones, source: "simulation" };
      return fetchPatnaWeather(db.zones);
    },
  },

  shelters: {
    async list(lat?: number, lon?: number): Promise<Shelter[]> {
      if (LIVE_ENDPOINTS.shelters) {
        const qs = lat != null && lon != null ? `?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}` : "";
        const res = await request<{ shelters: Shelter[] }>(`/shelters${qs}`, undefined, false);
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
        const res = await sessionRequest<{ volunteers: MapVolunteer[] }>("/volunteers");
        return res.volunteers;
      }
      return readDb().volunteers;
    },
  },

  members: {
    async list(): Promise<MapMemberPin[]> {
      if (LIVE_ENDPOINTS.members) {
        const res = await sessionRequest<{ members: MapMemberPin[] }>("/members");
        return res.members;
      }
      return readDb().members;
    },
  },

  incidents: {
    async list(status: "ACTIVE" | "ALL" = "ACTIVE"): Promise<Incident[]> {
      if (LIVE_ENDPOINTS.incidents) {
        const res = await sessionRequest<{ incidents: Incident[] }>(`/incidents?status=${status}`);
        return res.incidents;
      }
      const list = readDb().incidents;
      return status === "ALL" ? list : list.filter((i) => i.status !== "RESOLVED");
    },

    async nearest(incidentId: string): Promise<{ volunteers: NearestVolunteer[]; shelters: Shelter[] }> {
      if (LIVE_ENDPOINTS.dispatch) {
        return sessionRequest(`/incidents/${encodeURIComponent(incidentId)}/nearest`);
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
        return sessionRequest("/sos", { method: "POST", body: JSON.stringify(payload) });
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
        const res = await sessionRequest<{ incident: Incident }>(`/incidents/${encodeURIComponent(incidentId)}/assign`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        return res.incident;
      }
      return mockAssignIncident(incidentId, payload, DEMO_AUTH);
    },

    async updateStatus(
      incidentId: string,
      payload: { status: IncidentStatus; actorId: string; note?: string }
    ): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await sessionRequest<{ incident: Incident }>(`/incidents/${encodeURIComponent(incidentId)}/status`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        return res.incident;
      }
      return mockUpdateIncidentStatus(incidentId, payload);
    },

    async updateDetails(
      incidentId: string,
      payload: { symptomNotes: string; actorId: string }
    ): Promise<Incident | null> {
      if (!LIVE_ENDPOINTS.dispatch) return mockUpdateIncidentDetails(incidentId, payload);
      const response = await sessionRequest<{ incident: Incident }>(`/incidents/${encodeURIComponent(incidentId)}/details`, {
        method: "PATCH", body: JSON.stringify({ symptomNotes: payload.symptomNotes }),
      });
      return response.incident;
    },

    async updateCampStatus(
      incidentId: string,
      payload: { campStatus: CampStatus; note?: string }
    ): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await sessionRequest<{ incident: Incident }>(`/incidents/${encodeURIComponent(incidentId)}/camp-status`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        return res.incident;
      }
      return mockUpdateCampStatus(incidentId, payload);
    },

    async requestBackup(incidentId: string, reason: string): Promise<Incident> {
      if (LIVE_ENDPOINTS.dispatch) {
        const res = await sessionRequest<{ incident: Incident }>(`/incidents/${encodeURIComponent(incidentId)}/request-backup`, {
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
      if (updated) broadcastMockEvent("INCIDENT_UPDATED", updated);
      return updated!;
    },
  },

  checkins: {
    async list(zoneId?: string): Promise<CheckIn[]> {
      if (LIVE_ENDPOINTS.checkins) {
        const qs = zoneId ? `?zoneId=${encodeURIComponent(zoneId)}` : "";
        const res = await sessionRequest<{ checkins: CheckIn[] }>(`/checkins${qs}`);
        return res.checkins;
      }
      const all = readDb().checkins;
      return zoneId ? all.filter((c) => c.zoneId === zoneId) : all;
    },

    async trigger(zoneId: string): Promise<{ triggeredCount: number; checkins: CheckIn[] }> {
      if (LIVE_ENDPOINTS.checkins) {
        return sessionRequest("/checkins/trigger", { method: "POST", body: JSON.stringify({ zoneId }) });
      }
      const checkins = mockTriggerZoneCheckin(zoneId);
      return { triggeredCount: checkins.length, checkins };
    },

    async respond(
      checkinId: string,
      payload: { response: "OK" | "NEED_RUNNER"; needType?: string }
    ) {
      if (LIVE_ENDPOINTS.checkins) {
        return sessionRequest(`/checkins/${encodeURIComponent(checkinId)}/respond`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      return mockRespondCheckin(checkinId, payload);
    },
  },

  voice: {
    checkin(checkinId: string, lang: "en" | "hi" = "en"): Promise<CommunicationBrief> {
      return sessionRequest(`/checkins/${encodeURIComponent(checkinId)}/voice`, {
        method: "POST", body: JSON.stringify({ lang }),
      });
    },

    incident(incidentId: string, lang: "en" | "hi" = "en"): Promise<CommunicationBrief> {
      return sessionRequest(`/incidents/${encodeURIComponent(incidentId)}/brief`, {
        method: "POST", body: JSON.stringify({ lang }),
      });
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
        const res = await sessionRequest<{ incident: Incident; nearestShelter: Shelter; photoUploadUrl?: string }>(
          "/reports/unhoused",
          {
            method: "POST",
            body: JSON.stringify({
              reporterName: payload.reporterName,
              lat: payload.lat,
              lon: payload.lon,
              peopleCount: payload.peopleCount,
              needsBlanket: payload.needsBlanket,
              needsMedical: payload.needsMedical,
              notes: payload.notes,
              hasPhoto: Boolean(payload.photoPreviewUrl),
            }),
          }
        );
        if (res.photoUploadUrl && payload.photoPreviewUrl) {
          try {
            const blob = await (await fetch(payload.photoPreviewUrl)).blob();
            await fetch(res.photoUploadUrl, {
              method: "PUT",
              headers: { "Content-Type": "image/jpeg" },
              body: blob,
            });
          } catch {
            // Keep incident persisted even if optional photo upload fails
          }
        }
        return res;
      }
      return mockReportUnhoused(payload);
    },
  },

  broadcasts: {
    async list(): Promise<BroadcastAlert[]> {
      if (WEATHER_LIVE) {
        const result = await sessionRequest<{ broadcasts: BroadcastAlert[] }>("/broadcasts");
        return result.broadcasts;
      }
      return readDb().broadcasts || [];
    },
    async send(payload: {
      senderTier: AdminTier;
      zoneId: string | null;
      message: string;
      severity: "INFO" | "WARNING" | "CRITICAL";
    }): Promise<BroadcastAlert> {
      if (WEATHER_LIVE) {
        const result = await sessionRequest<{ alert: BroadcastAlert }>("/broadcasts/alert", {
          method: "POST", body: JSON.stringify(payload),
        });
        return result.alert;
      }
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
        return sessionRequest("/simulate/cold-snap", { method: "POST", body: JSON.stringify(payload) });
      }
      return mockTriggerColdSnap(payload);
    },

    async reset(): Promise<{ reset: boolean }> {
      if (LIVE_ENDPOINTS.simulator) {
        return sessionRequest("/simulate/reset", { method: "POST" });
      }
      mockResetDb();
      return { reset: true };
    },
  },
};
