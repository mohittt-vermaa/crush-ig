import { createAuth } from "../../../lib/auth";

/** Better Auth handler — mounted at /api/auth/* (email/password only). */
async function handler(request: Request): Promise<Response> {
  const auth = createAuth(request);
  return auth.handler(request);
}

export const GET = handler;
export const POST = handler;
