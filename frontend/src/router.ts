import { createRouter, createWebHistory } from "vue-router";
import { isAuthenticated } from "./store/auth";

import LoginPage from "./pages/LoginPage.vue";
import DepartmentsPage from "./pages/DepartmentsPage.vue";
import RoomsPage from "./pages/RoomsPage.vue";
import TeachersPage from "./pages/TeachersPage.vue";
import CoursesPage from "./pages/CoursesPage.vue";
import ExamRequestsPage from "./pages/ExamRequestsPage.vue";
import SchedulePage from "./pages/SchedulePage.vue";
import StudentsPage from "./pages/StudentsPage.vue";
import ClassListPage from "./pages/ClassListPage.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: LoginPage, meta: { requiresAuth: false } },
    { path: "/", redirect: "/schedule" },
    { path: "/departments", component: DepartmentsPage, meta: { requiresAuth: true } },
    { path: "/rooms", component: RoomsPage, meta: { requiresAuth: true } },
    { path: "/teachers", component: TeachersPage, meta: { requiresAuth: true } },
    { path: "/courses", component: CoursesPage, meta: { requiresAuth: true } },
    { path: "/exam-requests", component: ExamRequestsPage, meta: { requiresAuth: true } },
    { path: "/schedule", component: SchedulePage, meta: { requiresAuth: true } },
    { path: "/students", component: StudentsPage, meta: { requiresAuth: true } },
    { path: "/class-lists", component: ClassListPage, meta: { requiresAuth: true } },
  ],
});

// Route guard
router.beforeEach(async (to, from, next) => {
  // Load user if we have a token but no user yet
  if (!isAuthenticated.value && localStorage.getItem("auth_token")) {
    const { loadCurrentUser } = await import("./store/auth");
    await loadCurrentUser();
  }

  if (to.meta.requiresAuth && !isAuthenticated.value) {
    next("/login");
  } else if (to.path === "/login" && isAuthenticated.value) {
    next("/");
  } else {
    next();
  }
});
