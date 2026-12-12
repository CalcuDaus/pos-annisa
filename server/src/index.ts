import { Elysia } from "elysia";
import { swagger } from "@elysiajs/swagger";
import { createApiApp } from "./app";

export type { App } from "./app";

const standaloneApp = new Elysia()
  .use(
    swagger({
      path: "/swagger",
      documentation: {
        info: {
          title: "POS-Annisa API Documentation",
          version: "2.0.0",
          description: "Modern POS & Financial Agent API powered by ElysiaJS & Turso (libSQL)",
        },
      },
    })
  )
  .get("/", () => ({
    status: "online",
    system: "POS-Annisa Standalone API Engine",
    database: "Turso (libSQL)",
    version: "2.0.0",
    docs: "/swagger",
    health: "/api/health",
  }))
  .use(createApiApp())
  .listen(Number(process.env.PORT) || 3001);

console.log(
  `POS-Annisa Standalone Elysia Server running on http://${standaloneApp.server?.hostname}:${standaloneApp.server?.port}`
);
console.log(
  `Swagger Documentation at http://${standaloneApp.server?.hostname}:${standaloneApp.server?.port}/swagger`
);

export { standaloneApp as app };
