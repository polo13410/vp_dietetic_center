/**
 * What an HTTP log line keeps of a request and its response. Logs end up in Cloud Logging, where
 * anyone with log access can read them, so they never carry a header (cookies, session cookie
 * sent back in Set-Cookie, tokens), a query string (search terms are names) or a body.
 */
import type { IncomingMessage, ServerResponse } from 'http';

/** Pino's standard request shape, as handed to a custom serializer by pino-http. */
interface SerializedRequest {
  id?: unknown;
  method?: string;
}

/** Pino's standard response shape, as handed to a custom serializer by pino-http. */
interface SerializedResponse {
  statusCode?: number;
}

export function requestLog(req: SerializedRequest) {
  return { id: req.id, method: req.method };
}

export function responseLog(res: SerializedResponse) {
  return { statusCode: res.statusCode };
}

/**
 * Only the server's matched route template (`/api/v1/patients/:id`) may reach the logs, never the
 * URL. pino-http serializes `req` before Nest routes the request, so the route is added to the
 * completion line, once Express has set `req.route` to the matched handler.
 */
function withRoute(req: IncomingMessage, _res: ServerResponse, line: object) {
  const route = (req as { route?: { path?: unknown } }).route?.path;
  return { ...line, route: typeof route === 'string' ? route : undefined };
}

/** The pino-http options that shape every request log line. */
export const httpLogOptions = {
  serializers: { req: requestLog, res: responseLog },
  customSuccessObject: withRoute,
  customErrorObject: (req: IncomingMessage, res: ServerResponse, _err: Error, line: object) =>
    withRoute(req, res, line),
};
