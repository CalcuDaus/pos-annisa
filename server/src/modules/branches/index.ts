import { Elysia, t } from "elysia";
import fs from "node:fs";
import path from "node:path";
import { supabase, isSupabaseConfigured } from "../../config/supabase";

const BRANCHES_FILE = path.resolve(process.cwd(), "server/src/data/branches.json");
const ACCOUNT_BRANCHES_FILE = path.resolve(process.cwd(), "server/src/data/account-branches.json");
const BRANCH_STOCKS_FILE = path.resolve(process.cwd(), "server/src/data/branch-stocks.json");

export function getBranches() {
  try {
    if (fs.existsSync(BRANCHES_FILE)) {
      return JSON.parse(fs.readFileSync(BRANCHES_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("Gagal baca branches.json:", e);
  }
  return [
    { id: "cabang-1", name: "Toko 1 (Pusat)", code: "TKO-01", address: "Jl. Ahmad Yani No. 12, Pusat", phone: "0812-3456-7890", is_active: true, created_at: new Date().toISOString() },
    { id: "cabang-2", name: "Toko 2 (Cabang)", code: "TKO-02", address: "Jl. Sudirman No. 45, Cabang Timur", phone: "0812-9876-5432", is_active: true, created_at: new Date().toISOString() }
  ];
}

export function saveBranches(branches: any[]) {
  try {
    fs.mkdirSync(path.dirname(BRANCHES_FILE), { recursive: true });
    fs.writeFileSync(BRANCHES_FILE, JSON.stringify(branches, null, 2), "utf-8");
  } catch (e) {
    console.error("Gagal simpan branches.json:", e);
  }
}

export function getAccountBranches() {
  try {
    if (fs.existsSync(ACCOUNT_BRANCHES_FILE)) {
      return JSON.parse(fs.readFileSync(ACCOUNT_BRANCHES_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("Gagal baca account-branches.json:", e);
  }
  return { "1": "cabang-1", "2": "all", "3": "all", "4": "cabang-1", "5": "cabang-2" };
}

export function saveAccountBranches(map: Record<string, string>) {
  try {
    fs.mkdirSync(path.dirname(ACCOUNT_BRANCHES_FILE), { recursive: true });
    fs.writeFileSync(ACCOUNT_BRANCHES_FILE, JSON.stringify(map, null, 2), "utf-8");
  } catch (e) {
    console.error("Gagal simpan account-branches.json:", e);
  }
}

export function getBranchStocks() {
  try {
    if (fs.existsSync(BRANCH_STOCKS_FILE)) {
      return JSON.parse(fs.readFileSync(BRANCH_STOCKS_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("Gagal baca branch-stocks.json:", e);
  }
  return {};
}

export function saveBranchStocks(map: Record<string, Record<string, number>>) {
  try {
    fs.mkdirSync(path.dirname(BRANCH_STOCKS_FILE), { recursive: true });
    fs.writeFileSync(BRANCH_STOCKS_FILE, JSON.stringify(map, null, 2), "utf-8");
  } catch (e) {
    console.error("Gagal simpan branch-stocks.json:", e);
  }
}

export const branchesModule = new Elysia({ prefix: "/branches" })
  .get("/", () => {
    const branches = getBranches();
    return { success: true, data: branches };
  })
  .post("/", ({ body }: any) => {
    const branches = getBranches();
    const newId = `cabang-${branches.length + 1}`;
    const newBranch = {
      id: newId,
      name: body.name,
      code: body.code || `TKO-0${branches.length + 1}`,
      address: body.address || "",
      phone: body.phone || "",
      is_active: true,
      created_at: new Date().toISOString()
    };
    branches.push(newBranch);
    saveBranches(branches);
    return { success: true, data: newBranch, message: "Cabang baru berhasil ditambahkan" };
  }, {
    body: t.Object({
      name: t.String(),
      code: t.Optional(t.String()),
      address: t.Optional(t.String()),
      phone: t.Optional(t.String())
    })
  })
  .get("/account-mappings", async () => {
    const map = getAccountBranches();
    const branches = getBranches();
    let accounts: any[] = [];
    if (isSupabaseConfigured()) {
      const { data } = await supabase.from("accounts").select("*").order("id", { ascending: true });
      accounts = (data || []).map((acc: any) => {
        const bId = map[String(acc.id)] || "all";
        let bName = "Tergabung (Semua Cabang)";
        if (bId !== "all") {
          const bObj = branches.find((b: any) => b.id === bId);
          if (bObj) bName = bObj.name;
        }
        return {
          ...acc,
          name: acc.account_name,
          type: (acc.account_name || "").toLowerCase().includes("kas") ? "cash" : "bank",
          branch_id: bId,
          branch_name: bName
        };
      });
    }
    return { success: true, data: accounts, meta: { mappings: map, branches } };
  })
  .put("/account-mappings/:id", ({ params, body }: any) => {
    const map = getAccountBranches();
    map[params.id] = body.branch_id; // 'cabang-1', 'cabang-2', or 'all'
    saveAccountBranches(map);
    return { success: true, data: map, message: "Pengaturan cabang rekening diperbarui" };
  }, {
    body: t.Object({
      branch_id: t.String()
    })
  })
  .get("/stocks", () => {
    const stocks = getBranchStocks();
    return { success: true, data: stocks };
  })
  .put("/stocks/:productId", ({ params, body }: any) => {
    const stocks = getBranchStocks();
    stocks[params.productId] = {
      ...(stocks[params.productId] || {}),
      [body.branch_id]: Number(body.stock)
    };
    saveBranchStocks(stocks);
    return { success: true, data: stocks[params.productId], message: "Stok cabang diperbarui" };
  }, {
    body: t.Object({
      branch_id: t.String(),
      stock: t.Numeric()
    })
  })
  .get("/:id", ({ params }) => {
    const branches = getBranches();
    const branch = branches.find((b: any) => b.id === params.id);
    if (!branch) {
      return { success: false, error: { code: "NOT_FOUND", message: "Cabang tidak ditemukan" } };
    }
    return { success: true, data: branch };
  })
  .put("/:id", ({ params, body }: any) => {
    const branches = getBranches();
    const idx = branches.findIndex((b: any) => b.id === params.id);
    if (idx === -1) {
      return { success: false, error: { code: "NOT_FOUND", message: "Cabang tidak ditemukan" } };
    }
    branches[idx] = {
      ...branches[idx],
      ...body,
      updated_at: new Date().toISOString()
    };
    saveBranches(branches);
    return { success: true, data: branches[idx], message: "Data cabang berhasil diperbarui" };
  }, {
    body: t.Object({
      name: t.Optional(t.String()),
      code: t.Optional(t.String()),
      address: t.Optional(t.String()),
      phone: t.Optional(t.String()),
      is_active: t.Optional(t.Boolean())
    })
  });
