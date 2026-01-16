<template>
  <div class="app-card">
    <div class="flex justify-content-between align-items-center mb-3">
      <div>
        <div class="text-2xl font-semibold">Sınıf Listeleri</div>
        <div class="text-sm text-500">Derslere öğrenci kayıtlarını yönetin</div>
      </div>
    </div>

    <div class="flex gap-3 mb-3">
      <div class="flex-1">
        <label class="font-medium mb-2 block">Ders Seçin</label>
        <Dropdown
          v-model="selectedCourseId"
          :options="courseOptions"
          optionLabel="label"
          optionValue="value"
          placeholder="Ders seçin"
          class="w-full"
          @change="loadEnrollments"
        />
      </div>
      <div v-if="selectedCourseId && canManageCourses" style="align-self: flex-end" class="flex gap-2">
        <input
          ref="fileInput"
          type="file"
          accept=".xlsx,.xls"
          style="display: none"
          @change="handleFileChange"
        />
        <Button
          label="Excel İçe Aktar"
          icon="pi pi-upload"
          severity="secondary"
          outlined
          :loading="saving"
          @click="() => (fileInput as any)?.click()"
        />
        <Button label="Öğrenci Ekle" icon="pi pi-plus" @click="openAddEnrollment" />
      </div>
    </div>

    <div v-if="!selectedCourseId" class="text-center text-500 py-5">
      Lütfen bir ders seçin
    </div>

    <div v-else>
      <div v-if="selectedCourse" class="mb-3 p-3 surface-100 border-round">
        <div class="font-semibold">{{ selectedCourse.code }} - {{ selectedCourse.name }}</div>
        <div class="text-sm text-500">{{ selectedCourse.department?.name }}</div>
      </div>

      <DataTable :value="enrollments" :loading="loading" stripedRows paginator :rows="25">
        <Column field="index" header="#" style="width: 4rem">
          <template #body="{ index }">
            {{ index + 1 }}
          </template>
        </Column>
        <Column field="student.department.name" header="Bölüm" style="width: 14rem" />
        <Column field="student.studentNumber" header="Öğrenci No" style="width: 12rem" />
        <Column field="student.name" header="Adı Soyadı" />
        <Column field="description" header="Açıklama" style="width: 20rem">
          <template #body="{ data }">
            <span v-if="data.description" class="text-500">{{ data.description }}</span>
            <span v-else class="text-400">-</span>
          </template>
        </Column>
        <Column v-if="canManageCourses" header="İşlemler" style="width: 10rem">
          <template #body="{ data }">
            <div class="flex gap-2">
              <Button icon="pi pi-pencil" severity="secondary" size="small" @click="openEditEnrollment(data)" />
              <Button icon="pi pi-trash" severity="danger" size="small" @click="removeEnrollment(data)" />
            </div>
          </template>
        </Column>
      </DataTable>
    </div>

    <Dialog
      v-model:visible="enrollmentDialogOpen"
      :header="editingEnrollmentId ? 'Düzenle' : 'Öğrenci Ekle'"
      :modal="true"
      :style="{ width: '500px' }"
    >
      <div class="flex flex-column gap-3">
        <div class="flex flex-column gap-2">
          <label class="font-medium">Öğrenci <span class="text-red-500">*</span></label>
          <Dropdown
            v-model="enrollmentForm.studentId"
            :options="studentOptions"
            optionLabel="label"
            optionValue="value"
            placeholder="Öğrenci seçin"
            :disabled="!!editingEnrollmentId"
            filter
          />
        </div>

        <div class="flex flex-column gap-2">
          <label class="font-medium">Açıklama</label>
          <InputText
            v-model="enrollmentForm.description"
            placeholder='Örn: "1. Tekrar. Devam almış"'
          />
        </div>
      </div>

      <template #footer>
        <Button label="İptal" severity="secondary" @click="enrollmentDialogOpen = false" />
        <Button label="Kaydet" icon="pi pi-check" :loading="saving" @click="saveEnrollment" />
      </template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { api } from "../api";
import { useToast } from "primevue/usetoast";
import { canManageCourses } from "../store/auth";
import Button from "primevue/button";
import DataTable from "primevue/datatable";
import Column from "primevue/column";
import Dialog from "primevue/dialog";
import InputText from "primevue/inputtext";
import Dropdown from "primevue/dropdown";

type Department = { id: string; name: string };
type Course = {
  id: string;
  code: string;
  name: string;
  classLevel: number;
  departmentId: string;
  department?: Department;
};
type Student = {
  id: string;
  studentNumber: string;
  name: string;
  departmentId: string;
  department?: Department;
};
type Enrollment = {
  id: string;
  courseId: string;
  studentId: string;
  description?: string | null;
  student: Student;
  course: Course;
};

const toast = useToast();

const courses = ref<Course[]>([]);
const students = ref<Student[]>([]);
const enrollments = ref<Enrollment[]>([]);
const selectedCourseId = ref<string | null>(null);
const loading = ref(false);
const saving = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

