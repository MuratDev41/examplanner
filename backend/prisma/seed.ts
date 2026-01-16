import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/auth";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding database...");

  // Create departments first
  const dept1 = await prisma.department.upsert({
    where: { name: "Yazılım Mühendisliği" },
    update: {},
    create: {
      name: "Yazılım Mühendisliği",
    },
  });

  const dept2 = await prisma.department.upsert({
    where: { name: "Bilgisayar Mühendisliği" },
    update: {},
    create: {
      name: "Bilgisayar Mühendisliği",
    },
  });

  console.log("✓ Departments created");

  // Create users
  const adminPassword = await hashPassword("admin123");
  const admin = await prisma.user.upsert({
    where: { email: "admin@example.com" },
    update: {},
    create: {
      email: "admin@example.com",
      password: adminPassword,
      name: "Admin User",
      role: "ADMIN",
    },
  });

  const deptAuthPassword = await hashPassword("dept123");
  const deptAuth = await prisma.user.upsert({
    where: { email: "dept@example.com" },
    update: {},
    create: {
      email: "dept@example.com",
      password: deptAuthPassword,
      name: "Bölüm Yetkilisi",
      role: "DEPARTMENT_AUTHORITY",
      departmentId: dept1.id,
    },
  });

  const instructorPassword = await hashPassword("hoca123");
  const instructor1 = await prisma.user.upsert({
    where: { email: "hoca1@example.com" },
    update: {},
    create: {
      email: "hoca1@example.com",
      password: instructorPassword,
      name: "Dr. Öğr. Üyesi Ahmet Yılmaz",
      role: "INSTRUCTOR",
    },
  });

  const instructor2 = await prisma.user.upsert({
    where: { email: "hoca2@example.com" },
    update: {},
    create: {
      email: "hoca2@example.com",
      password: instructorPassword,
      name: "Dr. Öğr. Üyesi Elif Pınar Hacıbeyoğlu",
      role: "INSTRUCTOR",
    },
  });

  const studentPassword = await hashPassword("ogrenci123");
  const student1 = await prisma.user.upsert({
    where: { email: "ogrenci1@example.com" },
    update: {},
    create: {
      email: "ogrenci1@example.com",
      password: studentPassword,
      name: "Mehmet Öğrenci",
      role: "STUDENT",
    },
  });

  const student2 = await prisma.user.upsert({
    where: { email: "ogrenci2@example.com" },
    update: {},
    create: {
      email: "ogrenci2@example.com",
      password: studentPassword,
      name: "Ayşe Öğrenci",
      role: "STUDENT",
    },
  });

  console.log("✓ Users created:");
  console.log(`  - Admin: admin@example.com / admin123`);
  console.log(`  - Bölüm Yetkilisi: dept@example.com / dept123`);
  console.log(`  - Hoca 1: hoca1@example.com / hoca123`);
  console.log(`  - Hoca 2: hoca2@example.com / hoca123`);
  console.log(`  - Öğrenci 1: ogrenci1@example.com / ogrenci123`);
  console.log(`  - Öğrenci 2: ogrenci2@example.com / ogrenci123`);

  console.log("\n✅ Seeding completed!");
}

main()
  .catch((e) => {
    console.error("❌ Error seeding database:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
