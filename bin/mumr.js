#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  DEDUPE_MODE,
  MoodySdkResolver,
  MumrEngine,
  PortableFileAdapter,
  formatIsrc,
  normalizeTrack,
} from '../src/index.js';

function parseArgs(argv) {
  const cmd = argv[0] || 'help';
  const flags = {};
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    }
  }
  return { cmd, flags };
}

function printHelp() {
  process.stdout.write(`Moody Universal Music Resolver (MUMR) CLI

Usage:
  mumr inspect --file <path> [--format auto|csv|json|xml|m3u8]
  mumr normalize --title <text> [--artist <text>] [--isrc <code>] [--duration <val>]
  mumr migrate --file <path> [--out <report.json>] [--dedupe CANONICAL_ID|ISRC_OR_FINGERPRINT|NONE] [--dry-run] [--api-url <url>] [--api-key <key>]
`);
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === 'normalize') {
    if (!flags.title) {
      process.stderr.write('Error: --title is required.\n');
      process.exitCode = 1;
      return;
    }
    const normalized = normalizeTrack({
      title: String(flags.title),
      artists: flags.artist ? [String(flags.artist)] : [],
      isrc: flags.isrc ? String(flags.isrc) : null,
      duration: flags.duration ?? null,
    });
    process.stdout.write(
      `${JSON.stringify({ ...normalized, formattedIsrc: formatIsrc(normalized.isrc) }, null, 2)}\n`
    );
    return;
  }

  if (cmd === 'inspect') {
    if (!flags.file) {
      process.stderr.write('Error: --file is required.\n');
      process.exitCode = 1;
      return;
    }
    const absPath = path.resolve(String(flags.file));
    const content = fs.readFileSync(absPath, 'utf8');
    const adapter = new PortableFileAdapter();
    const playlist = await adapter.fetchPlaylist(content, {
      format: flags.format ? String(flags.format) : 'auto',
      filename: absPath,
    });
    const normalized = playlist.tracks.map((t, i) => normalizeTrack(t, i));
    process.stdout.write(
      `${JSON.stringify(
        {
          title: playlist.title,
          sourceProvider: playlist.sourceProvider,
          count: normalized.length,
          diagnostics: playlist.diagnostics,
          tracks: normalized,
        },
        null,
        2
      )}\n`
    );
    return;
  }

  if (cmd === 'migrate') {
    if (!flags.file) {
      process.stderr.write('Error: --file is required.\n');
      process.exitCode = 1;
      return;
    }
    const absPath = path.resolve(String(flags.file));
    const content = fs.readFileSync(absPath, 'utf8');
    const apiKey = process.env.MOODY_API_KEY || (flags['api-key'] ? String(flags['api-key']) : '');
    if (flags['api-key'] && !process.env.MOODY_API_KEY) {
      process.stderr.write('Warning: prefer MOODY_API_KEY env var over --api-key to avoid shell history exposure.\n');
    }
    const dryRun = Boolean(flags['dry-run']) || !apiKey;
    const resolver =
      !dryRun && apiKey
        ? new MoodySdkResolver({
            baseUrl: flags['api-url'] ? String(flags['api-url']) : 'https://api.moodymusic.xyz/api/v1',
            apiKey,
          })
        : null;

    const engine = new MumrEngine({
      ingestAdapters: [new PortableFileAdapter()],
      catalogResolver: resolver,
      dedupeMode: flags.dedupe ? String(flags.dedupe) : DEDUPE_MODE.CANONICAL_ID,
      debug: Boolean(flags.debug),
    });
    const report = await engine.migratePlaylist({
      source: 'file',
      input: { content, filename: absPath },
      dryRun,
      useEnricher: false,
    });

    const json = `${JSON.stringify(report, null, 2)}\n`;
    if (flags.out) {
      fs.writeFileSync(path.resolve(String(flags.out)), json, 'utf8');
      process.stderr.write(`Wrote migration report to ${path.resolve(String(flags.out))}\n`);
    } else {
      process.stdout.write(json);
    }
    return;
  }

  process.stderr.write(`Unknown command: ${cmd}\n`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  process.stderr.write(`MUMR Error [${err?.code || 'ERR'}]: ${err?.message || err}\n`);
  process.exitCode = 1;
});
