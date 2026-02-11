# Vantyx Active Servers (Tebex -> Cloudflare)

Ziel: `activeServers` soll nur eindeutige Käufer zählen (1 Käufer = 1 Server), egal wie viele Scripts gekauft wurden.

## 1. Dateien in Cloudflare Worker nutzen

Verwende:
- `cloudflare-worker/worker.js`
- `cloudflare-worker/schema.sql`
- `cloudflare-worker/wrangler.toml`

## 2. D1 Datenbank anlegen

```bash
wrangler d1 create vantyx_active_servers
```

Die `database_id` in `wrangler.toml` eintragen.

Schema ausführen:

```bash
wrangler d1 execute vantyx_active_servers --file=./schema.sql
```

## 3. Secret für Tebex setzen

```bash
wrangler secret put TEBEX_WEBHOOK_SECRET
```

Als Wert den **Signing Secret** aus deinem Tebex Webhook Endpoint eintragen.

## 4. Deploy

```bash
wrangler deploy
```

Production URL ist dann:
- `https://vantyx-active-servers.hartljun.workers.dev`

Hinweis zu deiner URL:
- `*-vantyx-active-servers.hartljun.workers.dev` ist nur Vorschau/Wildcard.
- Für Tebex und Theme immer die feste Production-URL ohne `*` verwenden.

## 5. Tebex Webhook einrichten

In Tebex:
1. `Developers -> Webhooks -> Endpoints -> Add Endpoint`
2. URL: `https://vantyx-active-servers.hartljun.workers.dev/tebex-webhook`
3. Event aktivieren: `payment.completed`
4. Endpoint speichern

## 6. Theme verbinden

In deinem Tebex Theme Config Feld `active-server-count-api-url` eintragen:

`https://vantyx-active-servers.hartljun.workers.dev/active-servers.json`

## 7. Test

Browser aufrufen:

`https://vantyx-active-servers.hartljun.workers.dev/active-servers.json`

Erwartet:

```json
{
  "activeServers": 0,
  "updatedAt": "..."
}
```

Nach echten Käufen steigt `activeServers` automatisch.
