# Moody Universal Music Resolver (`@moodymusic/universal-resolver`)

> **Release-only repository** — this repository distributes the packaged `@moodymusic/universal-resolver` npm release artifact (**no raw source code tree stored here**).

## Install

```bash
npm install @moodymusic/universal-resolver
```

Or download the release tarball directly from [GitHub Releases](https://github.com/moodymusic-labs/moody-universal-resolver/releases/latest):

```bash
npm install https://github.com/moodymusic-labs/moody-universal-resolver/releases/download/v1.0.0/moodymusic-universal-resolver-1.0.0.tgz
```

## Highlights

- **Zero dependencies** (pure ESM Node `>=18` + complete TypeScript `index.d.ts`).
- **8-Stage Cross-Platform Pipeline:** Playlist Ingestion (`Spotify /playlists/{id}/items`, `YouTube Data API v3`, `Apple Music API`, zero-key `PublicUrlAdapter`, and portable CSV/JSON/XML plist/M3U8 exports), Metadata Normalization (ISO 3901 ISRC + Hinglish phonetics + preserved edition qualifiers), 2-Tier Matching, Canonical MOODY Mapping, Order-Preserving Deduplication, and CLI (`mumr`).
- **Zero audio storage & zero unlicensed scrapers.**

## License

[MIT](LICENSE)
