import type { RequestHandler } from "@sveltejs/kit";
import { apiApp } from "../../../../server/src/app";

const handle: RequestHandler = async ({ request }) => {
  const res = await apiApp.handle(request);
  const headers = new Headers(res.headers);
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "no-store");
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
};

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
export const PATCH = handle;
export const OPTIONS = handle;
