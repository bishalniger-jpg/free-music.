// sheem-addon.js
var HEADERS = { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" }, reply = (body, status = 200, cache = "no-store") => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, "content-type": "application/json; charset=utf-8", "cache-control": cache } }), Failed = class extends Error {
  constructor(status, message) {
    super(message), this.status = status;
  }
};
function decodeConfig(s) {
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}
var number = (v) => v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : void 0, wanted = (q) => ({
  id: q.get("id") || void 0,
  isrc: q.get("isrc")?.toUpperCase() || void 0,
  deezer: q.get("deezer") || void 0,
  title: q.get("title") ?? "",
  artists: q.getAll("artist").filter(Boolean),
  album: q.get("album") || void 0,
  duration: number(q.get("duration")),
  track: number(q.get("track")),
  disc: number(q.get("disc")),
  year: number(q.get("year")),
  explicit: q.has("explicit") ? q.get("explicit") === "1" : void 0
});
function addon({ manifest, stream, lyrics, catalog, search, album, artist, playlist, cache = {} }) {
  let age = (k, or) => `private, max-age=${cache[k] ?? or}`, routes = {
    manifest: async (_, ctx) => reply({ sheem: 1, ...typeof manifest == "function" ? await manifest(ctx) : manifest }, 200, age("manifest", 300)),
    stream: stream && (async (u, ctx) => reply({ streams: await stream(wanted(u.searchParams), ctx) ?? [] }, 200, age("stream", 0))),
    lyrics: lyrics && (async (u, ctx) => {
      let l = await lyrics(wanted(u.searchParams), ctx);
      return l ? reply(l, 200, age("lyrics", 3600)) : reply({ error: "No lyrics" }, 404);
    }),
    search: search && (async (u, ctx) => reply(await search(u.searchParams.get("q") ?? "", ctx), 200, age("search", 60)))
  }, items = { catalog: catalog && ((id, u, ctx) => catalog(id, { skip: Math.max(0, number(u.searchParams.get("skip")) ?? 0) }, ctx)), album: album && ((id, _, ctx) => album(id, ctx)), artist: artist && ((id, _, ctx) => artist(id, ctx)), playlist: playlist && ((id, _, ctx) => playlist(id, ctx)) };
  return {
    /** @param {Request} request */
    async fetch(request) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...HEADERS, "access-control-allow-methods": "GET", "access-control-allow-headers": "*", "access-control-allow-private-network": "true", "access-control-max-age": "86400" } });
      if (request.method !== "GET") return reply({ error: "Only GET" }, 405);
      let url = new URL(request.url);
      try {
        let parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent), last = parts.at(-1) ?? "", kind = parts.at(-2) ?? "", one = last === "manifest.json" ? routes.manifest : Object.hasOwn(routes, last) && last !== "manifest" ? routes[last] : null, many = !one && Object.hasOwn(items, kind) ? items[kind] : null, rest = parts.slice(0, many ? -2 : -1), ctx = { request, config: rest.length ? decodeConfig(rest[0]) : null };
        if (one) return await one(url, ctx);
        if (many) {
          let got = await many(last, url, ctx);
          return got ? reply(got, 200, age(kind, 60)) : reply({ error: "Not found" }, 404);
        }
        return reply({ error: "Not found" }, 404);
      } catch (e) {
        return e instanceof Failed ? reply({ error: e.message }, e.status) : (console.error(e), reply({ error: "Something went wrong in this addon" }, 500));
      }
    }
  };
}
var plain = (s) => (s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/['’`´]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim(), VERSIONS = { live: /\blive\b/, remix: /\b(re)?mix(ed)?\b/, acoustic: /\bacoustic\b/, instrumental: /\binstrumental\b/, karaoke: /\bkaraoke\b/, demo: /\bdemo\b/, slowed: /\bslowed\b/, sped: /\b(sped|speed) up\b/, cover: /\bcover\b/, acapella: /\ba ?cappella\b|\bacapella\b/, orchestral: /\borchestral\b/ }, NOISE = /\b(feat|ft|featuring|with|remaster(ed)?|deluxe|expanded|anniversary|explicit|clean|bonus|album version|single version|original mix|stereo|mono|from)\b/i;
function parse(title) {
  let extra = [], core = (title ?? "").replace(/\s*[([]([^)\]]*)[)\]]/g, (all, inner) => {
    let p = plain(inner);
    return NOISE.test(inner) || Object.values(VERSIONS).some((r) => r.test(p)) ? (extra.push(inner), " ") : all;
  });
  core = core.replace(/\s+-\s+([^-]+)$/, (all, tail2) => {
    let p = plain(tail2);
    return NOISE.test(tail2) || Object.values(VERSIONS).some((r) => r.test(p)) ? (extra.push(tail2), "") : all;
  }).replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, "");
  let tail = plain(extra.join(" ")).replace(/\boriginal mix\b/, "");
  return { core: plain(core) || plain(title), versions: Object.keys(VERSIONS).filter((k) => VERSIONS[k].test(tail)).join() };
}
var people = (list) => new Set((list ?? []).flatMap((a) => [a, ...a.split(/\s*(?:,|;|\/|&|\bfeat\.?|\bft\.?|\bx\b|\band\b)\s*/i)]).map(plain).filter(Boolean));
function match(want, candidates) {
  let code = (s) => String(s).replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (want.isrc) {
    let hit = candidates.find((c) => [c.isrc].flat().some((x) => x && code(x) === code(want.isrc)));
    if (hit) return hit;
  }
  let w = parse(want.title), who = people(want.artists), album = parse(want.album).core, best = null, top = 0;
  for (let c of candidates) {
    let p = parse(c.title);
    if (!w.core || p.core !== w.core || p.versions !== w.versions || who.size && ![...people(c.artists)].some((a) => who.has(a))) continue;
    let off = want.duration && c.duration ? Math.abs(want.duration - c.duration) : null;
    if (off !== null && off > Math.max(4, want.duration * 0.025)) continue;
    let score = 1 + (album && parse(c.album).core === album ? 3 : 0) + (off === null ? 0 : 2 - off / 4) + (plain(c.title) === plain(want.title) ? 1 : 0);
    score > top && (top = score, best = c);
  }
  return best;
}

