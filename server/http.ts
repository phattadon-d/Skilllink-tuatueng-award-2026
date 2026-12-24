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
  res.status(500).json({ code: "REQUEST_FAILED" });
};
