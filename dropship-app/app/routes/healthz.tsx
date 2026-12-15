// GET /healthz: liveness check for the hosting platform (Render healthCheckPath).
// No auth and no database query, so it stays cheap and never touches merchant data.

export const loader = () =>
  new Response("ok", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
