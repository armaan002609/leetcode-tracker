import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

function extractHeaderValue(headers: unknown, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as any).get === 'function') {
    const val = (headers as any).get(name);
    return typeof val === 'string' ? val : null;
  }
  if (typeof headers === 'object') {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (k.toLowerCase() === lower) {
        if (typeof v === 'string') return v;
        if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
      }
    }
  }
  return null;
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    CredentialsProvider({
      name: "Admin Login",
      credentials: {
        username: { label: "Username", type: "text", placeholder: "admin" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials, req) {
        if (!credentials?.username || !credentials?.password) {
          return null;
        }

        const username = credentials.username.trim();
        const password = credentials.password.trim();

        // 1. Check against environment variables (Master Admin)
        const adminUsername = process.env.ADMIN_USERNAME || 'admin';
        const adminPassword = process.env.ADMIN_PASSWORD || 'password123';

        if (username === adminUsername && password === adminPassword) {
          return {
            id: "master-admin",
            name: "Admin",
            role: "admin"
          };
        }

        // 2. Check against Database (Regular Staff/Mentor Users)
        try {
          // Dynamic import to avoid Prisma/Bcrypt issues on edge
          const { prisma } = await import("@/lib/prisma");
          const bcrypt = await import("bcryptjs");

          const user = await prisma.user.findUnique({
            where: { username }
          });

          if (user && await bcrypt.compare(password, user.passwordHash)) {
            return {
              id: user.id,
              name: user.username,
              role: user.role
            };
          }

          // 3. Check against Student Portal Credentials (Roll No + Enrollment No)
          const {
            ensureStudentCredentialTable,
            verifyPortalPassword,
            findMatchingStudentId,
          } = await import("@/lib/studentCredentials");

          await ensureStudentCredentialTable();

          const studentCred = await prisma.studentCredential.findFirst({
            where: {
              portalUsername: {
                equals: username,
                mode: "insensitive",
              },
            },
            include: {
              student: {
                select: {
                  id: true,
                  name: true,
                  branch: true,
                  semester: true,
                  section: true,
                },
              },
            },
          });

          if (studentCred && await verifyPortalPassword(password, studentCred.passwordHash)) {
            if (studentCred.isLocked) {
              throw new Error("Your student ID is currently locked. Please contact your admin or mentor.");
            }

            let resolvedStudentId = studentCred.studentId;
            if (!resolvedStudentId) {
              const matchedId = await findMatchingStudentId(
                studentCred.portalUsername,
                studentCred.enrollmentNo
              );
              if (matchedId) {
                resolvedStudentId = matchedId;
              }
            }

            const forwardedFor = extractHeaderValue(req?.headers, "x-forwarded-for");
            const realIp = extractHeaderValue(req?.headers, "x-real-ip");
            const rawIp = (forwardedFor ? forwardedFor.split(",")[0] : realIp)?.trim() || null;
            const ipAddress = rawIp ? rawIp.slice(0, 64) : null;
            const rawUa = extractHeaderValue(req?.headers, "user-agent")?.trim() || null;
            const userAgent = rawUa ? rawUa.slice(0, 256) : null;
            const now = new Date();

            // Persist student login counter, timestamp, and historical audit log reliably
            try {
              await Promise.all([
                prisma.studentCredential.update({
                  where: { id: studentCred.id },
                  data: {
                    lastLoginAt: now,
                    loginCount: { increment: 1 },
                    ...(resolvedStudentId && !studentCred.studentId ? { studentId: resolvedStudentId } : {})
                  },
                }),
                prisma.studentLoginLog.create({
                  data: {
                    credentialId: studentCred.id,
                    portalUsername: studentCred.portalUsername,
                    enrollmentNo: studentCred.enrollmentNo,
                    studentName: studentCred.student?.name || studentCred.studentName || null,
                    stream: studentCred.student?.branch || studentCred.stream || null,
                    semester: studentCred.student?.semester || studentCred.semester || null,
                    section: studentCred.student?.section || studentCred.section || null,
                    labBatch: studentCred.labBatch || null,
                    studentId: resolvedStudentId || null,
                    ipAddress,
                    userAgent,
                    loggedInAt: now,
                  },
                }),
              ]);
            } catch (logErr) {
              console.error("Non-fatal error recording student login log:", logErr);
            }

            return {
              id: studentCred.id,
              name: studentCred.student?.name || studentCred.studentName || studentCred.portalUsername,
              role: "student",
              studentId: resolvedStudentId,
              portalUsername: studentCred.portalUsername,
              enrollmentNo: studentCred.enrollmentNo,
            } as any;
          }
        } catch (e: any) {
          if (e?.message?.includes("currently locked")) {
            throw e;
          }
          console.error("Auth error:", e);
        }

        return null;
      }
    })
  ],
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 Days (JWT token internal expiration)
  },
  useSecureCookies: process.env.NODE_ENV === "production" || process.env.NEXTAUTH_URL?.startsWith("https://"),
  cookies: {
    sessionToken: {
      name: (process.env.NODE_ENV === "production" || process.env.NEXTAUTH_URL?.startsWith("https://")) 
        ? "__Secure-next-auth.session-token" 
        : "next-auth.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production" || process.env.NEXTAUTH_URL?.startsWith("https://"),
        // OMITTING maxAge and expires makes it a session cookie (cleared when browser closes)
      },
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as any).role;
        token.id = user.id;
        token.studentId = (user as any).studentId ?? null;
        token.portalUsername = (user as any).portalUsername ?? null;
        token.enrollmentNo = (user as any).enrollmentNo ?? null;
      }
      return token;
    },
    async session({ session, token }) {
      if (session?.user) {
        (session.user as any).role = token.role;
        (session.user as any).id = token.id;
        (session.user as any).studentId = token.studentId ?? null;
        (session.user as any).portalUsername = token.portalUsername ?? null;
        (session.user as any).enrollmentNo = token.enrollmentNo ?? null;
      }
      return session;
    }
  },
  pages: {
    signIn: '/login', // We'll create a custom login page, or just let NextAuth handle it for now
  }
};
