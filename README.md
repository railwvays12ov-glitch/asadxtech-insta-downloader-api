# Instagram Downloader API — ASDxTECH

Parameter-based API: Instagram post / reel / TV link in, direct media links out.
Every response carries `developer: "Asad Rajar"`, including errors.

## Auth

Set `API_KEY` in the server environment (Vercel → Settings → Environment
Variables). Send the key as header `x-api-key` or query `?key=YOUR_KEY`.
`/api/health` needs no key.

## Endpoints

### `GET /api/health`

API status, no key needed.

### `GET /api/download?url=<instagram link>&key=YOUR_KEY`

```
GET /api/download?url=https://www.instagram.com/reel/DcMXl1IPNtB/&key=YOUR_KEY
```

```json
{
  "developer": "Asad Rajar",
  "ok": true,
  "result": {
    "type": "reel",
    "shortcode": "DcMXl1IPNtB",
    "source": "instagramcdn",
    "media": [
      { "type": "video", "url": "https://…direct-media-link…", "thumbnail": "https://…jpg" }
    ],
    "thumbnail": "https://…jpg",
    "caption": "Soothing spacewalk scenes…",
    "author": "nasajohnson",
    "url": "https://www.instagram.com/reel/DcMXl1IPNtB/"
  }
}
```

`type` is `reel`, `video`, `tv`, `image` or `carousel`. `media[]` items are
`{type: "video"|"image", url, thumbnail}`. Media links are signed and expire,
so download promptly instead of storing them.

### `GET /api/info?url=<instagram link>&key=YOUR_KEY`

Same result without the media links (`mediaCount` and `mediaTypes` instead).

## Errors

```json
{ "developer": "Asad Rajar", "ok": false, "error": { "code": "invalid_url", "message": "…" } }
```

| HTTP | code | meaning |
| --- | --- | --- |
| 400 | `missing_url` | no `url` parameter |
| 400 | `invalid_url` | not an instagram.com `/p/`, `/reel/` or `/tv/` link |
| 401 | `unauthorized` | missing or wrong API key |
| 404 | `not_found` | post private, deleted, or lookup blocked |
| 502 | `upstream_failed` | post exists but no direct media link could be resolved |

## How it works

Free routes only, chained in tested order (2026-12-18): `instagramcdn`
first, then `davidcyril`, `ammaricano` and `niki` fallbacks, with direct
Instagram oEmbed + og-tag parsing for author/caption/thumbnail and as the
photo-post fallback. Only public posts work.