const courseOptions = computed(() =>
  courses.value.map((c) => ({
    label: `${c.code} - ${c.name} (${c.department?.name ?? "-"})`,
    value: c.id,
  }))
);

const selectedCourse = computed(() => courses.value.find((c) => c.id === selectedCourseId.value));

const studentOptions = computed(() => {
  // Filter out students already enrolled in this course
  const enrolledStudentIds = new Set(enrollments.value.map((e) => e.studentId));
  return students.value
    .filter((s) => !enrolledStudentIds.has(s.id) || s.id === enrollmentForm.value.studentId)
    .map((s) => ({
      label: `${s.studentNumber} - ${s.name} (${s.department?.name ?? "-"})`,
      value: s.id,
    }));
});

const enrollmentDialogOpen = ref(false);
const editingEnrollmentId = ref<string | null>(null);
const enrollmentForm = ref<{ studentId: string; description: string }>({
  studentId: "",
  description: "",
});

async function loadCourses() {
  try {
    const response = await api.get<Course[]>("/api/courses");
    courses.value = response.data;
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "Dersler yüklenemedi",
      life: 4000,
    });
  }
}

async function loadStudents() {
  try {
    const response = await api.get<Student[]>("/api/students");
    students.value = response.data;
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "Öğrenciler yüklenemedi",
      life: 4000,
    });
  }
}

async function loadEnrollments() {
  if (!selectedCourseId.value) {
    enrollments.value = [];
    return;
  }
  loading.value = true;
  try {
    const response = await api.get<Enrollment[]>(`/api/courses/${selectedCourseId.value}/enrollments`);
    enrollments.value = response.data;
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "Kayıtlar yüklenemedi",
      life: 4000,
    });
  } finally {
    loading.value = false;
  }
}

function openAddEnrollment() {
  editingEnrollmentId.value = null;
  enrollmentForm.value = {
    studentId: "",
    description: "",
  };
  enrollmentDialogOpen.value = true;
}

function openEditEnrollment(e: Enrollment) {
  editingEnrollmentId.value = e.id;
  enrollmentForm.value = {
    studentId: e.studentId,
    description: e.description || "",
  };
  enrollmentDialogOpen.value = true;
}

async function saveEnrollment() {
  if (!enrollmentForm.value.studentId || !selectedCourseId.value) return;
  saving.value = true;
  try {
    if (editingEnrollmentId.value) {
      await api.put(`/api/enrollments/${editingEnrollmentId.value}`, {
        description: enrollmentForm.value.description || null,
      });
      toast.add({ severity: "success", summary: "Güncellendi", life: 2000 });
    } else {
      await api.post(`/api/courses/${selectedCourseId.value}/enrollments`, enrollmentForm.value);
      toast.add({ severity: "success", summary: "Eklendi", life: 2000 });
    }
    enrollmentDialogOpen.value = false;
    await loadEnrollments();
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "İşlem başarısız",
      life: 4000,
    });
  } finally {
    saving.value = false;
  }
}

async function removeEnrollment(e: Enrollment) {
  if (!confirm(`Kayıt silinsin mi? (${e.student.studentNumber} - ${e.student.name})`)) return;
  try {
    await api.delete(`/api/enrollments/${e.id}`);
    toast.add({ severity: "success", summary: "Silindi", life: 2000 });
    await loadEnrollments();
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "İşlem başarısız",
      life: 4000,
    });
  }
}

async function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  
  if (!file) {
    return;
  }
  
  if (!selectedCourseId.value) {
    toast.add({
      severity: "warn",
      summary: "Uyarı",
      detail: "Lütfen önce bir ders seçin",
      life: 3000,
    });
    target.value = ""; // Reset input
    return;
  }

  // Check file size (5MB max)
  if (file.size > 5000000) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: "Dosya boyutu 5MB'dan büyük olamaz",
      life: 3000,
    });
    target.value = ""; // Reset input
    return;
  }

  const formData = new FormData();
  formData.append("file", file);

  saving.value = true;
  try {
    const response = await api.post(
      `/api/courses/${selectedCourseId.value}/enrollments/import`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      }
    );

    if (response.data.ok) {
      toast.add({
        severity: "success",
        summary: "İçe Aktarma Başarılı",
        detail: response.data.message,
        life: 5000,
      });
      await loadEnrollments();
    } else {
      toast.add({
        severity: "error",
        summary: "Hata",
        detail: response.data.error || "İçe aktarma başarısız",
        life: 5000,
      });
    }
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "Excel dosyası yüklenemedi",
      life: 5000,
    });
  } finally {
    saving.value = false;
    // Reset file input
    if (fileInput.value) {
      fileInput.value.value = "";
    }
  }
}

onMounted(async () => {
  await Promise.all([loadCourses(), loadStudents()]);
});
</script>

<style scoped></style>
