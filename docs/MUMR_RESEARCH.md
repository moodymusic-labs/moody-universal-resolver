# MUMR Primary-Source Research Report (`docs/MUMR_RESEARCH.md`)

> **Scope:** Primary-source verification for **Moody Universal Music Resolver (MUMR)** — a provider-agnostic cross-platform playlist import & metadata resolution engine (zero audio file storage, zero unlicensed scraping/ripping; strictly OAuth/official APIs + user-exported files + ISO 3901 ISRC / normalized fuzzy matching mapped to MOODY MUSIC's licensed catalog).  
> **Research Date:** 2026-12-25

---

## Executive Summary & Architecture Implications

1. **Spotify Web API underwent breaking 2024–2026 migrations.** MUMR **must** target `GET /v1/playlists/{playlist_id}/items` (not legacy `/tracks`), parse both `item` (Feb 2026+) and `track` (legacy), treat `external_ids.isrc` as **best-effort/optional** (removed Feb 2026, restored Mar 2026, still flagged deprecated), and apply for **Business Tier** (KYB-verified; legacy 250k MAU floor removed in 2026) rather than relying on Personal Tier (5-user cap).
2. **YouTube Data API v3 exposes zero ISRC.** Every playlist page requires a 2-step lookup (`playlistItems.list` → batched `videos.list` with `part=contentDetails`, `1 + 1 = 2` quota units per 50 items against the `10,000`/day default) plus aggressive title/channel noise stripping (`(Official Video)`, `- Topic`, `ft.`, `| Channel`).
3. **Apple Music API (`api.music.apple.com/v1`)** is the cleanest source of native `attributes.isrc` and `durationInMillis`, using a server-signed **ES256 JWT** (max TTL `15,777,000s` / 6 months) plus a client-obtained `Music-User-Token` for user library playlists.
4. **Portable file imports (CSV/JSON/XML/M3U8)** remain the highest-resilience, zero-API-quota ingestion path and are explicitly supported by GDPR Article 20 user data portability.
5. **ISO 3901 (ISRC)** identifies a *recording* (not a composition) with strict regex `^[A-Z]{2}[A-Z0-9]{3}\d{2}\d{5}$` after stripping hyphens. Different mixes/edits/explicit vs. clean versions **must not** be merged across differing ISRCs, while re-issues/compilations/technical remasters may share or differ depending on creative changes.
6. **Legal compliance hinges on metadata-only, user-initiated transfer.** Spotify Developer Policy explicitly carves out transferring *"the metadata of the user's own playlists to another service."* Zero audio storage, zero stream ripping, zero AI model training on provider API payloads, and strict YouTube 30-day API data refresh/deletion rules are mandatory.

---

## 1. Spotify Web API (Playlists, Metadata & 2024–2026 Restrictions)

### 1.1 Official Endpoints & Pagination
- **Get Playlist Metadata:** `GET https://api.spotify.com/v1/playlists/{playlist_id}` (`market`, `fields`, `additional_types`).
  - Source: https://developer.spotify.com/documentation/web-api/reference/get-playlist
- **Get Playlist Items (Current):** `GET https://api.spotify.com/v1/playlists/{playlist_id}/items`
  - **Pagination:** Offset-based via `limit` (`1–100`, default `100`) and `offset` (0-based). Follow `next` until `null`.
  - **Useful Query Params:** `market`, `fields`, `additional_types=track,episode`.
  - Source: https://developer.spotify.com/documentation/web-api/reference/get-playlists-items
- **Rate Limits:** Dynamic rolling velocity limits; `429 Too Many Requests` returns `Retry-After` (seconds).

### 1.2 Key Track Metadata Fields
- `duration_ms` (`integer`), `artists[]` (`name`, `id`, `uri`), `album` (`name`, `release_date`, `images`, `album_type`), `external_ids.isrc` (ISO 3901, **deprecated** — treat as optional), `is_local` (`boolean` — skip/flag `spotify:local:...`).

### 1.3 Verified 2024–2026 Changes & Restrictions
| Date | Change | Impact on MUMR |
| :--- | :--- | :--- |
| **Nov 27, 2024** | Blocked `Audio Features`, `Audio Analysis`, `Recommendations`, `Related Artists`, `Featured Playlists`, and Spotify-owned editorial/algorithmic playlists for dev-mode apps. | Target user-owned/collaborative playlists and CSV fallback. |
| **Feb 11, 2026** | Removed `/playlists/{id}/tracks` → replaced by `/playlists/{id}/items`. Renamed `tracks` → `items`, `track` → `item`. Restricted Dev Mode to Premium owner + 5 allowlisted users. | Call `/items`, read `entry.item ?? entry.track`. |
| **Mar 2026** | Restored `external_ids` (`isrc`, `ean`, `upc`) but kept deprecated flag. | Prefer ISRC when present, always keep fuzzy fallback. |
| **Late 2026** | Restructured tiers: **Personal Tier** (5 Premium users, non-commercial) vs. **Business Tier** (KYB-verified, legacy 250k MAU floor removed) vs. **Partner Tier**. | Production OAuth requires **Business Tier** approval. |

- Source: https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide

---

## 2. YouTube Music / YouTube Data API v3

> No official public YouTube Music REST API exists. First-party integration must use **YouTube Data API v3** (`https://developers.google.com/youtube/v3`), strictly avoiding unofficial scrapers (`ytmusicapi` / `innertube` / cipher extractors).

- **Quota:** `10,000` units/day default.
- **Step 1 — `playlistItems.list`:** `1` unit/call, `maxResults=50`, `pageToken`/`nextPageToken`, `part=snippet,contentDetails`.
- **Step 2 — `videos.list`:** `1` unit/call, batch up to `50` comma-separated IDs, `part=contentDetails` → ISO 8601 `contentDetails.duration` (`PT4M13S`).
- **Efficiency:** `2` units per 50 tracks (zero `search.list` calls needed!).
- **No Native ISRC:** Must rely on normalized fuzzy matching (`title`, `artist`, `duration_ms`).
- **Title Noise Stripping:** Strip `(Official Video)`, `[Official Music Video]`, `(Official Audio)`, `(Lyric Video)`, `(Visualizer)`, `(4K)`, `(HD)`, `[MV]`, `(Full Song)`, trailing `| Channel`; strip ` - Topic` (high-confidence Art Track artist signal) / `VEVO`; split `ft.`/`feat.`/`featuring` into artist array; **PRESERVE** `(Remix)`, `(Acoustic)`, `(Live)`, `(Radio Edit)`, `(Extended Mix)`, `(Slowed)`, `(Reverb)`, `(Lo-Fi)`, `(Instrumental)`, `(Unplugged)`, `(Remastered YYYY)`, `(Clean)`/`(Explicit)`, and `(From "...")`.

---

## 3. Apple Music API (`https://api.music.apple.com/v1`)

- **Auth:** Developer Token (`Authorization: Bearer <ES256 JWT>`, `kid`, `iss`, `iat`, `exp` max `15,777,000s` / 6 months) + `Music-User-Token` for user library playlists.
  - Source: https://developer.apple.com/documentation/applemusicapi/generate-developer-tokens
- **Catalog Playlist:** `GET /v1/catalog/{storefront}/playlists/{id}?include=tracks&limit[tracks]=100`
  - Source: https://developer.apple.com/documentation/applemusicapi/get-a-catalog-playlist
- **User Library Playlist:** `GET /v1/me/library/playlists/{id}/tracks?include=catalog`
  - Source: https://developer.apple.com/documentation/applemusicapi/get-all-library-playlist-tracks
- **Key Fields:** `attributes.isrc` (native ISO 3901), `attributes.durationInMillis`, `attributes.name`, `attributes.artistName`, `attributes.albumName`, `attributes.contentRating` (`"clean"` | `"explicit"`).
  - Source: https://developer.apple.com/documentation/applemusicapi/songs/attributes
- **ISRC Lookup:** `GET /v1/catalog/{storefront}/songs?filter[isrc]={code1},{code2}` (max 25 ISRCs/request).

---

## 4. Portable File / Export Formats

| Format | Key Structure / Notes |
| :--- | :--- |
| **Exportify CSV** (`github.com/watsonbox/exportify`) | 19 cols incl. `Track Name`, `Artist Name(s)` (**semicolon-delimited**), `Album Name`, `Track Duration (ms)`, `Explicit?`, `ISRC`, `Track URI`. Handle UTF-8 BOM + RFC 4180 quotes. |
| **Soundiiz CSV / JSON** (`soundiiz.com`) | `title,artist,album,isrc,platform,trackId,duration,addedDate,addedBy,url` (`,`, `;`, tab, `|` delimiters). Detect seconds vs. ms heuristically. |
| **TuneMyMusic CSV** (`tunemymusic.com`) | `track_name,artist_name,album_name,duration` (often lacks ISRC). |
| **Apple Music / iTunes `.xml`** | XML plist with `Persistent ID`, `Name`, `Artist`, `Album`, `Total Time` (**ms**), `Explicit`. **Security:** disable XXE / external entities. |
| **`.m3u` / `.m3u8` (RFC 8216)** | `#EXTM3U`, `#EXTINF:<duration_sec>,<Artist - Title>`. Source: https://www.rfc-editor.org/rfc/rfc8216 |

---

## 5. ISO 3901:2019 (ISRC) Standard & Matching Caveats

- Administered by **IFPI** (https://isrc.ifpi.org).
- **Canonical unhyphenated regex:** `^[A-Z]{2}[A-Z0-9]{3}\d{2}\d{5}$` (display hyphenated: `^[A-Z]{2}-[A-Z0-9]{3}-\d{2}-\d{5}$`).
- **Remasters / Re-issues:** Unchanged re-issues & purely technical remasters keep the original ISRC; creative remasters get new ISRCs (real-world catalogs vary — always keep fuzzy fallback).
- **Distinct Recordings (NEVER silently merge):** Remixes, Radio Edits, Extended Mixes, Acoustic, Live, Instrumental, Clean vs. Explicit each carry separate ISRCs. Reject silent merging when `|Δduration| > 5s` or version/explicit qualifiers conflict.

---

## 6. Legal & Compliance Guardrails

- **Permitted:** User-initiated *metadata* transfer via official OAuth APIs (Spotify Developer Policy explicitly carves out transferring *"the metadata of the user's own playlists to another service"*) and user-uploaded CSV/JSON/XML/M3U8 exports (**GDPR Article 20**).
- **YouTube 30-Day Rule (§ III.E):** Non-authorized cached API data max 30 days; authorized data refreshed every 30 days and purged promptly on revocation/deletion.
- **Strictly Prohibited:** Audio/stream downloading, caching, ripping, separating audio from video, bypassing ciphers/DRM (`DMCA 17 U.S.C. § 1201`), and training AI/ML/LLM models on third-party provider API payloads.
