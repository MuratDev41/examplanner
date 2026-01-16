import { Elysia, t } from "elysia";
import { cors } from "@elysiajs/cors";
import { swagger } from "@elysiajs/swagger";
import { prisma } from "./src/prisma";
import { generateSchedule } from "./src/scheduler";
import { renderTimetablePdf, type TimetableDay, type TimetableEvent } from "./src/pdf";
import { authenticateUser, signJWT, verifyJWT, hashPassword, type UserPayload, type UserRole } from "./src/auth";
import * as XLSX from "xlsx";

function toAsciiFilename(input: string) {
  // Keep it HTTP-header-safe (ASCII). Replace Turkish chars and strip others.
  const map: Record<string, string> = {
    ı: "i",
    İ: "I",
    ş: "s",
    Ş: "S",
    ğ: "g",
    Ğ: "G",
    ü: "u",
    Ü: "U",
    ö: "o",
    Ö: "O",
    ç: "c",
    Ç: "C",
  };

  const replaced = input
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("");

  return replaced
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 180);
}

function contentDispositionAttachment(filenameUtf8: string) {
  const ascii = toAsciiFilename(filenameUtf8) || "download.pdf";
  const encoded = encodeURIComponent(filenameUtf8);
  // RFC5987 filename* is ASCII-safe (percent-encoded) but preserves UTF-8 name.
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

// Helper function for role-based authorization
function requireAuth(allowedRoles: UserRole[]) {
  return ({ user, set }: { user: UserPayload | null; set: any }) => {
    if (!user) {
      set.status = 401;
      return { ok: false, error: "Giriş gerekli" };
    }
    if (!allowedRoles.includes(user.role)) {
      set.status = 403;
      return { ok: false, error: "Bu işlem için yetkiniz yok" };
    }
  };
}

// Helper function to check department authority can only access their department
function requireDepartmentAccess(user: UserPayload | null, departmentId: string | undefined) {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role === "DEPARTMENT_AUTHORITY") {
    return user.departmentId === departmentId;
  }
  return false;
}

