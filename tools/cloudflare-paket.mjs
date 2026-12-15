// Cloudflare yayın paketi: git'teki site dosyalarını dist/<onEk>/ altına kopyalar (wrangler.jsonc → build.command çağırır).
// Neden: Kesit uygulamaları tek adreste (kesit.ysfdurak.com) durur, çünkü ilerleme özetini ve depo vakası verisini tarayıcıda
// ortak kullanırlar. Cloudflare bir yola bağlı Worker'da dosyaları tam yoluyla arar; bu yüzden /sql/ öneki klasör olarak kurulur.
// Yerelde deneme: node tools/cloudflare-paket.mjs && npx wrangler dev
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const { onEk, disari } = JSON.parse(readFileSync('cloudflare-paket.json', 'utf8'));
const SINIR = 25 * 1024 * 1024; // Cloudflare tek dosya sınırı
const haric = (f) => ['cloudflare-paket.json', 'wrangler.jsonc', '_headers', '_redirects', '.gitignore', '.nojekyll', ...disari]
  .some((d) => f === d || (d.endsWith('/') && f.startsWith(d)));

rmSync('dist', { recursive: true, force: true });
const dosyalar = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64e6 }).split('\0')
  .filter((f) => f && !haric(f) && existsSync(f));
for (const f of dosyalar) {
  if (statSync(f).size > SINIR) throw new Error(`${f} 25 MB sınırını aşıyor; Cloudflare kabul etmez.`);
  const hedef = join('dist', onEk, f);
  mkdirSync(dirname(hedef), { recursive: true });
  cpSync(f, hedef);
}
for (const f of ['_headers', '_redirects']) if (existsSync(f)) cpSync(f, join('dist', f));
if (!existsSync(join('dist', onEk, 'index.html'))) throw new Error('Pakette index.html yok.');
console.log(`dist/${onEk}: ${dosyalar.length} dosya`);
