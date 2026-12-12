import type { RequestHandler } from "@sveltejs/kit";
import { apiApp } from "../../../server/src/app";

const handle: RequestHandler = ({ request }) => apiApp.handle(request);

export const GET = handle;
export const OPTIONS = handle;
