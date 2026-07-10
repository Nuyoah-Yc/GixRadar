/*
 * gen-media-manifest.mjs —— 扫描 public/static/media,生成 src/mediaManifest.js
 * 逻辑名 = 文件名去掉「.<hash>.<扩展名>」;不带 hash 的文件只去扩展名。
 * 用法: node scripts/gen-media-manifest.mjs   (npm run build 前会自动执行)
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const mediaDir = path.resolve(here, '../public/static/media');
const outFile = path.resolve(here, '../src/mediaManifest.js');

const HASHED = /^(.+)\.[0-9a-f]{8,32}\.([a-z0-9]+)$/i; // name.hash.ext
const PLAIN = /^(.+)\.([a-z0-9]+)$/i;                  // name.ext

const manifest = {};
const dupes = [];
for (const f of readdirSync(mediaDir).sort()) {
  const m = f.match(HASHED) || f.match(PLAIN);
  if (!m) continue; // 无扩展名的文件跳过
  const name = m[1];
  if (manifest[name]) dupes.push(`  ${name}: ${manifest[name]}  <->  /static/media/${f}`);
  manifest[name] = `/static/media/${f}`;
}

const sorted = Object.fromEntries(
  Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);
const body =
  '// 自动生成:媒体资源 逻辑名 -> 带 hash 的实际路径。由 scripts/gen-media-manifest.mjs 扫描 public/static/media 生成,勿手改。\n' +
  `export default ${JSON.stringify(sorted)};\n`;

// 内容没变就不写盘,避免无谓地改动文件时间戳
const old = existsSync(outFile) ? readFileSync(outFile, 'utf8') : '';
if (old === body) {
  console.log(`mediaManifest.js 无变化(${Object.keys(sorted).length} 项)`);
} else {
  writeFileSync(outFile, body);
  console.log(`mediaManifest.js 已生成:${Object.keys(sorted).length} 项`);
}
if (dupes.length) {
  console.warn(`警告:${dupes.length} 个逻辑名对应多个文件(后者覆盖前者):`);
  dupes.forEach((d) => console.warn(d));
}
