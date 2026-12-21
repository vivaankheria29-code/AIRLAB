// Turns a Sketchfab model id into a short-lived download link.
// The Sketchfab token stays on the server (env var SKETCHFAB_API_TOKEN);
// the browser only ever sees Sketchfab's signed file URL, which expires in minutes.
const MAX_DOWNLOAD = 60 * 1024 * 1024;

const reply = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const uid = new URL(request.url).searchParams.get("uid") ?? "";
  if (!/^[0-9a-f]{32}$/.test(uid)) return reply(400, { error: "Unknown model id." });
  const token = (process.env.SKETCHFAB_API_TOKEN || "").trim();
  if (!token)
    return reply(503, { error: "Sketchfab downloads are not set up on this site yet (SKETCHFAB_API_TOKEN is missing)." });

  let upstream: Response;
  try {
    upstream = await fetch(`https://api.sketchfab.com/v3/models/${uid}/download`, {
      headers: { Authorization: `Token ${token}` },
      cache: "no-store",
    });
  } catch {
    return reply(502, { error: "Could not reach Sketchfab. Try again in a moment." });
  }
  if (upstream.status === 429) return reply(429, { error: "Sketchfab is rate-limiting downloads. Try again in a few minutes." });
  if (!upstream.ok)
    return reply(upstream.status === 404 ? 404 : 502, { error: `Sketchfab refused this download (HTTP ${upstream.status}).` });

  const data = await upstream.json();
  const asset = data.glb || data.gltf;
  if (!asset?.url) return reply(422, { error: "No glTF/GLB download is offered for this model." });
  if ((asset.size || 0) > MAX_DOWNLOAD) return reply(413, { error: "This model is over the 60 MB download limit." });
  let host = "";
  try {
    host = new URL(asset.url).hostname;
  } catch {}
  if (!host.endsWith(".amazonaws.com") && !host.endsWith(".sketchfab.com"))
    return reply(502, { error: "Unexpected download host." });
  return reply(200, { url: asset.url, size: asset.size || 0, format: data.glb ? "glb" : "gltf" });
}
