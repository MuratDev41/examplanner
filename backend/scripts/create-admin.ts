import { prisma } from "../src/prisma";
import { hashPassword } from "../src/auth";

async function main() {
  const email = process.argv[2] || "admin@example.com";
  const password = process.argv[3] || "admin123";
  const name = process.argv[4] || "Admin User";

  const hashedPassword = await hashPassword(password);

  try {
    const user = await prisma.user.upsert({
      where: { email },
      update: {
        password: hashedPassword,
        name,
        role: "ADMIN",
      },
      create: {
        email,
        password: hashedPassword,
        name,
        role: "ADMIN",
      },
    });

    console.log(`✓ Admin user created/updated: ${user.email} (${user.name})`);
    console.log(`  Role: ${user.role}`);
  } catch (error: any) {
    console.error("Error creating admin user:", error.message);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
