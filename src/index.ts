const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
};

const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store" } });

async function handle(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS });
    }

    // Read-only: current record, no roll.
    if (pathname === "/best" && request.method === "GET") {
        return json({ best: Number(await env.RECORD.get("best")) || 0 });
    }

    // The server generates the UUIDs, so the stored record can only ever be a real outcome.
    if (pathname === "/roll" && request.method === "POST") {
        // const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
        // const { success } = await env.LIMITER.limit({ key: ip });
        // if (!success) return json({ error: "rate limited" }, 429);

        const a = crypto.randomUUID();
        const b = crypto.randomUUID();
        const x = a.replaceAll("-", "");
        const y = b.replaceAll("-", "");
        let hits = 0;
        for (let i = 0; i < 32; i++) if (x[i] === y[i]) hits++;

        const stored = Number(await env.RECORD.get("best")) || 0;
        const newBest = hits > stored
        if (newBest) await env.RECORD.put("best", String(hits));

        return json({ a, b, hits, best: Math.max(stored, hits), newBest });
    }

    return json({ error: "not found" }, 404);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        try {
            return await handle(request, env);
        } catch (e) {
            // Without this, an exception becomes Cloudflare's own error 1101 page, which has no CORS headers.
            console.error("uuidle-record:", e);
            return json({ error: "internal error" }, 500);
        }
    },
};