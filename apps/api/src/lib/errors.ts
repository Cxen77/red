import type { ApiErrorBody } from "@hotfix/shared";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { logger } from "./logger";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * Marks an error that retrying can't fix (a project with no GitHub repo, say), so a background
 * job fails at once instead of retrying with backoff.
 */
export function permanent<T extends Error>(err: T): T {
  (err as T & { permanent?: boolean }).permanent = true;
  return err;
}

export const isPermanent = (err: unknown) =>
  !!err && typeof err === "object" && (err as { permanent?: unknown }).permanent === true;

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, "bad_request", message, details);
export const unauthorized = (message = "Sign in to continue") =>
  new HttpError(401, "unauthorized", message);
export const forbidden = (message = "You don't have access to this") =>
  new HttpError(403, "forbidden", message);
export const notFound = (what = "Resource") => new HttpError(404, "not_found", `${what} not found`);
export const conflict = (message: string) => new HttpError(409, "conflict", message);
export const tooManyRequests = (message = "Too many requests, slow down") =>
  new HttpError(429, "rate_limited", message);
export const unprocessable = (message: string, details?: unknown) =>
  new HttpError(422, "unprocessable", message, details);

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, "not_found", `No route for ${req.method} ${req.path}`));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let status = 500;
  let body: ApiErrorBody = { error: { code: "internal", message: "Something went wrong" } };

  if (err instanceof HttpError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err instanceof ZodError) {
    status = 400;
    body = {
      error: {
        code: "validation_failed",
        message: err.issues[0]?.message ?? "Invalid request",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
    };
  } else if (err?.type === "entity.too.large") {
    status = 413;
    body = { error: { code: "payload_too_large", message: "Request body is too large" } };
  } else if (err?.type === "entity.parse.failed") {
    status = 400;
    body = { error: { code: "invalid_json", message: "Request body is not valid JSON" } };
  }

  if (status >= 500) logger.error("request failed", { method: req.method, path: req.path, err });
  res.status(status).json(body);
};
