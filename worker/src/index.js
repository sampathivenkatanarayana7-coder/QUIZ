import { newQuiz, submitQuiz } from "./quiz.js";
import { runBatch } from "./pipeline.js";
import { pingSearx } from "./search.js";
import { getDoc } from "./firestore.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Static site files. Cloudflare Access (login) still protects the whole hostname.
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    // Set by Cloudflare Access after login. Requests without it are rejected.
    const email = request.headers.get("Cf-Access-Authenticated-User-Email");
    if (!email) return json({ error: "unauthorized" }, 401);

    try {
      if (url.pathname === "/api/quiz/new" && request.method === "POST") {
        const r = await newQuiz(env, email);
        return json(r, r.error ? r.status : 200);
      }
      if (url.pathname === "/api/quiz/submit" && request.method === "POST") {
        const body = await request.json();
        const r = await submitQuiz(env, email, body.quizId, body.answers || {});
        return json(r, r.error ? r.status : 200);
      }
      if (url.pathname === "/api/status") {
        const p = (await getDoc(env, "meta/progress")) || { count: 0 };
        return json({ count: p.count, target: Number(env.TARGET_QUESTIONS) });
      }
      return json({ error: "not_found" }, 404);
    } catch (e) {
      return json({ error: "server_error", message: e.message }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        try {
          if (new Date(event.scheduledTime).getUTCMinutes() % 10 === 0) {
            await pingSearx(env);
          }
          const result = await runBatch(env);
          console.log(JSON.stringify(result));
        } catch (e) {
          console.log("cron error:", e.message);
        }
      })()
    );
  },
};
