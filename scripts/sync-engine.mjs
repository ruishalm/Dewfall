// Mantém public/engine/ e public/worker/ iguais à engine 3Dish do repo PixelArt.
//
//   npm run engine:check   → compara e sai com erro se algo divergir (não escreve nada)
//   npm run engine:sync    → copia a engine do PixelArt por cima da cópia local
//
// O PixelArt é procurado em PIXELART_DIR ou, por padrão, em ../PixelArt.
// Arquivos só do DewKeeper (LOCAL_FILES) nunca são tocados. Qualquer patch na engine
// deve ir primeiro para o PixelArt; aqui ele seria apagado pelo próximo sync.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIXELART = path.resolve(process.env.PIXELART_DIR || path.join(ROOT, '..', 'PixelArt'));
const LOCAL_FILES = new Set(['99-dewkeeper-bridge.js']);
const STAMP = path.join(ROOT, 'public', 'engine', '.upstream');

const PAIRS = [
  { from: path.join(PIXELART, 'src', 'engine'), to: path.join(ROOT, 'public', 'engine') },
  { from: path.join(PIXELART, 'src', 'worker'), to: path.join(ROOT, 'public', 'worker') }
];

const write = process.argv.includes('--write');
const norm = (buf) => buf.toString('utf8').replace(/\r\n/g, '\n');

if (!fs.existsSync(path.join(PIXELART, 'src', 'engine'))) {
  console.error(`PixelArt não encontrado em ${PIXELART} (defina PIXELART_DIR).`);
  process.exit(2);
}

function upstreamRev() {
  try {
    const git = (...args) => execFileSync('git', ['-C', PIXELART, ...args], { encoding: 'utf8' }).trim();
    const dirty = git('status', '--porcelain', '--', 'src/engine', 'src/worker') !== '';
    return { commit: git('rev-parse', '--short', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), dirty };
  } catch {
    return { commit: 'unknown', branch: 'unknown', dirty: true };
  }
}

const changed = [];
const added = [];
const stale = [];
const local = [];

for (const { from, to } of PAIRS) {
  const upstream = fs.readdirSync(from).filter((f) => f.endsWith('.js'));
  const upstreamSet = new Set(upstream);
  for (const f of upstream) {
    const src = path.join(from, f);
    const dst = path.join(to, f);
    const rel = path.relative(ROOT, dst);
    if (!fs.existsSync(dst)) {
      added.push(rel);
    } else if (norm(fs.readFileSync(src)) !== norm(fs.readFileSync(dst))) {
      changed.push(rel);
    } else {
      continue;
    }
    if (write) {
      fs.mkdirSync(to, { recursive: true });
      fs.copyFileSync(src, dst);
    }
  }
  if (fs.existsSync(to)) {
    for (const f of fs.readdirSync(to).filter((x) => x.endsWith('.js'))) {
      if (upstreamSet.has(f)) continue;
      (LOCAL_FILES.has(f) ? local : stale).push(path.relative(ROOT, path.join(to, f)));
    }
  }
}

const rev = upstreamRev();
const revLabel = `${rev.commit} (${rev.branch}${rev.dirty ? ', com alterações não commitadas' : ''})`;
const list = (title, items) => items.length && console.log(`${title}\n${items.map((x) => `  ${x}`).join('\n')}`);

console.log(`PixelArt: ${PIXELART} @ ${revLabel}`);
list(write ? 'Atualizados:' : 'Diferentes do upstream:', changed);
list(write ? 'Adicionados:' : 'Faltando aqui:', added);
list('Só no DewKeeper (mantidos):', local);
list('Não existem mais no upstream (remova à mão se for o caso):', stale);

if (write) {
  fs.writeFileSync(STAMP, JSON.stringify({ ...rev, syncedAt: new Date().toISOString() }, null, 2) + '\n');
  if (changed.length || added.length) {
    console.log('\nLembre de subir o ?v= dos <script> em index.html para furar o cache.');
  } else {
    console.log('\nNada a copiar: a engine já está igual ao upstream.');
  }
  process.exit(0);
}

if (changed.length || added.length || stale.length) {
  console.log('\nA engine local divergiu. Leve os patches para o PixelArt e rode npm run engine:sync.');
  process.exit(1);
}
console.log('Engine igual ao upstream.');
