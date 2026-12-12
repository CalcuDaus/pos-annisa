import adapter from "@sveltejs/adapter-auto";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    sveltekit({
      alias: {
        $lib: "src/lib",
        "$lib/*": "src/lib/*",
      },
      compilerOptions: {
        runes: ({ filename }) =>
          filename.includes("node_modules") ? undefined : true,
      },
      adapter: adapter(),
    }),
  ],
  ssr: {
    // Keep native local SQLite driver external so Vercel serverless uses pure HTTP @libsql/client/http
    external: ["@libsql/client", "libsql"],
  },
});
