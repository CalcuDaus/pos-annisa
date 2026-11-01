import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { swagger } from "@elysiajs/swagger";

import { productsModule } from "./modules/products";
import { categoriesModule } from "./modules/categories";
import { accountsModule } from "./modules/accounts";
import { posModule } from "./modules/pos";
import { exchangesModule } from "./modules/exchanges";
import { salesMoneyModule } from "./modules/sales-money";
import { customersModule } from "./modules/customers";
import { debtsModule } from "./modules/debts";
import { depositsModule } from "./modules/deposits";
import { expensesModule } from "./modules/expenses";
import { dashboardModule } from "./modules/dashboard";
import { authModule } from "./modules/auth";
import { branchesModule } from "./modules/branches";
import { supabase, isSupabaseConfigured } from "./config/supabase";

export const app = new Elysia()
  .use(cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  }))
  .use(swagger({
    path: "/swagger",
    documentation: {
      info: {
        title: "POS-Annisa API Documentation",
        version: "1.0.0",
        description: "Modern POS & Financial Agent API powered by Bun, ElysiaJS, and Supabase",
      },
    },
  }))
  .get("/", () => ({
    status: "online",
    system: "POS-Annisa API Engine",
    version: "1.0.0",
    docs: "/swagger",
  }))
  .get("/health/supabase", async () => {
    const start = Date.now();
    if (!isSupabaseConfigured()) {
      return { 
        status: "unconfigured", 
        connected: false, 
        message: "Supabase belum dikonfigurasi di file .env" 
      };
    }
    try {
      const { error } = await supabase.from("accounts").select("id").limit(1);
      const latencyMs = Date.now() - start;
      if (error) {
        return {
          status: "error",
          connected: false,
          latencyMs,
          message: error.message,
          code: error.code
        };
      }
      return {
        status: "connected",
        connected: true,
        latencyMs,
        message: "Koneksi Supabase aktif & responsif",
        serverTime: new Date().toISOString()
      };
    } catch (e: any) {
      return {
        status: "disconnected",
        connected: false,
        latencyMs: Date.now() - start,
        message: e.message || "Gagal menghubungi Supabase"
      };
    }
  })
  .group("/api/v1", (api) =>
    api
      .use(authModule)
      .use(branchesModule)
      .use(productsModule)
      .use(categoriesModule)
      .use(accountsModule)
      .use(posModule)
      .use(exchangesModule)
      .use(salesMoneyModule)
      .use(customersModule)
      .use(debtsModule)
      .use(depositsModule)
      .use(expensesModule)
      .use(dashboardModule)
  )
  .listen(Number(process.env.PORT) || 3001);

console.log(`🚀 POS-Annisa Elysia Server running on http://${app.server?.hostname}:${app.server?.port}`);
console.log(`📖 Swagger Documentation at http://${app.server?.hostname}:${app.server?.port}/swagger`);

export type App = typeof app;
