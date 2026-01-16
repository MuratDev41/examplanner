<template>
  <div class="app-card">
    <div class="flex justify-content-between align-items-center mb-3">
      <div>
        <div class="text-2xl font-semibold">Öğrenciler</div>
        <div class="text-sm text-500">Öğrenci bilgilerini yönetin</div>
      </div>
      <Button label="Yeni Öğrenci" icon="pi pi-plus" @click="openNew" />
    </div>

    <DataTable :value="items" :loading="loading" stripedRows paginator :rows="20">
      <Column field="studentNumber" header="Öğrenci No" style="width: 12rem" sortable />
      <Column field="name" header="Adı Soyadı" sortable />
      <Column field="department.name" header="Bölüm" sortable />
      <Column header="İşlemler" style="width: 12rem">
        <template #body="{ data }">
          <div class="flex gap-2">
            <Button icon="pi pi-pencil" severity="secondary" size="small" @click="openEdit(data)" />
            <Button icon="pi pi-trash" severity="danger" size="small" @click="remove(data)" />
          </div>
        </template>
      </Column>
    </DataTable>

    <Dialog v-model:visible="dialogOpen" :header="editingId ? 'Düzenle' : 'Yeni Öğrenci'" :modal="true" :style="{ width: '500px' }">
      <div class="flex flex-column gap-3">
        <div class="flex flex-column gap-2">
          <label class="font-medium">Öğrenci No <span class="text-red-500">*</span></label>
          <InputText v-model="form.studentNumber" placeholder="220502001" />
        </div>

        <div class="flex flex-column gap-2">
          <label class="font-medium">Adı Soyadı <span class="text-red-500">*</span></label>
          <InputText v-model="form.name" placeholder="Öğrenci adı" />
        </div>

        <div class="flex flex-column gap-2">
          <label class="font-medium">Bölüm <span class="text-red-500">*</span></label>
          <Dropdown
            v-model="form.departmentId"
            :options="departments"
            optionLabel="name"
            optionValue="id"
            placeholder="Bölüm seçin"
          />
        </div>
      </div>

      <template #footer>
        <Button label="İptal" severity="secondary" @click="dialogOpen = false" />
        <Button label="Kaydet" icon="pi pi-check" :loading="saving" @click="save" />
      </template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from "vue";
import { api } from "../api";
import { useToast } from "primevue/usetoast";
import Button from "primevue/button";
import DataTable from "primevue/datatable";
import Column from "primevue/column";
import Dialog from "primevue/dialog";
import InputText from "primevue/inputtext";
import Dropdown from "primevue/dropdown";

type Department = { id: string; name: string };
type Student = {
  id: string;
  studentNumber: string;
  name: string;
  departmentId: string;
  department?: Department;
};

const toast = useToast();

const items = ref<Student[]>([]);
const departments = ref<Department[]>([]);
const loading = ref(false);
const saving = ref(false);

const dialogOpen = ref(false);
const editingId = ref<string | null>(null);
const form = ref<{ studentNumber: string; name: string; departmentId: string }>({
  studentNumber: "",
  name: "",
  departmentId: "",
});

async function load() {
  loading.value = true;
  try {
    const [s, d] = await Promise.all([
      api.get<Student[]>("/api/students"),
      api.get<Department[]>("/api/departments"),
    ]);
    items.value = s.data;
    departments.value = d.data;
  } finally {
    loading.value = false;
  }
}

function openNew() {
  editingId.value = null;
  form.value = {
    studentNumber: "",
    name: "",
    departmentId: departments.value[0]?.id ?? "",
  };
  dialogOpen.value = true;
}

function openEdit(s: Student) {
  editingId.value = s.id;
  form.value = {
    studentNumber: s.studentNumber,
    name: s.name,
    departmentId: s.departmentId,
  };
  dialogOpen.value = true;
}

async function save() {
  if (!form.value.studentNumber.trim() || !form.value.name.trim() || !form.value.departmentId) return;
  saving.value = true;
  try {
    if (editingId.value) {
      await api.put(`/api/students/${editingId.value}`, form.value);
      toast.add({ severity: "success", summary: "Güncellendi", life: 2000 });
    } else {
      await api.post(`/api/students`, form.value);
      toast.add({ severity: "success", summary: "Eklendi", life: 2000 });
    }
    dialogOpen.value = false;
    await load();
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

async function remove(s: Student) {
  if (!confirm(`Silinsin mi? (${s.studentNumber} - ${s.name})`)) return;
  try {
    await api.delete(`/api/students/${s.id}`);
    toast.add({ severity: "success", summary: "Silindi", life: 2000 });
    await load();
  } catch (e: any) {
    toast.add({
      severity: "error",
      summary: "Hata",
      detail: e?.response?.data?.error ?? e?.message ?? "İşlem başarısız",
      life: 4000,
    });
  }
}

onMounted(load);
</script>

<style scoped></style>
