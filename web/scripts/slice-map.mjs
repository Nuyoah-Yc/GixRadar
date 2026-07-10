/*
 * slice-map.mjs —— 把整张地图大图切成 N×N 切片(行主序),供 MapTiles 拼接
 * 大图来源:https://github.com/pubg/api-assets 的 Assets/Maps(低/高分辨率均可)。
 *
 * 用法:
 *   npm run slice:map -- img=<大图路径> key=<地图键,如 Baltic_Main> [n=8] [quality=80] [out=<输出目录>]
 *
 *   n 不填时按 mapConfig 的地图尺寸首位数字推断(816000→8, 408000→4 …);
 *   out 不填时输出到 public/static/media,并自动重新生成 mediaManifest.js、
 *   删除该地图键的旧切片(hash 变了,旧文件不删会残留)。
 *
 * 切片命名:<地图键>_NN.<内容md5前20位>.jpg,NN 从 01 开始,行主序 —— 与 MapTiles 的取图规则一致。
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readdirSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PUBG_MAP_SIZE } from '../src/mapConfig.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mediaDir = path.resolve(here, '../public/static/media');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const IMG = args.img;
const KEY = args.key;
const QUALITY = parseInt(args.quality || '80', 10);
const OUT = args.out ? path.resolve(args.out) : mediaDir;

if (!IMG || !KEY) {
  console.error('用法: npm run slice:map -- img=<大图路径> key=<地图键> [n=8] [quality=80] [out=<目录>]');
  process.exit(1);
}
const dim = PUBG_MAP_SIZE[KEY];
const N = parseInt(args.n || (dim ? String(dim)[0] : ''), 10);
if (!N) {
  console.error(`地图键 ${KEY} 不在 mapConfig 的 PUBG_MAP_SIZE 里,请先补表,或显式传 n=<分块数>`);
  process.exit(1);
}

const meta = await sharp(IMG).metadata();
const side = Math.min(meta.width, meta.height);
const square = N * Math.floor(side / N); // 取 N 的整数倍边长,保证均分
const tile = square / N;
console.log(`${KEY}: ${meta.width}×${meta.height} → ${square}×${square},切 ${N}×${N},每片 ${tile}px`);

const base = await sharp(IMG).resize(square, square, { fit: 'cover' }).toBuffer();
mkdirSync(OUT, { recursive: true });

// 清掉该地图键的旧切片(仅默认媒体目录;自定义 out 目录不动别人的文件)
if (OUT === mediaDir) {
  const old = readdirSync(OUT).filter((f) => new RegExp(`^${KEY}_\\d{2}\\.`).test(f));
  old.forEach((f) => unlinkSync(path.join(OUT, f)));
  if (old.length) console.log(`已删除旧切片 ${old.length} 张`);
}

for (let i = 0; i < N * N; i++) {
  const nn = String(i + 1).padStart(2, '0');
  const buf = await sharp(base)
    .extract({ left: (i % N) * tile, top: Math.floor(i / N) * tile, width: tile, height: tile })
    .jpeg({ quality: QUALITY })
    .toBuffer();
  const hash = createHash('md5').update(buf).digest('hex').slice(0, 20);
  writeFileSync(path.join(OUT, `${KEY}_${nn}.${hash}.jpg`), buf);
}
console.log(`已生成 ${N * N} 张切片 → ${OUT}`);

if (OUT === mediaDir) {
  await import('./gen-media-manifest.mjs'); // 顺手重建 manifest
}
