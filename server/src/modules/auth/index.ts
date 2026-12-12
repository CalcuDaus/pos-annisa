import { Elysia, t } from "elysia";
import { getDb, toStr, toNullableStr, formatDbError } from "../../config/db";
import { hashPassword, verifyPassword } from "../../config/password";
import type { BranchRecord, SafeUser, UserRecord, UserRole } from "../../types/models";
import { getBranches } from "../branches";
import { createSession, getSession, destroySession, destroyUserSessions } from "./sessions";

function mapUserRow(row: Record<string, unknown>): UserRecord {
  const rawRole = toStr(row.role, "kasir");
  const role: UserRole = rawRole === "owner" || rawRole === "admin" || rawRole === "kasir" ? rawRole : "kasir";
  return {
    id: toStr(row.id),
    name: toStr(row.name),
    email: toStr(row.email),
    username: toStr(row.username),
    password_hash: toStr(row.password_hash),
    role,
    branch_id: toStr(row.branch_id, "cabang-1"),
    avatar_url: toNullableStr(row.avatar_url),
    created_at: toStr(row.created_at),
    updated_at: toStr(row.updated_at),
  };
}

function resolveBranchName(branchId: string, branches: BranchRecord[]): string {
  if (branchId === "all") return "Semua Cabang";
  const found = branches.find((b) => b.id === branchId);
  return found ? found.name : "Toko Annisa";
}

function toSafeUser(user: UserRecord, branches: BranchRecord[]): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    role: user.role,
    branch_id: user.branch_id,
    branch_name: resolveBranchName(user.branch_id, branches),
    avatar_url: user.avatar_url,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

