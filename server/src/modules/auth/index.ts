import { Elysia, t } from "elysia";
import fs from "node:fs";
import path from "node:path";
import { getBranches } from "../branches";
import { createSession, getSession, destroySession, destroyUserSessions } from "./sessions";

const USERS_FILE = path.resolve(process.cwd(), "server/src/data/users.json");

export function getUsers() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      return JSON.parse(fs.readFileSync(USERS_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("Gagal baca users.json:", e);
  }
  return [
    {
      id: "usr-owner-1",
      name: "Ibu Annisa",
      email: "owner@annisa.com",
      username: "owner",
      password: "password123",
      role: "owner",
      branch_id: "all",
      branch_name: "Semua Cabang",
      avatar_url: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=150",
      created_at: new Date().toISOString()
    },
    {
      id: "usr-admin-1",
      name: "Rian Pratama",
      email: "admin@annisa.com",
      username: "admin",
      password: "password123",
      role: "admin",
      branch_id: "cabang-1",
      branch_name: "Toko 1 (Pusat)",
      avatar_url: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=150",
      created_at: new Date().toISOString()
    },
    {
      id: "usr-kasir-1",
      name: "Siti Rahma",
      email: "kasir@annisa.com",
      username: "kasir",
      password: "password123",
      role: "kasir",
      branch_id: "cabang-1",
      branch_name: "Toko 1 (Pusat)",
      avatar_url: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=150",
      created_at: new Date().toISOString()
    },
    {
      id: "usr-kasir-2",
      name: "Dewi Lestari",
      email: "kasir2@annisa.com",
      username: "kasir2",
      password: "password123",
      role: "kasir",
      branch_id: "cabang-2",
      branch_name: "Toko 2 (Cabang)",
      avatar_url: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&q=80&w=150",
      created_at: new Date().toISOString()
    }
  ];
}

export function saveUsers(users: any[]) {
  try {
    fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), "utf-8");
  } catch (e) {
    console.error("Gagal simpan users.json:", e);
  }
}

function sanitizeUser(u: any) {
  const { password, ...safeUser } = u;
  return safeUser;
}

