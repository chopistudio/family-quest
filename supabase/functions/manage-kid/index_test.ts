import { manageKid } from "./handler.ts";
import assert from "node:assert/strict";

const child = {
  name: "Nova",
  username: "nova",
  avatar: "🦊",
  starBalance: 10,
  password: "example",
};

for (
  const scenario of [
    "success",
    "missing",
    "insert failure",
    "wrong family",
    "nonparent",
    "duplicate",
  ]
) {
  Deno.test(scenario, async () => {
    const fetch = globalThis.fetch;
    const env = {
      SUPABASE_URL: "https://example.invalid",
      SUPABASE_ANON_KEY: "public",
      SUPABASE_SERVICE_ROLE_KEY: "server",
    };
    const original = Object.keys(env).map((key) =>
      [key, Deno.env.get(key)] as const
    );
    const writes: string[] = [];
    try {
      for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
      globalThis.fetch = async (input, init) => {
        const r = new Request(input, init);
        const url = new URL(r.url);
        const path = url.pathname;
        if (r.method !== "GET") writes.push(r.method + " " + path);
        if (path === "/auth/v1/user") return Response.json({ id: "parent" });
        if (path === "/auth/v1/admin/users") {
          if (scenario === "duplicate") {
            return Response.json({ message: "duplicate" }, { status: 422 });
          }
          return Response.json({ id: "00000000-0000-4000-8000-000000000001" });
        }
        if (r.method === "DELETE") return Response.json({});
        if (r.method === "POST") {
          const row = await r.json();
          assert.equal(row.parent_id, "parent");
          assert.equal(row.id, "00000000-0000-4000-8000-000000000001");
          assert.equal(row.stars, 10);
          assert.equal(row.password, undefined);
          return scenario === "insert failure"
            ? Response.json({}, { status: 403 })
            : new Response(null, { status: 201 });
        }
        if (url.searchParams.has("parent_id")) {
          assert.equal(url.searchParams.get("parent_id"), "eq.parent");
          return scenario === "success"
            ? Response.json({ id: "00000000-0000-4000-8000-000000000001" })
            : Response.json({}, { status: 406 });
        }
        return Response.json({
          role: scenario === "nonparent" ? "kid" : "parent",
        });
      };
      const response = await manageKid(
        new Request("https://example.invalid", {
          method: "POST",
          headers: { Authorization: "Bearer test" },
          body: JSON.stringify(
            scenario === "wrong family" ? { ...child, kidId: "other" } : child,
          ),
        }),
      );
      const create = "POST /auth/v1/admin/users";
      const insert = "POST /rest/v1/profiles";
      if (scenario === "success") {
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
          id: "00000000-0000-4000-8000-000000000001",
        });
        assert.deepEqual(writes, [create, insert]);
      } else if (scenario === "duplicate") {
        assert.equal(response.status, 400);
        assert.deepEqual(writes, [create]);
      } else if (scenario === "wrong family" || scenario === "nonparent") {
        assert.equal(response.status, 403);
        assert.deepEqual(writes, []);
      } else {
        assert.equal(response.status, 500);
        assert.deepEqual(writes, [
          create,
          insert,
          "DELETE /auth/v1/admin/users/00000000-0000-4000-8000-000000000001",
        ]);
      }
    } finally {
      globalThis.fetch = fetch;
      for (const [key, value] of original) {
        if (value === undefined) Deno.env.delete(key);
        else Deno.env.set(key, value);
      }
    }
  });
}
