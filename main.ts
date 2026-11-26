// main.ts — the hand-in program for the Skyway Flight entry.
//
// It gathers the two directories that make up the entry — the playable
// game under game/ and the screenshots under screenshots/ — into the
// output directory, then writes the dossier that describes them, using
// the kit's library in vendor/makefun-game.ts.
//
// The output directory is /output inside the grader. Anywhere else, the
// MAKEFUN_OUTPUT_DIR environment variable stands in for it. The program
// only ever writes the output directory: the repository beside this file
// is read, never changed. Running it twice writes the same bytes twice.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The dossier caps the bounty sets for this entry: the text budget, the
// screenshot count and size, and the game's file and byte budgets.
const DOSSIER_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function main() {
  const repoRoot = dirname(fileURLToPath(import.meta.url));
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

  const gameDir = join(repoRoot, 'game');
  const shotsDir = join(repoRoot, 'screenshots');
  if (!existsSync(gameDir)) throw new Error('game/ is missing from the repository');
  if (!existsSync(shotsDir)) throw new Error('screenshots/ is missing from the repository');

  mkdirSync(outDir, { recursive: true });

  // Clear any earlier copy of the entry so a stale file can never leak
  // into the output, then copy both directories in whole.
  for (const name of ['game', 'screenshots', 'dossier.json']) {
    const target = join(outDir, name);
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  }
  cpSync(gameDir, join(outDir, 'game'), { recursive: true });
  cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true });

  const dossier = buildDossier(outDir, DOSSIER_CAPS);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
}

main();
