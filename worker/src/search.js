export async function webSearch(env, query) {
  const url = `${env.SEARXNG_URL}/search?q=${encodeURIComponent(query)}&format=json&language=en`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`SearXNG ${res.status}`);
  const data = await res.json();
  return (data.results || []).slice(0, 5).map((r) => ({
    title: r.title || "",
    url: r.url || "",
    snippet: r.content || "",
  }));
}

export async function pingSearx(env) {
  try {
    await fetch(`${env.SEARXNG_URL}/`);
  } catch (e) {
    console.log("Render ping failed:", e.message);
  }
}
