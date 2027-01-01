// ¿Quién toca primero? Servidor de salas en Cloudflare Workers + Durable Objects.
// Cada sala es un Durable Object con su propio estado (rondas, toques y jugadores).

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TOKEN_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const ONLINE_MS = 15000;
const MAX_PRESSES = 300;
const ALLOWED_OPS = new Set(["/join", "/press", "/reset", "/close"]);

function randomString(n, chars) {
  const a = new Uint32Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, x => chars[x % chars.length]).join("");
}

function cleanName(v) {
  return String(v || "").trim().slice(0, 24);
}

function cleanCode(v) {
  const c = String(v || "").trim().toUpperCase();
  return /^[A-Z0-9]{4}$/.test(c) ? c : "";
}

function json(obj, status = 200) {
  return Response.json(obj, { status });
}

// Estado de una sala (un Durable Object por código)
export class Room {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    const op = new URL(request.url).pathname;
    const b = await request.json().catch(() => ({}));
    const room = await this.storage.get("room");

    if (op === "/create") {
      if (room && !room.closed) return json({ ok: false, error: "La sala ya existe" }, 409);
      await this.storage.put("room", { code: b.code, hostToken: b.hostToken, round: 0, closed: false });
      await this.storage.put("presses", []);
      await this.storage.put("players", {});
      return json({ ok: true });
    }

    if (!room || room.closed) {
      return json({ ok: false, error: "La sala no existe o se cerró" }, 404);
    }

    if (op === "/state") {
      const presses = (await this.storage.get("presses")) || [];
      const players = (await this.storage.get("players")) || {};
      const now = Date.now();
      return json({
        ok: true,
        round: room.round,
        presses: presses.slice(-MAX_PRESSES),
        players: Object.values(players)
          .filter(p => now - p.seen <= ONLINE_MS)
          .map(p => p.name)
          .sort(),
      });
    }

    if (op === "/join") {
      const name = cleanName(b.name);
      const client = String(b.client || "").slice(0, 64);
      if (!name || !client) return json({ ok: false, error: "Falta el nombre" }, 400);
      const players = (await this.storage.get("players")) || {};
      players[client] = { name, seen: Date.now() };
      await this.storage.put("players", players);
      return json({ ok: true });
    }

    if (op === "/press") {
      const name = cleanName(b.name);
      const client = String(b.client || "").slice(0, 64);
      if (!name || !client) return json({ ok: false, error: "Falta el nombre" }, 400);
      const presses = (await this.storage.get("presses")) || [];
      if (presses.some(p => p.round === room.round && p.client === client)) {
        return json({ ok: false, reason: "Ya tocaste en esta ronda" });
      }
      presses.push({ round: room.round, client, name, ts: Date.now() });
      await this.storage.put("presses", presses.slice(-MAX_PRESSES));
      const players = (await this.storage.get("players")) || {};
      players[client] = { name, seen: Date.now() };
      await this.storage.put("players", players);
      return json({ ok: true });
    }

    if (op === "/reset" || op === "/close") {
      if (!b.hostToken || b.hostToken !== room.hostToken) {
        return json({ ok: false, error: "Solo el anfitrión puede hacer esto" }, 403);
      }
      if (op === "/reset") room.round += 1;
      if (op === "/close") room.closed = true;
      await this.storage.put("room", room);
      return json({ ok: true });
    }

    return json({ ok: false, error: "No encontrado" }, 404);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Todo lo que no es API es la página (y su manifest e íconos)
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    const op = url.pathname.slice(4); // "/create", "/state", "/join", ...

    // Crear sala: genera un código y un token secreto del anfitrión
    if (op === "/create" && request.method === "POST") {
      for (let i = 0; i < 5; i++) {
        const code = randomString(4, CODE_CHARS);
        const hostToken = randomString(24, TOKEN_CHARS);
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const r = await stub.fetch("https://room/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, hostToken }),
        });
        if (r.status === 200) return json({ ok: true, code, hostToken });
      }
      return json({ ok: false, error: "No pude crear la sala, intentá de nuevo" }, 500);
    }

    // Leer el estado de una sala
    if (op === "/state" && request.method === "GET") {
      const code = cleanCode(url.searchParams.get("code"));
      if (!code) return json({ ok: false, error: "Código inválido" }, 400);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch("https://room/state", { method: "POST", body: "{}" });
    }

    // Unirse, tocar, reiniciar ronda y cerrar sala
    if (ALLOWED_OPS.has(op) && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body) return json({ ok: false, error: "Datos inválidos" }, 400);
      const code = cleanCode(body.code);
      if (!code) return json({ ok: false, error: "Código inválido" }, 400);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch("https://room" + op, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }

    return json({ ok: false, error: "No encontrado" }, 404);
  },
};
