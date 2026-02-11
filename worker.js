export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/active-servers.json")) {
      return handleGetActiveServers(env);
    }

    if (request.method === "POST" && url.pathname === "/tebex-webhook") {
      return handleTebexWebhook(request, env);
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse({ ok: true, service: "vantyx-active-servers" }, 200);
    }

    return jsonResponse({ ok: false, error: "not_found" }, 404);
  }
};

async function handleGetActiveServers(env) {
  const activeServers = await getActiveServerCount(env.DB);
  return jsonResponse(
    {
      activeServers,
      updatedAt: new Date().toISOString()
    },
    200,
    {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  );
}

async function handleTebexWebhook(request, env) {
  const rawBody = await request.text();
  const signatureHeader = (request.headers.get("X-Signature") || "").trim().toLowerCase();

  if (!env.TEBEX_WEBHOOK_SECRET) {
    return jsonResponse({ ok: false, error: "missing_webhook_secret" }, 500);
  }

  const expectedSignature = await buildTebexSignature(rawBody, env.TEBEX_WEBHOOK_SECRET);
  if (!signatureHeader || !timingSafeEqual(signatureHeader, expectedSignature)) {
    return jsonResponse({ ok: false, error: "invalid_signature" }, 401);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (_error) {
    return jsonResponse({ ok: false, error: "invalid_json" }, 400);
  }

  if (!payload || typeof payload !== "object") {
    return jsonResponse({ ok: false, error: "invalid_payload" }, 400);
  }

  if (payload.type === "validation.webhook") {
    return jsonResponse({ id: payload.id }, 200);
  }

  const eventResult = await markEventOnce(env.DB, payload.id, payload.type);
  if (!eventResult.inserted) {
    return jsonResponse({ ok: true, duplicate: true }, 200);
  }

  if (payload.type === "payment.completed") {
    const completed = await registerBuyerFromPayment(env.DB, payload);
    return jsonResponse({ ok: true, type: payload.type, ...completed }, 200);
  }

  return jsonResponse({ ok: true, ignored: true, type: payload.type }, 200);
}

async function registerBuyerFromPayment(db, payload) {
  const subject = payload.subject || {};
  const buyerKey = extractBuyerKey(subject);
  if (!buyerKey) {
    return { counted: false, reason: "buyer_not_identified" };
  }

  const nowIso = new Date().toISOString();
  const transactionId = safeString(subject.transaction_id) || null;
  const webhookId = safeString(payload.id) || null;

  const insertResult = await db
    .prepare(
      "INSERT OR IGNORE INTO buyers (buyer_key, first_seen_at, latest_transaction_id, latest_webhook_id) VALUES (?, ?, ?, ?)"
    )
    .bind(buyerKey, nowIso, transactionId, webhookId)
    .run();

  const inserted = Number(insertResult?.meta?.changes || 0) > 0;

  await db
    .prepare(
      "UPDATE buyers SET latest_transaction_id = COALESCE(?, latest_transaction_id), latest_webhook_id = COALESCE(?, latest_webhook_id) WHERE buyer_key = ?"
    )
    .bind(transactionId, webhookId, buyerKey)
    .run();

  return {
    counted: inserted,
    buyerKey
  };
}

function extractBuyerKey(subject) {
  const usernameId = safeString(subject?.customer?.username?.id);
  if (usernameId) {
    return `username_id:${usernameId}`;
  }

  const email = safeString(subject?.customer?.email);
  if (email) {
    return `email:${email.toLowerCase()}`;
  }

  return "";
}

async function markEventOnce(db, eventId, eventType) {
  const stableEventId = safeString(eventId);
  if (!stableEventId) {
    return { inserted: true };
  }

  const nowIso = new Date().toISOString();
  const insertResult = await db
    .prepare("INSERT OR IGNORE INTO webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)")
    .bind(stableEventId, safeString(eventType) || "unknown", nowIso)
    .run();

  return {
    inserted: Number(insertResult?.meta?.changes || 0) > 0
  };
}

async function getActiveServerCount(db) {
  const row = await db.prepare("SELECT COUNT(*) AS total FROM buyers").first();
  const total = Number(row?.total || 0);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

async function buildTebexSignature(rawBody, secret) {
  const bodyHash = await sha256Hex(rawBody);
  return hmacSha256Hex(bodyHash, secret);
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return toHex(hashBuffer);
}

async function hmacSha256Hex(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signatureBuffer = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return toHex(signatureBuffer);
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return diff === 0;
}

function safeString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function jsonResponse(payload, status, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}
