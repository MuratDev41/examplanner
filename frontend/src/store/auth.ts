import { ref, computed } from "vue";
import { api } from "../api";

export type UserRole = "ADMIN" | "DEPARTMENT_AUTHORITY" | "INSTRUCTOR" | "STUDENT";

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  departmentId?: string | null;
}

const token = ref<string | null>(localStorage.getItem("auth_token"));
const user = ref<User | null>(null);

// Load user from token on init
if (token.value) {
  loadCurrentUser().catch(() => {
    token.value = null;
    localStorage.removeItem("auth_token");
  });
}

// Set axios interceptor to include token
api.interceptors.request.use((config) => {
  if (token.value) {
    config.headers.Authorization = `Bearer ${token.value}`;
  }
  return config;
});

export async function login(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await api.post<{ ok: boolean; token?: string; user?: User; error?: string }>("/api/auth/login", {
      email,
      password,
    });
    
    if (response.data.ok && response.data.token && response.data.user) {
      token.value = response.data.token;
      user.value = response.data.user;
      localStorage.setItem("auth_token", response.data.token);
      return { ok: true };
    }
    
    return { ok: false, error: response.data.error || "Giriş başarısız" };
  } catch (error: any) {
    return { ok: false, error: error?.response?.data?.error || "Giriş başarısız" };
  }
}

export async function loadCurrentUser(): Promise<void> {
  if (!token.value) return;
  
  try {
    const response = await api.get<{ ok: boolean; user?: User; error?: string }>("/api/auth/me");
    if (response.data.ok && response.data.user) {
      user.value = response.data.user;
    } else {
      token.value = null;
      localStorage.removeItem("auth_token");
      user.value = null;
    }
  } catch {
    token.value = null;
    localStorage.removeItem("auth_token");
    user.value = null;
  }
}

export function logout(): void {
  token.value = null;
  user.value = null;
  localStorage.removeItem("auth_token");
}

export const isAuthenticated = computed(() => !!user.value);
export const currentUser = computed(() => user.value);
export const currentRole = computed(() => user.value?.role);
export const isAdmin = computed(() => user.value?.role === "ADMIN");
export const isDepartmentAuthority = computed(() => user.value?.role === "DEPARTMENT_AUTHORITY");
export const canManageCourses = computed(() => user.value?.role === "ADMIN" || user.value?.role === "DEPARTMENT_AUTHORITY");
export const canManageSchedule = computed(() => user.value?.role === "ADMIN");