const app = new Elysia()
  .use(
    cors({
      origin: true,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    })
  )
  .use(
    swagger({
      path: "/swagger",
      documentation: {
        info: { title: "Exam Planning API", version: "0.1.0" },
      },
    })
  )
  .get("/health", () => ({ ok: true }))

  // Auth endpoints
  .post(
    "/api/auth/login",
    async ({ body, set }) => {
      const user = await authenticateUser(body.email, body.password);
      if (!user) {
        set.status = 401;
        return { ok: false, error: "Geçersiz email veya şifre" };
      }
      const token = await signJWT(user);
      return { ok: true, token, user };
    },
    { body: t.Object({ email: t.String(), password: t.String() }) }
  )
  .get("/api/auth/me", async ({ headers, set }) => {
    const authHeader = headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      set.status = 401;
      return { ok: false, error: "Token gerekli" };
    }
    const token = authHeader.substring(7);
    const payload = await verifyJWT(token);
    if (!payload) {
      set.status = 401;
      return { ok: false, error: "Geçersiz token" };
    }
    const user = await prisma.user.findUnique({
      where: { id: payload.id },
      include: { department: true },
    });
    if (!user) {
      set.status = 401;
      return { ok: false, error: "Kullanıcı bulunamadı" };
    }
    return {
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        departmentId: user.departmentId,
      },
    };
  })

  // Auth middleware
  .derive(async ({ headers }): Promise<{ user: UserPayload | null }> => {
    const authHeader = headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return { user: null };
    }
    const token = authHeader.substring(7);
    const payload = await verifyJWT(token);
    return { user: payload };
  })

  // Departments - View: all authenticated, Create/Update/Delete: ADMIN only
  .get("/api/departments", async ({ user }) => {
    if (!user) {
      return prisma.department.findMany({ orderBy: { name: "asc" } });
    }
    // All authenticated users can view
    return prisma.department.findMany({ orderBy: { name: "asc" } });
  })
  .post(
    "/api/departments",
    async ({ body, user, set }) => {
      const check = requireAuth(["ADMIN"])({ user, set });
      if (check) return check;
      return prisma.department.create({ data: body });
    },
    { body: t.Object({ name: t.String({ minLength: 1 }) }) }
  )
  .put(
    "/api/departments/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN"])({ user, set });
      if (check) return check;
      return prisma.department.update({ where: { id: params.id }, data: body });
    },
    { body: t.Object({ name: t.String({ minLength: 1 }) }) }
  )
  .delete("/api/departments/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN"])({ user, set });
    if (check) return check;
    return prisma.department.delete({ where: { id: params.id } });
  })

  // Rooms - View: all authenticated, Create/Update/Delete: ADMIN only
  .get("/api/rooms", async ({ user }) => {
    // All authenticated users can view
    return prisma.room.findMany({ orderBy: { name: "asc" } });
  })
  .post(
    "/api/rooms",
    async ({ body, user, set }) => {
      const check = requireAuth(["ADMIN"])({ user, set });
      if (check) return check;
      return prisma.room.create({ data: body });
    },
    { body: t.Object({ name: t.String({ minLength: 1 }), capacity: t.Number() }) }
  )
  .put(
    "/api/rooms/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN"])({ user, set });
      if (check) return check;
      return prisma.room.update({ where: { id: params.id }, data: body });
    },
    { body: t.Object({ name: t.String({ minLength: 1 }), capacity: t.Number() }) }
  )
  .delete("/api/rooms/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN"])({ user, set });
    if (check) return check;
    return prisma.room.delete({ where: { id: params.id } });
  })

  // Teachers (+ availability) - View: all authenticated, Create/Update/Delete: ADMIN, DEPARTMENT_AUTHORITY
  .get("/api/teachers", async ({ user }) => {
    // All authenticated users can view
    const teachers = await prisma.teacher.findMany({
      orderBy: { name: "asc" },
      include: { availability: true },
    });
    return teachers.map((t) => ({
      id: t.id,
      name: t.name,
      availableDays: t.availability.map((a) => a.dayOfWeek).sort((a, b) => a - b),
    }));
  })
  .post(
    "/api/teachers",
    async ({ body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      return prisma.teacher.create({
        data: {
          name: body.name,
          availability: {
            create: body.availableDays.map((d) => ({ dayOfWeek: d })),
          },
        },
      });
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1 }),
        availableDays: t.Array(t.Number()),
      }),
    }
  )
  .put(
    "/api/teachers/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      return prisma.teacher.update({
        where: { id: params.id },
        data: {
          name: body.name,
          availability: {
            deleteMany: {},
            create: body.availableDays.map((d) => ({ dayOfWeek: d })),
          },
        },
      });
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1 }),
        availableDays: t.Array(t.Number()),
      }),
    }
  )
  .delete("/api/teachers/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
    if (check) return check;
    return prisma.teacher.delete({ where: { id: params.id } });
  })

  // Courses - View: all authenticated, Create/Update/Delete: ADMIN, DEPARTMENT_AUTHORITY (only their dept)
  .get("/api/courses", async ({ user }) => {
    // All authenticated users can view
    return prisma.course.findMany({
      orderBy: [{ department: { name: "asc" } }, { code: "asc" }],
      include: { department: true },
    });
  })
  .post(
    "/api/courses",
    async ({ body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Department authority can only create courses for their department
      if (user?.role === "DEPARTMENT_AUTHORITY" && user.departmentId !== body.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüze ders ekleyebilirsiniz" };
      }
      return prisma.course.create({ data: body });
    },
    {
      body: t.Object({
        code: t.String({ minLength: 1 }),
        name: t.String({ minLength: 1 }),
        departmentId: t.String({ minLength: 1 }),
        classLevel: t.Number(),
      }),
    }
  )
  .put(
    "/api/courses/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Check department access for update
      if (user?.role === "DEPARTMENT_AUTHORITY") {
        const course = await prisma.course.findUnique({ where: { id: params.id } });
        if (!course || course.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Sadece kendi bölümünüzün derslerini düzenleyebilirsiniz" };
        }
        if (body.departmentId && body.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Ders başka bir bölüme taşınamaz" };
        }
      }
      return prisma.course.update({ where: { id: params.id }, data: body });
    },
    {
      body: t.Object({
        code: t.String({ minLength: 1 }),
        name: t.String({ minLength: 1 }),
        departmentId: t.String({ minLength: 1 }),
        classLevel: t.Number(),
      }),
    }
  )
  .delete("/api/courses/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
    if (check) return check;
    // Check department access for delete
    if (user?.role === "DEPARTMENT_AUTHORITY") {
      const course = await prisma.course.findUnique({ where: { id: params.id } });
      if (!course || course.departmentId !== user.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüzün derslerini silebilirsiniz" };
      }
    }
    return prisma.course.delete({ where: { id: params.id } });
  })

  // Exam requests - View: all authenticated, Create/Update/Delete: ADMIN, DEPARTMENT_AUTHORITY
  .get("/api/exam-requests", async ({ user }) => {
    // All authenticated users can view
    return prisma.examRequest.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        course: { include: { department: true } },
        teacher: true,
      },
    });
  })
  .post(
    "/api/exam-requests",
    async ({ body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Department authority can only create exam requests for their department's courses
      if (user?.role === "DEPARTMENT_AUTHORITY") {
        const course = await prisma.course.findUnique({ where: { id: body.courseId } });
        if (!course || course.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Sadece kendi bölümünüzün dersleri için sınav talebi oluşturabilirsiniz" };
        }
      }
      return prisma.examRequest.create({ data: body });
    },
    {
      body: t.Object({
        courseId: t.String({ minLength: 1 }),
        teacherId: t.String({ minLength: 1 }),
        studentCount: t.Number(),
        durationMinutes: t.Number(),
      }),
    }
  )
  .put(
    "/api/exam-requests/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Check department access for update
      if (user?.role === "DEPARTMENT_AUTHORITY") {
        const examRequest = await prisma.examRequest.findUnique({
          where: { id: params.id },
          include: { course: true },
        });
        if (!examRequest || examRequest.course.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Sadece kendi bölümünüzün sınav taleplerini düzenleyebilirsiniz" };
        }
      }
      return prisma.examRequest.update({ where: { id: params.id }, data: body });
    },
    {
      body: t.Object({
        courseId: t.String({ minLength: 1 }),
        teacherId: t.String({ minLength: 1 }),
        studentCount: t.Number(),
        durationMinutes: t.Number(),
      }),
    }
  )
  .delete("/api/exam-requests/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
    if (check) return check;
    // Check department access for delete
    if (user?.role === "DEPARTMENT_AUTHORITY") {
      const examRequest = await prisma.examRequest.findUnique({
        where: { id: params.id },
        include: { course: true },
      });
      if (!examRequest || examRequest.course.departmentId !== user.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüzün sınav taleplerini silebilirsiniz" };
      }
    }
    return prisma.examRequest.delete({ where: { id: params.id } });
  })

  // Students - View: all authenticated, Create/Update/Delete: ADMIN, DEPARTMENT_AUTHORITY
  .get("/api/students", async ({ user }) => {
    // All authenticated users can view
    return prisma.student.findMany({
      orderBy: [{ department: { name: "asc" } }, { studentNumber: "asc" }],
      include: { department: true },
    });
  })
  .post(
    "/api/students",
    async ({ body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Department authority can only create students for their department
      if (user?.role === "DEPARTMENT_AUTHORITY" && user.departmentId !== body.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüze öğrenci ekleyebilirsiniz" };
      }
      return prisma.student.create({ data: body });
    },
    {
      body: t.Object({
        studentNumber: t.String({ minLength: 1 }),
        name: t.String({ minLength: 1 }),
        departmentId: t.String({ minLength: 1 }),
      }),
    }
  )
  .put(
    "/api/students/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Check department access for update
      if (user?.role === "DEPARTMENT_AUTHORITY") {
        const student = await prisma.student.findUnique({ where: { id: params.id } });
        if (!student || student.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Sadece kendi bölümünüzün öğrencilerini düzenleyebilirsiniz" };
        }
        if (body.departmentId && body.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Öğrenci başka bir bölüme taşınamaz" };
        }
      }
      return prisma.student.update({ where: { id: params.id }, data: body });
    },
    {
      body: t.Object({
        studentNumber: t.String({ minLength: 1 }),
        name: t.String({ minLength: 1 }),
        departmentId: t.String({ minLength: 1 }),
      }),
    }
  )
  .delete("/api/students/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
    if (check) return check;
    // Check department access for delete
    if (user?.role === "DEPARTMENT_AUTHORITY") {
      const student = await prisma.student.findUnique({ where: { id: params.id } });
      if (!student || student.departmentId !== user.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüzün öğrencilerini silebilirsiniz" };
      }
    }
    return prisma.student.delete({ where: { id: params.id } });
  })

  // Course Enrollments (Class Lists)
  .get("/api/courses/:courseId/enrollments", async ({ params, user, set }) => {
    if (!user) {
      set.status = 401;
      return { ok: false, error: "Giriş gerekli" };
    }
    const enrollments = await prisma.courseEnrollment.findMany({
      where: { courseId: params.courseId },
      include: {
        student: { include: { department: true } },
        course: { include: { department: true } },
      },
      orderBy: { student: { studentNumber: "asc" } },
    });
    return enrollments;
  })
  .post(
    "/api/courses/:courseId/enrollments",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Check if course belongs to user's department (for DEPARTMENT_AUTHORITY)
      if (user?.role === "DEPARTMENT_AUTHORITY") {
        const course = await prisma.course.findUnique({ where: { id: params.courseId } });
        if (!course || course.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Sadece kendi bölümünüzün derslerine kayıt ekleyebilirsiniz" };
        }
      }
      return prisma.courseEnrollment.create({
        data: {
          courseId: params.courseId,
          studentId: body.studentId,
          description: body.description || null,
        },
        include: {
          student: { include: { department: true } },
          course: { include: { department: true } },
        },
      });
    },
    {
      body: t.Object({
        studentId: t.String({ minLength: 1 }),
        description: t.Optional(t.String()),
      }),
    }
  )
  .put(
    "/api/enrollments/:id",
    async ({ params, body, user, set }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;
      // Check department access
      if (user?.role === "DEPARTMENT_AUTHORITY") {
        const enrollment = await prisma.courseEnrollment.findUnique({
          where: { id: params.id },
          include: { course: true },
        });
        if (!enrollment || enrollment.course.departmentId !== user.departmentId) {
          set.status = 403;
          return { ok: false, error: "Sadece kendi bölümünüzün ders kayıtlarını düzenleyebilirsiniz" };
        }
      }
      return prisma.courseEnrollment.update({
        where: { id: params.id },
        data: { description: body.description || null },
        include: {
          student: { include: { department: true } },
          course: { include: { department: true } },
        },
      });
    },
    {
      body: t.Object({
        description: t.Optional(t.String()),
      }),
    }
  )
  .delete("/api/enrollments/:id", async ({ params, user, set }) => {
    const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
    if (check) return check;
    // Check department access
    if (user?.role === "DEPARTMENT_AUTHORITY") {
      const enrollment = await prisma.courseEnrollment.findUnique({
        where: { id: params.id },
        include: { course: true },
      });
      if (!enrollment || enrollment.course.departmentId !== user.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüzün ders kayıtlarını silebilirsiniz" };
      }
    }
    return prisma.courseEnrollment.delete({ where: { id: params.id } });
  })
  .post(
    "/api/courses/:courseId/enrollments/import",
    async ({ params, user, set, request }) => {
      const check = requireAuth(["ADMIN", "DEPARTMENT_AUTHORITY"])({ user, set });
      if (check) return check;

      // Check if course belongs to user's department (for DEPARTMENT_AUTHORITY)
      const course = await prisma.course.findUnique({
        where: { id: params.courseId },
        include: { department: true },
      });
      if (!course) {
        set.status = 404;
        return { ok: false, error: "Ders bulunamadı" };
      }
      if (user?.role === "DEPARTMENT_AUTHORITY" && course.departmentId !== user.departmentId) {
        set.status = 403;
        return { ok: false, error: "Sadece kendi bölümünüzün derslerine kayıt ekleyebilirsiniz" };
      }

      try {
        // Parse multipart/form-data
        const formData = await request.formData();
        const file = formData.get("file") as File | null;
        if (!file) {
          set.status = 400;
          return { ok: false, error: "Dosya gerekli" };
        }

        const arrayBuffer = await file.arrayBuffer();
        const workbook = XLSX.read(arrayBuffer, { type: "array" });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const data = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" }) as any[][];

        // Find header row (looking for: #, Bölüm, Öğrenci no, Adı Soyadı, Açıklama)
        let headerRowIndex = -1;
        for (let i = 0; i < Math.min(data.length, 10); i++) {
          const row = data[i].map((cell: any) => String(cell).trim().toLowerCase());
          if (
            row.includes("#") &&
            (row.includes("bölüm") || row.includes("bolum")) &&
            (row.includes("öğrenci no") || row.includes("ogrenci no") || row.includes("öğrenci") || row.includes("ogrenci")) &&
            (row.includes("adı soyadı") || row.includes("adi soyadi") || row.includes("ad soyad") || row.includes("name"))
          ) {
            headerRowIndex = i;
            break;
          }
        }

        if (headerRowIndex === -1) {
          set.status = 400;
          return { ok: false, error: "Excel formatı geçersiz. Lütfen doğru formatı kullanın (#, Bölüm, Öğrenci no, Adı Soyadı, Açıklama)" };
        }

        const headerRow = data[headerRowIndex].map((cell: any) => String(cell).trim());
        const colIndex: Record<string, number> = {};
        headerRow.forEach((val: string, idx: number) => {
          const normalized = val.toLowerCase();
          if (normalized === "#" || normalized === "numara") colIndex.num = idx;
          if (normalized.includes("bölüm") || normalized.includes("bolum") || normalized.includes("depart")) colIndex.dept = idx;
          if (normalized.includes("öğrenci no") || normalized.includes("ogrenci no") || (normalized.includes("öğrenci") && normalized.includes("no")) || (normalized.includes("ogrenci") && normalized.includes("no"))) colIndex.studentNo = idx;
          if (normalized.includes("adı soyadı") || normalized.includes("adi soyadi") || normalized.includes("ad soyad") || normalized.includes("name")) colIndex.name = idx;
          if (normalized.includes("açıklama") || normalized.includes("aciklama") || normalized.includes("note")) colIndex.desc = idx;
        });

        if (!colIndex.dept || !colIndex.studentNo || !colIndex.name) {
          set.status = 400;
          return { ok: false, error: "Eksik sütunlar. Bölüm, Öğrenci no ve Adı Soyadı sütunları gerekli" };
        }

        // Process rows
        const results = { created: 0, updated: 0, errors: [] as string[] };
        
        await prisma.$transaction(async (tx) => {
          for (let i = headerRowIndex + 1; i < data.length; i++) {
            const row = data[i];
            if (!row || row.every((cell: any) => !cell || String(cell).trim() === "")) continue;

            const deptName = String(row[colIndex.dept] || "").trim();
            const studentNo = String(row[colIndex.studentNo] || "").trim();
            const studentName = String(row[colIndex.name] || "").trim();
            const description = colIndex.desc !== undefined ? String(row[colIndex.desc] || "").trim() : null;

            if (!deptName || !studentNo || !studentName) {
              results.errors.push(`Satır ${i + 1}: Eksik bilgi`);
              continue;
            }

            // Get or create department
            let department = await tx.department.findUnique({ where: { name: deptName } });
            if (!department) {
              department = await tx.department.create({ data: { name: deptName } });
            }

            // Get or create student
            let student = await tx.student.findUnique({ where: { studentNumber: studentNo } });
            if (!student) {
              student = await tx.student.create({
                data: {
                  studentNumber: studentNo,
                  name: studentName,
                  departmentId: department.id,
                },
              });
              results.created++;
            } else {
              // Update student name and department if changed
              if (student.name !== studentName || student.departmentId !== department.id) {
                student = await tx.student.update({
                  where: { id: student.id },
                  data: {
                    name: studentName,
                    departmentId: department.id,
                  },
                });
              }
              results.updated++;
            }

            // Create or update enrollment
            await tx.courseEnrollment.upsert({
              where: {
                courseId_studentId: {
                  courseId: params.courseId,
                  studentId: student.id,
                },
              },
              update: {
                description: description || null,
              },
              create: {
                courseId: params.courseId,
                studentId: student.id,
                description: description || null,
              },
            });
          }
        });

        return {
          ok: true,
          message: `${results.created + results.updated} öğrenci işlendi (${results.created} yeni, ${results.updated} güncellendi)`,
          results,
        };
      } catch (error: any) {
        console.error("Excel import error:", error);
        set.status = 400;
        return { ok: false, error: error.message || "Excel dosyası işlenirken hata oluştu" };
      }
    }
  )

  // Generate schedule - ADMIN only
  .post(
    "/api/schedules/generate",
    async ({ body, set, user }) => {
      const check = requireAuth(["ADMIN"])({ user, set });
      if (check) return check;
      const rooms = await prisma.room.findMany();
      const requests = await prisma.examRequest.findMany({
        include: {
          course: true,
          teacher: { include: { availability: true } },
        },
      });

      const input = requests.map((r) => ({
        id: r.id,
        studentCount: r.studentCount,
        durationMinutes: r.durationMinutes,
        course: {
          id: r.course.id,
          code: r.course.code,
          name: r.course.name,
          departmentId: r.course.departmentId,
        },
        teacher: {
          id: r.teacher.id,
          name: r.teacher.name,
          availableDays: r.teacher.availability.map((a) => a.dayOfWeek),
        },
      }));

      const result = generateSchedule({
        examRequests: input,
        rooms,
        days: body.days,
        slots: body.slots,
      });

      if (!result.ok) {
        set.status = 400;
        return { ok: false, error: result.error };
      }

      const schedule = await prisma.$transaction(async (tx) => {
        const schedule = await tx.schedule.create({
          data: {
            name: body.name,
            days: JSON.stringify(body.days),
            slots: JSON.stringify(body.slots),
          },
        });

        for (const s of result.sessions) {
          const created = await tx.examSession.create({
            data: {
              scheduleId: schedule.id,
              courseId: s.courseId,
              teacherId: s.teacherId,
              dayOfWeek: s.dayOfWeek,
              slotIndex: s.slotIndex,
              startMinuteOfDay: s.startMinuteOfDay,
              endMinuteOfDay: s.endMinuteOfDay,
              durationMinutes: s.durationMinutes,
            },
          });

          await tx.examRoomAllocation.createMany({
            data: s.allocations.map((a) => ({
              examSessionId: created.id,
              roomId: a.roomId,
              assignedStudents: a.assignedStudents,
            })),
          });
        }

        return schedule;
      });

      const full = await prisma.schedule.findUnique({
        where: { id: schedule.id },
        include: {
          examSessions: {
            include: {
              course: { include: { department: true } },
              teacher: true,
              allocations: { include: { room: true } },
            },
          },
        },
      });

      return { ok: true, schedule: full };
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1 }),
        days: t.Array(t.Number()),
        slots: t.Array(t.String({ minLength: 1 })),
      }),
    }
  )
  // Schedule views - All authenticated users can view
  .get("/api/schedules/latest", async ({ set, user }) => {
    if (!user) {
      set.status = 401;
      return { ok: false, error: "Giriş gerekli" };
    }
    const s = await prisma.schedule.findFirst({
      orderBy: { createdAt: "desc" },
    });
    if (!s) {
      set.status = 404;
      return { ok: false, error: "Schedule yok." };
    }
    return { ok: true, schedule: s };
  })
  .get("/api/schedules/:id", async ({ params, set, user }) => {
    if (!user) {
      set.status = 401;
      return { ok: false, error: "Giriş gerekli" };
    }
    const s = await prisma.schedule.findUnique({
      where: { id: params.id },
      include: {
        examSessions: {
          include: {
            course: { include: { department: true } },
            teacher: true,
            allocations: { include: { room: true } },
          },
        },
      },
    });
    if (!s) {
      set.status = 404;
      return { ok: false, error: "Schedule bulunamadı." };
    }
    return { ok: true, schedule: s };
  })

  // PDF exports - All authenticated users can download
  .get(
    "/api/schedules/:id/pdf/department/:departmentId",
    async ({ params, set, user }) => {
      if (!user) {
        set.status = 401;
        return { ok: false, error: "Giriş gerekli" };
      }
      const schedule = await prisma.schedule.findUnique({
        where: { id: params.id },
      });
      if (!schedule) {
        set.status = 404;
        return { ok: false, error: "Schedule bulunamadı." };
      }

      const dept = await prisma.department.findUnique({
        where: { id: params.departmentId },
      });
      if (!dept) {
        set.status = 404;
        return { ok: false, error: "Bölüm bulunamadı." };
      }

      const slots: string[] = JSON.parse(schedule.slots);

      const sessions = await prisma.examSession.findMany({
        where: {
          scheduleId: schedule.id,
          course: { departmentId: dept.id },
        },
        include: {
          course: true,
          teacher: true,
          allocations: { include: { room: true } },
        },
      });

      const days = buildDays(schedule.days);
      const { startHour, endHour } = computeHourRange(sessions, slots);
      const events: TimetableEvent[] = sessions
        .map((s) => {
          const start = getStartMinute(s, slots);
          const end = getEndMinute(s, slots);
          if (start === null || end === null) return null;
          return {
            dayOfWeek: s.dayOfWeek,
            startMinuteOfDay: start,
            endMinuteOfDay: end,
            text: [
              s.course.name,
              s.teacher.name,
              s.allocations.map((a) => a.room.name).join(", "),
            ]
              .filter(Boolean)
              .join("\n"),
          } satisfies TimetableEvent;
        })
        .filter(Boolean) as TimetableEvent[];

      const pdf = await renderTimetablePdf({
        headerLines: [
          "SINAV PROGRAMI",
          `BÖLÜM: ${dept.name.toUpperCase()}`,
          `TAKVİM: ${schedule.name}`,
        ],
        days,
        startHour,
        endHour,
        events,
      });

      set.headers["content-type"] = "application/pdf";
      set.headers["content-disposition"] =
        contentDispositionAttachment(`department-${dept.name}-schedule.pdf`);
      return pdf;
    }
  )
  .get(
    "/api/schedules/:id/pdf/room/:roomId",
    async ({ params, set, user }) => {
      if (!user) {
        set.status = 401;
        return { ok: false, error: "Giriş gerekli" };
      }
      const schedule = await prisma.schedule.findUnique({
        where: { id: params.id },
      });
      if (!schedule) {
        set.status = 404;
        return { ok: false, error: "Schedule bulunamadı." };
      }

      const room = await prisma.room.findUnique({ where: { id: params.roomId } });
      if (!room) {
        set.status = 404;
        return { ok: false, error: "Sınıf bulunamadı." };
      }

      const slots: string[] = JSON.parse(schedule.slots);

      const allocations = await prisma.examRoomAllocation.findMany({
        where: { roomId: room.id, examSession: { scheduleId: schedule.id } },
        include: {
          examSession: { include: { course: true, teacher: true } },
        },
      });

      const days = buildDays(schedule.days);
      const sessions = allocations.map((a) => a.examSession);
      const { startHour, endHour } = computeHourRange(sessions, slots);
      const events: TimetableEvent[] = allocations
        .map((a) => {
          const start = getStartMinute(a.examSession, slots);
          const end = getEndMinute(a.examSession, slots);
          if (start === null || end === null) return null;
          return {
            dayOfWeek: a.examSession.dayOfWeek,
            startMinuteOfDay: start,
            endMinuteOfDay: end,
            text: [
              a.examSession.course.name,
              a.examSession.teacher.name,
              `${room.name} (${a.assignedStudents}/${room.capacity})`,
            ]
              .filter(Boolean)
              .join("\n"),
          } satisfies TimetableEvent;
        })
        .filter(Boolean) as TimetableEvent[];

      const pdf = await renderTimetablePdf({
        headerLines: [
          "SINAV PROGRAMI",
          `SINIF: ${room.name.toUpperCase()}`,
          `TAKVİM: ${schedule.name}`,
        ],
        days,
        startHour,
        endHour,
        events,
      });

      set.headers["content-type"] = "application/pdf";
      set.headers["content-disposition"] =
        contentDispositionAttachment(`room-${room.name}-schedule.pdf`);
      return pdf;
    }
  );

