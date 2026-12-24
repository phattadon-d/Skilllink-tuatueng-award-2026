import type { ErrorRequestHandler, Request, RequestHandler, Response } from "express";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function json(handler: (req: Request, res: Response) => unknown, status = 200): RequestHandler {
  return async (req, res) => {
    const result = await handler(req, res);
    res.status(status).json(result);
  };
}

function diagnosticCode(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9_]{4,40}$/.test(value) ? value : undefined;
}

export const safeErrors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ code: error.code });
    return;
  }
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 413) {
    res.status(413).json({ code: "IMAGE_TOO_LARGE" });
    return;
  }
  if (status === 400 || status === 415) {
    res.status(status).json({ code: "INVALID_INPUT" });
    return;
  }
  const failure = error as {
    code?: unknown;
    errorCode?: unknown;
    meta?: { code?: unknown; driverAdapterError?: { cause?: { kind?: unknown; originalCode?: unknown } } };
  } | null;
  const databaseCause = failure?.meta?.driverAdapterError?.cause;
  // Error messages may include connection details or query inputs.
  console.error("Awards API request failed", {
    databaseConfigured: Boolean(process.env.DATABASE_URL?.trim() ||
      (process.env.VERCEL === "1" && process.env.PG_CON_DATABASE_URL_POOLED?.trim())),
    code: diagnosticCode(failure?.code) ?? diagnosticCode(failure?.errorCode),
    databaseKind: diagnosticCode(databaseCause?.kind),
    databaseCode: diagnosticCode(databaseCause?.originalCode) ?? diagnosticCode(failure?.meta?.code),
  });
  res.status(500).json({ code: "REQUEST_FAILED" });
};