export const authModule = new Elysia({ prefix: "/auth" })
  // 1. Login with email/username + password
  .post("/login", ({ body, set }: any) => {
    const users = getUsers();
    const loginInput = (body.login || body.email || body.username || "").toLowerCase().trim();
    const password = body.password || "";
    const rememberMe = Boolean(body.rememberMe);

    const user = users.find((u: any) => 
      (u.email.toLowerCase() === loginInput || u.username.toLowerCase() === loginInput) &&
      u.password === password
    );

    if (!user) {
      set.status = 401;
      return { 
        success: false, 
        error: { code: "INVALID_CREDENTIALS", message: "Email / Username atau password salah!" } 
      };
    }

    // Attach latest branch name
    const branches = getBranches();
    if (user.branch_id === "all") {
      user.branch_name = "Semua Cabang";
    } else {
      const br = branches.find((b: any) => b.id === user.branch_id);
      user.branch_name = br ? br.name : "Toko Annisa";
    }

    const isOwner = user.role === "owner";
    const session = createSession(user.id, rememberMe || isOwner);
    return {
      success: true,
      data: {
        user: sanitizeUser(user),
        token: session.token,
        session: {
          expiresAt: session.expiresAt,
          rememberMe: session.rememberMe,
        }
      },
      message: `Selamat datang, ${user.name} (${user.role.toUpperCase()})!`
    };
  }, {
    body: t.Object({
      login: t.Optional(t.String()),
      email: t.Optional(t.String()),
      username: t.Optional(t.String()),
      password: t.String(),
      rememberMe: t.Optional(t.Boolean())
    })
  })

  // 2. Quick Login for 1-click tablet/PC testing
  .post("/quick-login", ({ body }: any) => {
    const users = getUsers();
    const { role, branchId } = body;

    let targetUser: any = null;
    if (branchId) {
      targetUser = users.find((u: any) => u.role === role && u.branch_id === branchId);
    }
    if (!targetUser) {
      targetUser = users.find((u: any) => u.role === role);
    }
    if (!targetUser) {
      targetUser = users[0];
    }

    const branches = getBranches();
    if (targetUser.branch_id === "all") {
      targetUser.branch_name = "Semua Cabang";
    } else {
      const br = branches.find((b: any) => b.id === targetUser.branch_id);
      targetUser.branch_name = br ? br.name : "Toko Annisa";
    }

    const isOwner = targetUser.role === "owner";
    const session = createSession(targetUser.id, isOwner);
    return {
      success: true,
      data: {
        user: sanitizeUser(targetUser),
        token: session.token,
        session: {
          expiresAt: session.expiresAt,
          rememberMe: false,
        }
      },
      message: `Login cepat sebagai ${targetUser.name} (${targetUser.role.toUpperCase()})`
    };
  }, {
    body: t.Object({
      role: t.String(),
      branchId: t.Optional(t.String())
    })
  })

  // 3. Current User & Session verification
  .get("/me", ({ headers, set }: any) => {
    const authHeader = headers.authorization || "";
    const session = getSession(authHeader);

    if (!session) {
      set.status = 401;
      return { 
        success: false, 
        error: { code: "UNAUTHORIZED", message: "Sesi tidak ditemukan atau telah kedaluwarsa. Silakan login kembali." } 
      };
    }

    const users = getUsers();
    const found = users.find((u: any) => u.id === session.userId);
    if (!found) {
      destroySession(authHeader);
      set.status = 401;
      return { 
        success: false, 
        error: { code: "USER_NOT_FOUND", message: "Pengguna tidak ditemukan." } 
      };
    }

    const branches = getBranches();
    if (found.branch_id === "all") {
      found.branch_name = "Semua Cabang";
    } else {
      const br = branches.find((b: any) => b.id === found.branch_id);
      found.branch_name = br ? br.name : "Toko Annisa";
    }

    return { 
      success: true, 
      data: sanitizeUser(found),
      session: {
        expiresAt: session.expiresAt,
        rememberMe: session.rememberMe,
      }
    };
  })

  // 4. Logout endpoint to destroy session on server
  .post("/logout", ({ headers }: any) => {
    const authHeader = headers.authorization || "";
    destroySession(authHeader);
    return { success: true, message: "Sesi berhasil diakhiri." };
  })

  // 4. List all users (for Owner / Admin)
  .get("/users", () => {
    const users = getUsers();
    const branches = getBranches();
    const enriched = users.map((u: any) => {
      const safe = sanitizeUser(u);
      if (u.branch_id === "all") {
        safe.branch_name = "Semua Cabang";
      } else {
        const br = branches.find((b: any) => b.id === u.branch_id);
        safe.branch_name = br ? br.name : "Toko Annisa";
      }
      return safe;
    });
    return { success: true, data: enriched };
  })

  // 5. Create new user
  .post("/users", ({ body }: any) => {
    const users = getUsers();
    const newId = `usr-${body.role}-${Date.now().toString(36)}`;
    const branches = getBranches();
    const br = branches.find((b: any) => b.id === body.branch_id);

    const newUser = {
      id: newId,
      name: body.name,
      email: body.email,
      username: body.username || body.email.split("@")[0],
      password: body.password || "password123",
      role: body.role, // 'owner', 'admin', 'kasir'
      branch_id: body.branch_id || (body.role === "owner" ? "all" : "cabang-1"),
      branch_name: body.role === "owner" ? "Semua Cabang" : (br ? br.name : "Toko 1 (Pusat)"),
      avatar_url: body.avatar_url || null,
      created_at: new Date().toISOString()
    };

    users.push(newUser);
    saveUsers(users);
    return { success: true, data: sanitizeUser(newUser), message: "Pengguna berhasil ditambahkan" };
  }, {
    body: t.Object({
      name: t.String(),
      email: t.String(),
      username: t.Optional(t.String()),
      password: t.String(),
      role: t.String(),
      branch_id: t.String(),
      avatar_url: t.Optional(t.String())
    })
  })

  // 6. Update user
  .put("/users/:id", ({ params, body }: any) => {
    const users = getUsers();
    const idx = users.findIndex((u: any) => u.id === params.id);
    if (idx === -1) {
      return { success: false, error: { code: "NOT_FOUND", message: "Pengguna tidak ditemukan" } };
    }

    const branches = getBranches();
    const branchId = body.branch_id || users[idx].branch_id;
    const br = branches.find((b: any) => b.id === branchId);

    users[idx] = {
      ...users[idx],
      ...body,
      branch_id: branchId,
      branch_name: branchId === "all" ? "Semua Cabang" : (br ? br.name : users[idx].branch_name),
      updated_at: new Date().toISOString()
    };

    saveUsers(users);
    return { success: true, data: sanitizeUser(users[idx]), message: "Data pengguna berhasil diubah" };
  }, {
    body: t.Object({
      name: t.Optional(t.String()),
      email: t.Optional(t.String()),
      username: t.Optional(t.String()),
      password: t.Optional(t.String()),
      role: t.Optional(t.String()),
      branch_id: t.Optional(t.String()),
      avatar_url: t.Optional(t.String())
    })
  })

  // 7. Delete user
  .delete("/users/:id", ({ params }: any) => {
    let users = getUsers();
    const target = users.find((u: any) => u.id === params.id);
    if (!target) {
      return { success: false, error: { code: "NOT_FOUND", message: "Pengguna tidak ditemukan" } };
    }
    if (target.role === "owner" && users.filter((u: any) => u.role === "owner").length <= 1) {
      return { success: false, error: { code: "FORBIDDEN", message: "Tidak dapat menghapus Owner utama!" } };
    }

    users = users.filter((u: any) => u.id !== params.id);
    destroyUserSessions(params.id);
    saveUsers(users);
    return { success: true, message: "Pengguna berhasil dihapus" };
  })

  // 8. Change Password
  .post("/change-password", ({ headers, body, set }: any) => {
    const authHeader = headers.authorization || "";
    const session = getSession(authHeader);

    if (!session) {
      set.status = 401;
      return { 
        success: false, 
        error: { code: "UNAUTHORIZED", message: "Sesi tidak valid. Silakan login kembali." } 
      };
    }

    const users = getUsers();
    const userIdx = users.findIndex((u: any) => u.id === session.userId);
    
    if (userIdx === -1) {
      set.status = 404;
      return { 
        success: false, 
        error: { code: "USER_NOT_FOUND", message: "Pengguna tidak ditemukan." } 
      };
    }

    const user = users[userIdx];
    
    // Verify current password
    if (user.password !== body.currentPassword) {
      set.status = 400;
      return { 
        success: false, 
        error: { code: "INVALID_PASSWORD", message: "Password saat ini tidak sesuai." } 
      };
    }

    // Validate new password
    if (!body.newPassword || body.newPassword.length < 6) {
      set.status = 400;
      return { 
        success: false, 
        error: { code: "INVALID_INPUT", message: "Password baru minimal 6 karakter." } 
      };
    }

    // Update password
    users[userIdx].password = body.newPassword;
    users[userIdx].updated_at = new Date().toISOString();
    
    saveUsers(users);
    
    return { 
      success: true, 
      message: "Password berhasil diubah. Silakan login kembali dengan password baru." 
    };
  }, {
    body: t.Object({
      currentPassword: t.String(),
      newPassword: t.String()
    })
  });
