type RouteHandler<A extends unknown[]> = (
  request: Request,
  ...context: A
) => Promise<Response>;

// Query strings, headers and bodies are left out on purpose: they can carry secrets or customer data.
export function withLogging<A extends unknown[]>(
  handler: RouteHandler<A>,
): RouteHandler<A> {
  return async (request, ...context) => {
    const start = Date.now();
    const requestId = crypto.randomUUID();
    // stdout, because the lint rules keep console.warn and console.error for problems.
    const log = (status: number) =>
      process.stdout.write(
        `${JSON.stringify({
          requestId,
          method: request.method,
          path: new URL(request.url).pathname,
          status,
          durationMs: Date.now() - start,
        })}\n`,
      );
    try {
      const response = await handler(request, ...context);
      log(response.status);
      return response;
    } catch (error) {
      log(500);
      throw error;
    }
  };
}
