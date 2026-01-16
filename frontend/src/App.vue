<template>
  <div class="min-h-screen">
    <Menubar v-if="isAuthenticated" :model="menuItems" class="app-menubar border-noround border-x-none border-top-none">
      <template #start>
        <div class="flex align-items-center gap-2 px-2">
          <i class="pi pi-calendar" />
          <span class="font-semibold">Sınav Programı</span>
        </div>
      </template>
      <template #end>
        <div class="flex align-items-center gap-2">
          <span class="text-sm text-500">{{ currentUser?.name }}</span>
          <span class="text-xs text-400">({{ roleLabel }})</span>
          <a :href="swaggerUrl" target="_blank" rel="noreferrer" class="p-button p-button-text">
            Swagger
          </a>
          <Button label="Çıkış" icon="pi pi-sign-out" severity="secondary" text @click="handleLogout" />
        </div>
      </template>
    </Menubar>

    <div class="p-3 md:p-4">
      <router-view />
    </div>
    <Toast />
  </div>
</template>

<script setup lang="ts">
import Menubar from "primevue/menubar";
import Toast from "primevue/toast";
import Button from "primevue/button";
import { computed } from "vue";
import { useRouter } from "vue-router";
import { API_BASE } from "./api";
import { isAuthenticated, currentUser, currentRole, canManageCourses, canManageSchedule, logout } from "./store/auth";

const router = useRouter();

const roleLabels: Record<string, string> = {
  ADMIN: "Yönetici",
  DEPARTMENT_AUTHORITY: "Bölüm Yetkilisi",
  INSTRUCTOR: "Hoca",
  STUDENT: "Öğrenci",
};

const roleLabel = computed(() => currentRole.value ? roleLabels[currentRole.value] || currentRole.value : "");

const menuItems = computed(() => {
  const items: any[] = [
    { label: "Takvim", icon: "pi pi-calendar", command: () => router.push("/schedule") },
  ];

  // Only show management pages to ADMIN and DEPARTMENT_AUTHORITY
  if (canManageCourses.value) {
    items.push(
      { label: "Bölümler", icon: "pi pi-sitemap", command: () => router.push("/departments") },
      { label: "Sınıflar", icon: "pi pi-building", command: () => router.push("/rooms") },
      { label: "Öğretmenler", icon: "pi pi-users", command: () => router.push("/teachers") },
      { label: "Dersler", icon: "pi pi-book", command: () => router.push("/courses") },
      { label: "Öğrenciler", icon: "pi pi-id-card", command: () => router.push("/students") },
      { label: "Sınıf Listeleri", icon: "pi pi-list", command: () => router.push("/class-lists") },
      { label: "Sınav Talepleri", icon: "pi pi-inbox", command: () => router.push("/exam-requests") }
    );
  }

  return items;
});

const swaggerUrl = computed(() => `${API_BASE}/swagger`);

function handleLogout() {
  logout();
  router.push("/login");
}
</script>
