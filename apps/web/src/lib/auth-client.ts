"use client";

import { createAuthClient } from "better-auth/react";

/** Better Auth client. Same origin: Next rewrites /api/auth/* to the API. */
export const authClient = createAuthClient({ basePath: "/api/auth" });
