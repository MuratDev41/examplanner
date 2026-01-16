import { prisma } from "./prisma";

export type UserRole = "ADMIN" | "DEPARTMENT_AUTHORITY" | "INSTRUCTOR" | "STUDENT";

export interface UserPayload {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  departmentId?: string | null;
}

// Simple password hashing (in production, use bcrypt or argon2)
export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  return hashHex;
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const hashed = await hashPassword(password);
  return hashed === hash;
}

// JWT implementation using HMAC-SHA256
const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key-change-in-production";

function base64UrlEncode(str: string): string {
  return Buffer.from(str)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function base64UrlDecode(str: string): string {
  const padded = str + "=".repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
}

async function hmacSha256(data: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(data);
  
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, messageData);
  return Buffer.from(signature).toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

export async function signJWT(payload: UserPayload): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const headerB64 = base64UrlEncode(JSON.stringify(header));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signature = await hmacSha256(`${headerB64}.${payloadB64}`, JWT_SECRET);
  return `${headerB64}.${payloadB64}.${signature}`;
}

export async function verifyJWT(token: string): Promise<UserPayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    
    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = await hmacSha256(`${headerB64}.${payloadB64}`, JWT_SECRET);
    
    if (sigB64 !== expectedSig) return null;
    
    const payload = JSON.parse(base64UrlDecode(payloadB64)) as UserPayload;
    return payload;
  } catch {
    return null;
  }
}

export async function authenticateUser(email: string, password: string): Promise<UserPayload | null> {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { department: true },
  });
  
  if (!user) return null;
  
  const isValid = await verifyPassword(password, user.password);
  if (!isValid) return null;
  
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
    departmentId: user.departmentId,
  };
}
