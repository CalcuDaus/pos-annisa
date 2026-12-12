import { Elysia } from "elysia";
import { WebStandardAdapter } from "elysia/adapter/web-standard";
import { cors } from "@elysiajs/cors";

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
import { aiModule } from "./modules/ai";
import { checkDbHealth } from "./config/db";

export function createApiApp() {
  return new Elysia({ adapter: WebStandardAdapter })
    .use(
      cors({
        origin: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      })
    )
    .get("/api", () => ({
      status: "online",
      system: "POS-Annisa API Engine",
      database: "Turso (libSQL)",
      version: "2.0.0",
      health: "/api/health",
    }))
    .get("/api/health", async () => checkDbHealth())
    .get("/health/db", async () => checkDbHealth())
    // Legacy health alias kept for compatibility
    .get("/health/supabase", async () => checkDbHealth())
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
        .use(aiModule)
    );
}

export const apiApp = createApiApp();

export type App = typeof apiApp;