export const authModule = new Elysia({ prefix: "/auth" })
  // 1. Login with email/username + password (verified against scrypt hash in Turso)
  .post(
    "/login",
    async ({ body, set }) => {
      try {
        const db = await getDb();
        const loginInput = (body.login || body.email || body.username || "").toLowerCase().trim();
        const password = body.password || "";
        const rememberMe = Boolean(body.rememberMe);

        const res = await db.execute({
          sql: "SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1",
          args: [loginInput, loginInput],
        });

        const row = res.rows[0];
        if (!row) {
          set.status = 401;
          return {
            success: false,
            error: { code: "INVALID_CREDENTIALS", message: "Email / Username atau password salah!" },
          };
        }

        const user = mapUserRow(row as Record<string, unknown>);
        const verification = verifyPassword(password, user.password_hash);
        if (!verification.valid) {
          set.status = 401;
          return {
            success: false,
            error: { code: "INVALID_CREDENTIALS", message: "Email / Username atau password salah!" },
          };
        }

        // Automatically upgrade legacy plaintext hash if ever encountered
        if (verification.needsRehash) {
          await db.execute({
            sql: "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            args: [hashPassword(password), new Date().toISOString(), user.id],
          });
        }

        const branches = await getBranches();
        const isOwner = user.role === "owner";
        const session = await createSession(user.id, rememberMe || isOwner);

        return {
          success: true,
          data: {
            user: toSafeUser(user, branches),
            token: session.token,
            session: {
              expiresAt: session.expiresAt,
              rememberMe: session.rememberMe,
            },
          },
          message: `Selamat datang, ${user.name} (${user.role.toUpperCase()})!`,
        };
      } catch (err) {
        set.status = 500;
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        login: t.Optional(t.String()),
        email: t.Optional(t.String()),
        username: t.Optional(t.String()),
        password: t.String(),
        rememberMe: t.Optional(t.Boolean()),
      }),
    }
  )

  // 2. Quick Login for role switching / testing
  .post(
    "/quick-login",
    async ({ body, set }) => {
      try {
        const db = await getDb();
        const { role, branchId } = body;

        let res = branchId
          ? await db.execute({
              sql: "SELECT * FROM users WHERE role = ? AND branch_id = ? LIMIT 1",
              args: [role, branchId],
            })
          : await db.execute({
              sql: "SELECT * FROM users WHERE role = ? LIMIT 1",
              args: [role],
            });

        if (!res.rows[0]) {
          res = await db.execute({
            sql: "SELECT * FROM users WHERE role = ? LIMIT 1",
            args: [role],
          });
        }
        if (!res.rows[0]) {
          res = await db.execute("SELECT * FROM users LIMIT 1");
        }
        if (!res.rows[0]) {
          set.status = 404;
          return {
            success: false,
            error: { code: "USER_NOT_FOUND", message: "Pengguna tidak ditemukan" },
          };
        }

        const targetUser = mapUserRow(res.rows[0] as Record<string, unknown>);
        const branches = await getBranches();
        const isOwner = targetUser.role === "owner";
        const session = await createSession(targetUser.id, isOwner);

        return {
          success: true,
          data: {
            user: toSafeUser(targetUser, branches),
            token: session.token,
            session: {
              expiresAt: session.expiresAt,
              rememberMe: false,
            },
          },
          message: `Login cepat sebagai ${targetUser.name} (${targetUser.role.toUpperCase()})`,
        };
      } catch (err) {
        set.status = 500;
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        role: t.String(),
        branchId: t.Optional(t.String()),
      }),
    }
  )

  // 3. Current User & Session verification
  .get("/me", async ({ headers, set }) => {
    try {
      const authHeader = headers.authorization || "";
      const session = await getSession(authHeader);

      if (!session) {
        set.status = 401;
        return {
          success: false,
          error: { code: "UNAUTHORIZED", message: "Sesi tidak ditemukan atau telah kedaluwarsa. Silakan login kembali." },
        };
      }

      const db = await getDb();
      const res = await db.execute({
        sql: "SELECT * FROM users WHERE id = ? LIMIT 1",
        args: [session.userId],
      });

      if (!res.rows[0]) {
        await destroySession(authHeader);
        set.status = 401;
        return {
          success: false,
          error: { code: "USER_NOT_FOUND", message: "Pengguna tidak ditemukan." },
        };
      }

      const found = mapUserRow(res.rows[0] as Record<string, unknown>);
      const branches = await getBranches();

      return {
        success: true,
        data: toSafeUser(found, branches),
        session: {
          expiresAt: session.expiresAt,
          rememberMe: session.rememberMe,
        },
      };
    } catch (err) {
      set.status = 500;
      return { success: false, error: formatDbError(err) };
    }
  })

  // 4. Logout endpoint
  .post("/logout", async ({ headers }) => {
    try {
      const authHeader = headers.authorization || "";
      await destroySession(authHeader);
      return { success: true, message: "Sesi berhasil diakhiri." };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })

  // 5. List all users (for Owner / Admin)
  .get("/users", async () => {
    try {
      const db = await getDb();
      const [usersRes, branches] = await Promise.all([
        db.execute("SELECT * FROM users ORDER BY created_at ASC"),
        getBranches(),
      ]);

      const enriched = usersRes.rows.map((r) => toSafeUser(mapUserRow(r as Record<string, unknown>), branches));
      return { success: true, data: enriched };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })

  // 6. Create new user
  .post(
    "/users",
    async ({ body }) => {
      try {
        const db = await getDb();
        const role: UserRole =
          body.role === "owner" || body.role === "admin" || body.role === "kasir" ? body.role : "kasir";
        const newId = `usr-${role}-${Date.now().toString(36)}`;
        const email = body.email.trim().toLowerCase();
        const username = (body.username || email.split("@")[0]).trim();
        const branchId = body.branch_id || (role === "owner" ? "all" : "cabang-1");
        const passwordHash = hashPassword(body.password || "password123");
        const now = new Date().toISOString();

        await db.execute({
          sql: `INSERT INTO users (id, name, email, username, password_hash, role, branch_id, avatar_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            newId,
            body.name.trim(),
            email,
            username,
            passwordHash,
            role,
            branchId,
            body.avatar_url || null,
            now,
            now,
          ],
        });

        const branches = await getBranches();
        const created: UserRecord = {
          id: newId,
          name: body.name.trim(),
          email,
          username,
          password_hash: passwordHash,
          role,
          branch_id: branchId,
          avatar_url: body.avatar_url || null,
          created_at: now,
          updated_at: now,
        };

        return { success: true, data: toSafeUser(created, branches), message: "Pengguna berhasil ditambahkan" };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.String(),
        email: t.String(),
        username: t.Optional(t.String()),
        password: t.String(),
        role: t.String(),
        branch_id: t.String(),
        avatar_url: t.Optional(t.String()),
      }),
    }
  )

  // 7. Update user
  .put(
    "/users/:id",
    async ({ params, body }) => {
      try {
        const db = await getDb();
        const existingRes = await db.execute({
          sql: "SELECT * FROM users WHERE id = ? LIMIT 1",
          args: [params.id],
        });
        if (!existingRes.rows[0]) {
          return { success: false, error: { code: "NOT_FOUND", message: "Pengguna tidak ditemukan" } };
        }

        const current = mapUserRow(existingRes.rows[0] as Record<string, unknown>);
        const now = new Date().toISOString();
        const nextName = body.name !== undefined ? body.name.trim() : current.name;
        const nextEmail = body.email !== undefined ? body.email.trim().toLowerCase() : current.email;
        const nextUsername = body.username !== undefined ? body.username.trim() : current.username;
        const nextRole: UserRole =
          body.role === "owner" || body.role === "admin" || body.role === "kasir" ? body.role : current.role;
        const nextBranchId = body.branch_id || current.branch_id;
        const nextAvatarUrl = body.avatar_url !== undefined ? body.avatar_url : current.avatar_url;
        const nextPasswordHash =
          body.password && body.password.trim().length > 0 ? hashPassword(body.password) : current.password_hash;

        await db.execute({
          sql: `UPDATE users
                SET name = ?, email = ?, username = ?, password_hash = ?, role = ?, branch_id = ?, avatar_url = ?, updated_at = ?
                WHERE id = ?`,
          args: [
            nextName,
            nextEmail,
            nextUsername,
            nextPasswordHash,
            nextRole,
            nextBranchId,
            nextAvatarUrl,
            now,
            params.id,
          ],
        });

        const branches = await getBranches();
        const updated: UserRecord = {
          ...current,
          name: nextName,
          email: nextEmail,
          username: nextUsername,
          password_hash: nextPasswordHash,
          role: nextRole,
          branch_id: nextBranchId,
          avatar_url: nextAvatarUrl,
          updated_at: now,
        };

        return { success: true, data: toSafeUser(updated, branches), message: "Data pengguna berhasil diubah" };
      } catch (err) {
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        email: t.Optional(t.String()),
        username: t.Optional(t.String()),
        password: t.Optional(t.String()),
        role: t.Optional(t.String()),
        branch_id: t.Optional(t.String()),
        avatar_url: t.Optional(t.String()),
      }),
    }
  )

  // 8. Delete user
  .delete("/users/:id", async ({ params }) => {
    try {
      const db = await getDb();
      const targetRes = await db.execute({
        sql: "SELECT * FROM users WHERE id = ? LIMIT 1",
        args: [params.id],
      });
      if (!targetRes.rows[0]) {
        return { success: false, error: { code: "NOT_FOUND", message: "Pengguna tidak ditemukan" } };
      }

      const target = mapUserRow(targetRes.rows[0] as Record<string, unknown>);
      if (target.role === "owner") {
        const ownerCountRes = await db.execute("SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner'");
        if (Number(ownerCountRes.rows[0]?.cnt ?? 0) <= 1) {
          return { success: false, error: { code: "FORBIDDEN", message: "Tidak dapat menghapus Owner utama!" } };
        }
      }

      await destroyUserSessions(params.id);
      await db.execute({
        sql: "DELETE FROM users WHERE id = ?",
        args: [params.id],
      });

      return { success: true, message: "Pengguna berhasil dihapus" };
    } catch (err) {
      return { success: false, error: formatDbError(err) };
    }
  })

  // 9. Change Password (persists securely as scrypt hash in Turso)
  .post(
    "/change-password",
    async ({ headers, body, set }) => {
      try {
        const authHeader = headers.authorization || "";
        const session = await getSession(authHeader);

        if (!session) {
          set.status = 401;
          return {
            success: false,
            error: { code: "UNAUTHORIZED", message: "Sesi tidak valid. Silakan login kembali." },
          };
        }

        const db = await getDb();
        const userRes = await db.execute({
          sql: "SELECT * FROM users WHERE id = ? LIMIT 1",
          args: [session.userId],
        });

        if (!userRes.rows[0]) {
          set.status = 404;
          return {
            success: false,
            error: { code: "USER_NOT_FOUND", message: "Pengguna tidak ditemukan." },
          };
        }

        const user = mapUserRow(userRes.rows[0] as Record<string, unknown>);
        const verification = verifyPassword(body.currentPassword, user.password_hash);
        if (!verification.valid) {
          set.status = 400;
          return {
            success: false,
            error: { code: "INVALID_PASSWORD", message: "Password saat ini tidak sesuai." },
          };
        }

        if (!body.newPassword || body.newPassword.length < 6) {
          set.status = 400;
          return {
            success: false,
            error: { code: "INVALID_INPUT", message: "Password baru minimal 6 karakter." },
          };
        }

        await db.execute({
          sql: "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
          args: [hashPassword(body.newPassword), new Date().toISOString(), user.id],
        });

        return {
          success: true,
          message: "Password berhasil diubah dan tersimpan aman di database.",
        };
      } catch (err) {
        set.status = 500;
        return { success: false, error: formatDbError(err) };
      }
    },
    {
      body: t.Object({
        currentPassword: t.String(),
        newPassword: t.String(),
      }),
    }
  );
