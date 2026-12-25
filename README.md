# `@moodymusic/universal-resolver` — Moody Universal Music Resolver (MUMR)

Zero-dependency, provider-agnostic **Cross-Platform Playlist Import & Metadata Resolution** engine for **MOODY MUSIC**.

- **Zero audio files stored or streamed** — strictly metadata normalization, ISO 3901 ISRC matching, confidence-scored fuzzy resolution, canonical MOODY track mapping, deduplication, and order-preserving playlist reconstruction.
- **Zero unlicensed scrapers** — uses official APIs (`Spotify /playlists/{id}/items`, `YouTube Data API v3`, `Apple Music API`), free zero-key public metadata (`MusicBrainz`, `iTunes Search`, `Deezer public metadata`, optional MIT `linkpeek` URL preview injection), and portable user exports (`Exportify`/`Soundiiz`/`TuneMyMusic` CSV, JSON, XXE-safe Apple XML plist, RFC 8216 M3U/M3U8).
- **YouTube § III.E compliance** — stamps a 30-day `expiresAt` TTL on YouTube-sourced metadata.

## 8-Stage Pipeline

1. **Playlist Ingestion** (`SpotifyAdapter`, `YouTubeDataAdapter`, `AppleMusicAdapter`, `PublicUrlAdapter`, `PortableFileAdapter`)
2. **Metadata Extraction** (unified `RawTrack` contract; missing fields remain `null`)
3. **Metadata Normalization** (ISO 3901 ISRC, YouTube noise stripping, preserved edition qualifiers, Hinglish phonetic folding)
4. **ISRC-Based Matching** (Tier 1 exact match + duration & explicit/clean sanity guard)
5. **Fuzzy Metadata Matching** (Tier 2 weighted Title `0.45` + Artist `0.30` + Duration `0.15` + Album `0.10`, qualifier conflict penalty)
6. **Canonical Track Mapping** (universal MOODY `canonicalTrackId` + provenance diagnostics)
7. **Audio Source Resolution** (`MoodySdkResolver` strictly against MOODY's licensed catalog)
8. **Playlist Reconstruction & Deduplication** (`CANONICAL_ID`, `ISRC_OR_FINGERPRINT`, or `NONE`, preserving first-occurrence order)

## Quick Start

```js
import { MumrEngine, PortableFileAdapter, InMemoryResolver } from '@moodymusic/universal-resolver';

const engine = new MumrEngine({
  ingestAdapters: [new PortableFileAdapter()],
  catalogResolver: new InMemoryResolver([
    { id: 'moody_trk_1', title: 'Apna Bana Le', artists: ['Arijit Singh'], durationSec: 261, isrc: 'INS182200123' },
  ]),
  dedupeMode: 'CANONICAL_ID',
});

const report = await engine.migratePlaylist({
  source: 'file',
  input: { filename: 'export.csv', content: csvText },
  dryRun: true,
});
console.log(report.stats);
```

## CLI

```bash
node bin/mumr.js inspect --file tests/fixtures/sample_exportify.csv
node bin/mumr.js normalize --title "Kesariya (Official Video) | Arijit Singh" --isrc "IN-S18-22-00123"
node bin/mumr.js migrate --file tests/fixtures/sample_exportify.csv --dry-run
```

## Testing

```bash
npm test
```

## License

[MIT](LICENSE)
