<template>
  <div class="flex align-items-center justify-content-center min-h-screen">
    <div class="app-card" style="width: 400px">
      <div class="text-2xl font-semibold mb-1 text-center">Sınav Programı</div>
      <div class="text-sm text-500 mb-4 text-center">Sisteme giriş yapın</div>

      <Message v-if="error" severity="error" :closable="false" class="mb-3">{{ error }}</Message>

      <div class="flex flex-column gap-3">
        <div class="flex flex-column gap-2">
          <label class="font-medium">Email</label>
          <InputText v-model="email" placeholder="email@example.com" @keyup.enter="handleLogin" />
        </div>

        <div class="flex flex-column gap-2">
          <label class="font-medium">Şifre</label>
          <Password v-model="password" placeholder="Şifre" @keyup.enter="handleLogin" :feedback="false" toggleMask />
        </div>

        <Button label="Giriş Yap" icon="pi pi-sign-in" :loading="loading" class="w-full" @click="handleLogin" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { login } from "../store/auth";
import Button from "primevue/button";
import InputText from "primevue/inputtext";
import Password from "primevue/password";
import Message from "primevue/message";

const router = useRouter();

const email = ref("");
const password = ref("");
const loading = ref(false);
const error = ref<string | null>(null);

async function handleLogin() {
  if (!email.value || !password.value) {
    error.value = "Email ve şifre gerekli";
    return;
  }

  loading.value = true;
  error.value = null;

  const result = await login(email.value, password.value);
  
  if (result.ok) {
    router.push("/");
  } else {
    error.value = result.error || "Giriş başarısız";
  }

  loading.value = false;
}
</script>

<style scoped></style>
