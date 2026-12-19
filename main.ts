// Saltline Post hand-in program (Node 22+, standard library only).
// Copies the static browser game in game/ and the screenshots in screenshots/
// beside this file into the output directory, then writes dossier.json with the
// vendored make.fun library so the judge reads exactly what was built here.
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps mirror the scorer: dossier text budget, at most four screenshots of
// 256 KiB each, and the game tree limits that share the output entry budget.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntryIntoOutput(): void {
  mkdirSync(outputDir, { recursive: true });
  cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
  mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
  if (existsSync(join(repoRoot, 'screenshots'))) {
    cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
  }
}

function writeDossierOrReportRefusal(): void {
  try {
    writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
    const shotCount = readdirSync(join(outputDir, 'screenshots')).filter(name => !name.startsWith('.')).length;
    console.log('Saltline Post: game, ' + shotCount + ' screenshots and dossier.json written to ' + outputDir);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error('Saltline Post: dossier refused: ' + err.message);
    process.exitCode = 1;
  }
}

copyEntryIntoOutput();
writeDossierOrReportRefusal();
