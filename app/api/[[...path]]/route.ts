import { NextRequest, NextResponse } from "next/server";
import { backendRequest, backendUrl } from "@/lib/server/backend";

export const dynamic = "force-dynamic";

const INTERNAL_ROUTES = new Set(["activity", "car-requests", "sync"]);

/**
 * Proxy every unmatched `/api/*` request to Django.
 *
 * This makes `NEXT_PUBLIC_SERVER_URL=/api` work in development and behind a
 * reverse proxy: the browser talks to Next, and Next talks to Django using the
 * absolute `DJANGO_SERVER_URL`.
 */
async function proxy(req: NextRequest): Promise<NextResponse> {
  const rawPath = req.nextUrl.pathname.replace(/^\/api\/?/, "");
  const firstSegment = rawPath.split("/")[0];

  if (INTERNAL_ROUTES.has(firstSegment)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Django URL patterns require a trailing slash. Add it here so both
  // `/api/cars` and `/api/cars/` reach the same Django view.
  const backendPath =
    rawPath === "" || rawPath.endsWith("/") ? rawPath : `${rawPath}/`;

  const url = `${backendUrl(backendPath)}${req.nextUrl.search}`;

  const headers: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    if (["host", "connection", "content-length"].includes(key)) return;
    headers[key] = value;
  });

  let data: string | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const text = await req.text();
    data = text || undefined;
  }

  try {
    const res = await backendRequest({
      url,
      method: req.method,
      headers,
      data,
    });

    const contentType = String(res.headers["content-type"] || "");
    if (contentType.includes("application/json")) {
      return NextResponse.json(res.data, { status: res.status });
    }

    return new NextResponse(
      typeof res.data === "string" ? res.data : JSON.stringify(res.data),
      {
        status: res.status,
        headers: {
          "content-type": contentType || "application/json",
        },
      },
    );
  } catch (error: any) {
    globalThis.console.error("Backend proxy error:", error);
    return NextResponse.json(
      { error: "Client is offline", offline: true },
      { status: 502 },
    );
  }
}

export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as DELETE,
  proxy as PATCH,
};
