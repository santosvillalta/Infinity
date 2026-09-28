import { db } from "@/lib/db";

export async function findUserWithPermissionsByEmail(email: string) {
  return db.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
  });
}

export async function touchLastLogin(userId: string) {
  await db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
}