// sources.mjs
var UA = "sheem-free-addon/1.0";
async function getJson(url) {
  let res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(4e3) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}
var https = (u) => u?.replace(/^http:/, "https:"), seconds = (v) => String(v ?? 0).split(":").reduce((total, part) => total * 60 + (Number(part) || 0), 0);
async function openverse(q) {
  return (await getJson(`https://api.openverse.org/v1/audio/?${new URLSearchParams({ q, page_size: "20" })}`)).results.map((r) => ({
    id: `ov:${r.id}`,
    title: r.title,
    artists: [{ name: r.creator ?? "Unknown" }],
    album: r.audio_set?.title,
    duration: Math.round((r.duration ?? 0) / 1e3),
    cover: https(r.thumbnail),
    url: https(r.url),
    format: r.filetype || "mp3"
  }));
}
async function jamendo(q) {
  return [];
}
async function archive(q) {
  let words = q.replace(/[^\p{L}\p{N} ]/gu, " ").trim();
  if (!words) return [];
  let params = new URLSearchParams({
    q: `(${words}) AND mediatype:audio AND licenseurl:*creativecommons*`,
    "fl[]": "identifier",
    rows: "4",
    output: "json"
  }), found = await getJson(`https://archive.org/advancedsearch.php?${params}`);
  return (await Promise.allSettled(found.response.docs.map((d) => getJson(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`)))).flatMap((item) => {
    if (item.status !== "fulfilled") return [];
    let { metadata: m, files = [] } = item.value;
    return files.filter((f) => f.name.toLowerCase().endsWith(".mp3")).slice(0, 15).map((f) => ({
      id: `ia:${m.identifier}/${f.name}`,
      title: f.title || f.name.replace(/\.mp3$/i, ""),
      artists: [{ name: [f.artist || f.creator || m.creator || "Unknown"].flat()[0] }],
      album: f.album || [m.title].flat()[0],
      duration: Math.round(seconds(f.length)),
      cover: `https://archive.org/services/img/${encodeURIComponent(m.identifier)}`,
      url: `https://archive.org/download/${encodeURIComponent(m.identifier)}/${f.name.split("/").map(encodeURIComponent).join("/")}`,
      format: "mp3"
    }));
  });
}
async function searchAll(q) {
  let results = await Promise.allSettled([jamendo(q), openverse(q), archive(q)]);
  for (let r of results) r.status === "rejected" && console.warn(r.reason.message);
  return results.flatMap((r) => r.status === "fulfilled" ? r.value : []).filter((t) => t.url && t.title);
}

// addon.mjs
var known = /* @__PURE__ */ new Map(), remember = (tracks) => {
  for (let t of tracks) known.set(t.id, t);
  for (; known.size > 5e3; ) known.delete(known.keys().next().value);
  return tracks;
}, app = addon({
  manifest: {
    id: "com.example.freemusic",
    name: "Free Music",
    version: "1.0.0",
    description: "Openly licensed music from Openverse, Jamendo and the Internet Archive",
    resources: ["stream", "search"]
  },
  async search(q) {
    return {
      tracks: remember(await searchAll(q)).map(({ url, format, album, ...t }) => ({
        ...t,
        album: album ? { title: album, cover: t.cover } : void 0
      }))
    };
  },
  async stream(want) {
    let song = known.get(want.id);
    if (!song && want.title) {
      let found = remember(await searchAll(`${want.title} ${want.artists?.[0] ?? ""}`.trim()));
      song = match(want, found.map((t) => ({ ...t, artists: t.artists.map((a) => a.name) })));
    }
    return song ? [{ url: song.url, format: song.format }] : [];
  }
});
export default app;
