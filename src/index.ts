const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
};

const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store" } });

// Same 1 PM Eastern game-day boundary that /roll uses.
function gameDate(): string {
    const eastern = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
    if (eastern.getHours() < 13) eastern.setDate(eastern.getDate() - 1);
    return [
        eastern.getFullYear(),
        String(eastern.getMonth() + 1).padStart(2, "0"),
        String(eastern.getDate()).padStart(2, "0"),
    ].join("-");
}

async function handle(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS });
    }

    // Read-only: current record, no roll.
    if (pathname === "/best" && request.method === "GET") {
        return json({ best: Number(await env.RECORD.get("best")) || 0 });
    }

    // Read-only: today's rolls total, no roll.
    if (pathname === "/rolls" && request.method === "GET") {
        let rolls = 0;
        try {
            const rec = JSON.parse((await env.RECORD.get("rolls")) || "null");
            if (rec?.date === gameDate()) rolls = Number(rec.total) || 0;
        } catch {}
        return json({ rolls });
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
        let today = Number(await env.RECORD.get("today")) || 0;

        const now = new Date();

        const eastern = new Date(
        now.toLocaleString("en-US", {
            timeZone: "America/New_York"
        })
        );

        if (eastern.getHours() < 13) {
        eastern.setDate(eastern.getDate() - 1);
        }

        const date = [
        eastern.getFullYear(),
        String(eastern.getMonth() + 1).padStart(2, "0"),
        String(eastern.getDate()).padStart(2, "0")
        ].join("-");
        
        const updated = await env.RECORD.get("updated") || "";

        if (updated !== date) {
        today = 0;
        }

        const newBest = hits > stored;
        const newDailyBest = hits > today;

        const best = Math.max(stored, hits);
        const dailyBest = Math.max(today, hits);

        if (newBest) {
        await env.RECORD.put("best", String(best));
        }

        if (newDailyBest || updated !== date) {
        await env.RECORD.put("today", String(dailyBest));
        await env.RECORD.put("updated", date);
        }

        // Daily "rolls" counter. Each roll adds a ridiculous random amount (0.5 to 1.5 billion, mean 1 billion),
        // so ~10 rolls passes Earth's population (~8.3 billion). Resets with the same 1 PM Eastern game day as above.
        let prevRolls = 0;
        try {
            const rec = JSON.parse((await env.RECORD.get("rolls")) || "null");
            if (rec?.date === date) prevRolls = Number(rec.total) || 0;
        } catch {}
        const added = 500_000_000 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 1_000_000_000);
        const rolls = prevRolls + added;
        try {
            await env.RECORD.put("rolls", JSON.stringify({ date, total: rolls }));
        } catch (e) {
            // KV limits writes to one per second per key; a joke counter should never fail the roll itself.
            console.error("uuidle-record: rolls write failed", e);
        }

        return json({
        a,
        b,
        hits,
        best,
        today: dailyBest,
        newBest,
        newDailyBest,
        rolls,
        added
        });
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