app.listen({ port: 3001, hostname: "0.0.0.0" });
console.log(`Backend running on http://0.0.0.0:3001`);

function formatMinutes(min: number) {
  const m = Math.max(0, Math.min(24 * 60, Math.floor(min)));
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function parseTimeToMinutes(label: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(label.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function buildDays(daysJson: string): TimetableDay[] {
  const dayNames = ["PAZARTESİ", "SALI", "ÇARŞAMBA", "PERŞEMBE", "CUMA", "CUMARTESİ", "PAZAR"];
  let arr: number[] = [];
  try {
    const p = JSON.parse(daysJson);
    if (Array.isArray(p)) arr = p as number[];
  } catch {
    arr = [0, 1, 2, 3, 4];
  }
  const uniq = [...new Set(arr)].filter((d) => Number.isFinite(d)).sort((a, b) => a - b);
  return uniq.map((d) => ({ dayOfWeek: d, label: dayNames[d] ?? `GÜN ${d}` }));
}

function getStartMinute(
  s: { startMinuteOfDay: number | null; slotIndex: number },
  slots: string[]
) {
  if (typeof s.startMinuteOfDay === "number") return s.startMinuteOfDay;
  const fromSlot = slots[s.slotIndex];
  if (!fromSlot) return null;
  return parseTimeToMinutes(fromSlot);
}

function getEndMinute(
  s: { endMinuteOfDay: number | null; startMinuteOfDay: number | null; slotIndex: number; durationMinutes: number | null },
  slots: string[]
) {
  if (typeof s.endMinuteOfDay === "number") return s.endMinuteOfDay;
  const start = getStartMinute(s, slots);
  const dur = typeof s.durationMinutes === "number" ? s.durationMinutes : 60;
  if (start === null) return null;
  return start + dur;
}

function computeHourRange(
  sessions: Array<{ startMinuteOfDay: number | null; endMinuteOfDay: number | null; slotIndex: number; durationMinutes: number | null }>,
  slots: string[]
) {
  const starts = sessions.map((s) => getStartMinute(s, slots)).filter((v): v is number => typeof v === "number");
  const ends = sessions.map((s) => getEndMinute(s, slots)).filter((v): v is number => typeof v === "number");
  // fallback to slot list
  for (const sl of slots) {
    const m = parseTimeToMinutes(sl);
    if (typeof m === "number") starts.push(m);
  }

  const minStart = starts.length ? Math.min(...starts) : 9 * 60;
  const maxEnd = ends.length ? Math.max(...ends) : minStart + 8 * 60;

  const startHour = Math.max(0, Math.min(23, Math.floor(minStart / 60)));
  const endHour = Math.max(startHour + 1, Math.min(24, Math.ceil(maxEnd / 60)));
  return { startHour, endHour };
}