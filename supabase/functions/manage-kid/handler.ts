import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: object, status = 200) =>
  Response.json(body, { headers, status });
const fail = (error: string, status = 400) => reply({ error }, status);

export async function manageKid(req: Request) {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail("POST required", 405);
  const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return fail("Sign in first.", 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = { persistSession: false, autoRefreshToken: false };
  const parent = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth,
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: { user }, error } = await parent.auth.getUser(token);
  if (error || !user) return fail("Sign in again.", 401);
  const { data: profile } = await parent.from("profiles").select("role").eq(
    "id",
    user.id,
  ).single();
  if (profile?.role !== "parent") return fail("Parent account required.", 403);

  const body = await req.json().catch(() => null);
  if (typeof body?.password !== "string" || body.password.length < 6) {
    return fail("Use at least six characters for the password.");
  }
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth,
  });
  const family = (id: string) =>
    parent.from("profiles").select("id")
      .eq("parent_id", user.id).eq("role", "kid").eq("id", id).single();

  if ("kidId" in body) {
    if (typeof body.kidId !== "string" || !(await family(body.kidId)).data) {
      return fail("Child not found in your family.", 403);
    }
    const result = await admin.auth.admin.updateUserById(body.kidId, {
      password: body.password,
    });
    return result.error
      ? fail("Could not update password.")
      : reply({ id: body.kidId });
  }

  const { name, username, avatar, starBalance } = body;
  if (typeof username !== "string" || !/^[a-z0-9_-]{1,64}$/.test(username)) {
    return fail(
      "Use letters, numbers, underscores or hyphens for the username.",
    );
  }
  if (
    typeof name !== "string" || !name.trim() || name.length > 100 ||
    !["🦊", "🦁", "🚀", "🎨", "⚽", "🦄", "🎮"].includes(avatar) ||
    !Number.isInteger(starBalance) || starBalance < 0 || starBalance > 5000
  ) {
    return fail("Check the name, avatar and starting stars.");
  }
  const created = await admin.auth.admin.createUser({
    email: username + "@kids.familyquest.app",
    password: body.password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    return fail(
      created.error?.code === "email_exists"
        ? "Username already registered."
        : "Could not register child. Check the username and password.",
    );
  }
  const id = created.data.user.id;
  try {
    const inserted = await admin.from("profiles").insert({
      id,
      role: "kid",
      parent_id: user.id,
      username,
      display_name: name.trim(),
      avatar,
      stars: starBalance,
    });
    if (inserted.error) throw inserted.error;
    if (!(await family(id)).data) {
      throw new Error("Parent cannot read child profile");
    }
    return reply({ id });
  } catch (cause) {
    console.error("Child profile setup failed", id, cause);
    // Only roll back the new identity returned by this request.
    const rollback = await admin.auth.admin.deleteUser(id);
    if (rollback.error) {
      console.error("Child account cleanup required", id, rollback.error);
    }
    return fail(
      "Child setup failed. Contact support to check the family profile.",
      500,
    );
  }
}
