/*
 * relay-server.js —— GixRadar 中转 / 录制(按对局切分) / 回放 server
 * ---------------------------------------------------------------
 * 架构:
 *   数据端(mock-host 或真实读内存主机) --WS--> [本中转 server] --WS--> GixRadar 后端(:8888) --> 浏览器雷达
 *                                                    └──> 按“一局”切分录制 recordings/rec-<时间>-<地图>-m<N>.jsonl
 *
 * 透明中间人:对数据端伪装成后端、对后端伪装成数据端,双向原样转发(握手/PIN/数据全透传);
 *            录制只在旁路进行,并【按对局切分】。
 *
 * 【一局】的判定(基于每帧的 mapData = data[0]):
 *   - 一局 = mapData[0]===2(在游戏中) 且 mapData[1] 是真实对局地图 的连续帧;
 *   - 进入对局 -> 新开文件;换图 / 离开对局(回大厅/菜单/status≠2)-> 收尾当前文件;
 *   - 大厅/菜单/加载/结算/读图失败(名字含 lobby/menu/frontend/loading/result/fail)与非游戏中帧不算对局;
 *   - 开新局要求该帧“有玩家”,避免在结算/过渡空态(数据端会报 map=fail)误开出空壳文件;
 *   - 防抖:离开在 endgrace(默认2000ms)内又回到同一张图 = 同一局(容忍读内存瞬时抖动);
 *   - 过短保护:录到不足 minframes(默认20)帧的“局”判为毛刺,收尾时自动删除。
 *
 * 用法:
 *   ① 中转+按局录制(默认):
 *       node relay-server.js listen=9999 backend=127.0.0.1:8888 out=recordings [endgrace=2000] [minframes=20]
 *       # 数据端连中转:  node mock-host.js port=9999
 *   ② 回放某一局:
 *       node relay-server.js replay=recordings/rec-XXXX.jsonl backend=127.0.0.1:8888 pin=8888 [speed=1] [loop=true]
 *
 * 每个对局文件(JSONL):
 *   {"type":"meta","match":N,"map":"Baltic_Main","peer":"10.11.12.198","startedISO":"..."}
 *   {"t":0,   "type":"frame","data":[mapData, players, vehicles, items, packages]}   // t=相对本局开始的毫秒
 *   {"t":48,  "type":"frame","data":[...]}
 *   {"type":"end","match":N,"map":"...","frames":1234,"durationSec":88.5,"reason":"left-game"}
 */

const WebSocket = require('ws');
const { WebSocketServer } = require('ws');
const pako = require('pako');
const fs = require('fs');
const path = require('path');

// ---------- 参数 ----------
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const i = a.indexOf('=');
    return i === -1 ? [a, 'true'] : [a.slice(0, i), a.slice(i + 1)];
  })
);
const LISTEN = parseInt(args.listen || '9999', 10);
const [BE_HOST, BE_PORT] = (args.backend || '127.0.0.1:8888').split(':');
const OUT = args.out || 'recordings';
const END_GRACE_MS = parseInt(args.endgrace || '2000', 10); // 离开对局多久后收尾
const MIN_FRAMES = parseInt(args.minframes || '20', 10);    // 少于此帧数的“局”当毛刺删除

// ---------- 工具 ----------
function tsStamp(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
function shortText(data, isBinary) {
  if (isBinary) return null;
  const s = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
  return /^[\x09\x0A\x0D\x20-\x7E]{1,60}$/.test(s) ? s : null;
}
function tryInflateJson(buf) {
  try { return JSON.parse(pako.inflate(new Uint8Array(buf), { to: 'string' })); }
  catch (_) { return undefined; }
}
// 该帧属于哪一局的地图?非对局帧返回 null
// 排除:非游戏中、空地图名、以及大厅/菜单/加载/结算/读图失败(数据端会报 "fail")等过渡态
const NON_MATCH_MAP = /lobby|menu|frontend|loading|result|fail/i;
function matchMapOf(frame) {
  if (!Array.isArray(frame) || !Array.isArray(frame[0])) return null;
  const md = frame[0];
  if (md[0] !== 2) return null;                 // 不在游戏中
  const map = md[1];
  if (typeof map !== 'string' || !map) return null;
  if (NON_MATCH_MAP.test(map)) return null;     // 大厅/菜单/fail 等不算对局
  return map;
}
function safeName(s) { return String(s).replace(/[^A-Za-z0-9_.-]/g, '_'); }

// =====================================================================
// 模式 ①：中转 + 按对局录制
// =====================================================================
function startRelay() {
  fs.mkdirSync(OUT, { recursive: true });
  const wss = new WebSocketServer({ port: LISTEN });
  const activeRecorders = new Set(); // 供 Ctrl+C 时统一收尾
  let matchSeq = 0;

  wss.on('listening', () =>
    console.log(`[relay] 监听 ws://0.0.0.0:${LISTEN}  ->  后端 ws://${BE_HOST}:${BE_PORT}   按对局录制到: ${OUT}/  (endgrace=${END_GRACE_MS}ms, minframes=${MIN_FRAMES})`)
  );
  wss.on('error', (e) => console.error('[relay] 监听失败:', e.message));

  let connSeq = 0;
  wss.on('connection', (up, req) => {
    const connId = ++connSeq;
    const peer = (req.socket.remoteAddress || '').replace('::ffff:', '');
    console.log(`[relay] #${connId} 数据端接入 ${peer}`);

    // ---- 该连接的“按对局录制器” ----
    let cur = null; // { map, stream, path, frames, startWall, lastGameWall, matchNo }
    const openMatch = (map) => {
      matchSeq += 1;
      const startWall = Date.now();
      const file = path.join(OUT, `rec-${tsStamp(startWall)}-${safeName(map)}-m${matchSeq}.jsonl`);
      const stream = fs.createWriteStream(file, { flags: 'a' });
      stream.write(JSON.stringify({
        type: 'meta', match: matchSeq, map, peer, conn: connId,
        backend: `${BE_HOST}:${BE_PORT}`, startedAt: startWall, startedISO: new Date(startWall).toISOString(),
      }) + '\n');
      cur = { map, stream, path: file, frames: 0, startWall, lastGameWall: startWall, matchNo: matchSeq };
      console.log(`[relay] #${connId} ▶ 开始第 ${matchSeq} 局: ${map}  -> ${file}`);
    };
    const closeMatch = (reason) => {
      if (!cur) return;
      const c = cur; cur = null;
      const durationSec = Number(((Date.now() - c.startWall) / 1000).toFixed(1));
      c.stream.write(JSON.stringify({
        type: 'end', match: c.matchNo, map: c.map, frames: c.frames, durationSec, reason, endedAt: Date.now(),
      }) + '\n');
      if (c.frames < MIN_FRAMES) {
        // 过短 = 毛刺,删除
        c.stream.end(() => { try { fs.unlinkSync(c.path); } catch (_) {} });
        console.log(`[relay] #${connId} ✗ 丢弃过短对局(${c.frames}帧, ${reason})`);
      } else {
        c.stream.end();
        console.log(`[relay] #${connId} ■ 结束第 ${c.matchNo} 局: ${c.map} 帧=${c.frames} 时长=${durationSec}s (${reason})  -> ${c.path}`);
      }
      return c.stream; // 供 SIGINT 等待落盘完成
    };
    const recorder = { finalize: (reason) => closeMatch(reason) };
    activeRecorders.add(recorder);

    // 旁路录制:只处理“游戏帧”,按局切分
    const writeFrame = (frame) => {
      cur.stream.write(JSON.stringify({ t: Date.now() - cur.startWall, type: 'frame', data: frame }) + '\n');
      cur.frames += 1;
      cur.lastGameWall = Date.now();
    };
    const feed = (data) => {
      const frame = tryInflateJson(data);
      if (frame === undefined) return; // 握手文本(PIN 等),不录
      const map = matchMapOf(frame);
      const hasPlayers = Array.isArray(frame[1]) && frame[1].length > 0;
      const now = Date.now();

      // ① 继续当前局(同一张图):即使某帧玩家为空也照写,保持连续
      if (cur && map === cur.map) { writeFrame(frame); return; }
      // ② 开新局 / 换图:必须是真实地图且该帧“有玩家”(挡掉 fail/空过渡态误开局)
      if (map && hasPlayers) {
        if (cur) closeMatch('map-change');
        openMatch(map);
        writeFrame(frame);
        return;
      }
      // ③ 非对局帧(大厅/菜单/fail/空过渡):当前局静默超过 grace 则收尾
      if (cur && now - cur.lastGameWall > END_GRACE_MS) closeMatch('left-game');
    };

    // ---- 透明转发 ----
    const backend = new WebSocket(`ws://${BE_HOST}:${BE_PORT}`);
    const preOpenQueue = [];
    let done = false;

    up.on('message', (data, isBinary) => {
      feed(data);
      if (backend.readyState === WebSocket.OPEN) backend.send(data, { binary: isBinary });
      else preOpenQueue.push([data, isBinary]);
    });
    backend.on('open', () => {
      while (preOpenQueue.length) { const [d, b] = preOpenQueue.shift(); backend.send(d, { binary: b }); }
    });
    backend.on('message', (data, isBinary) => {
      if (up.readyState === WebSocket.OPEN) up.send(data, { binary: isBinary });
      const s = shortText(data, isBinary);
      if (s) console.log(`[relay] #${connId} 后端->数据端: ${s}`);
    });

    const finish = (why) => {
      if (done) return; done = true;
      closeMatch(why || 'disconnect');
      activeRecorders.delete(recorder);
      try { up.close(); } catch (_) {}
      try { backend.close(); } catch (_) {}
      console.log(`[relay] #${connId} 连接结束(${why})`);
    };
    up.on('close', () => finish('数据端断开'));
    backend.on('close', () => finish('后端断开'));
    up.on('error', (e) => { console.error(`[relay] #${connId} 数据端错误: ${e.message}`); finish('数据端错误'); });
    backend.on('error', (e) => { console.error(`[relay] #${connId} 后端连接错误: ${e.message}`); finish('后端连接错误'); });
  });

  process.on('SIGINT', () => {
    console.log('\n[relay] 收到退出信号,收尾所有进行中的对局...');
    const streams = [];
    for (const r of activeRecorders) {
      const s = r.finalize('shutdown');
      if (s) streams.push(s);
    }
    try { wss.close(); } catch (_) {}
    if (!streams.length) { process.exit(0); return; }
    // 等所有录制流真正落盘(写完 end 行)再退出,避免丢尾;1.5s 兜底
    let pending = streams.length;
    const done = () => { if (--pending <= 0) process.exit(0); };
    streams.forEach((s) => s.on('finish', done));
    setTimeout(() => process.exit(0), 1500);
  });
}

// =====================================================================
// 模式 ②：回放某一局到后端
// =====================================================================
function startReplay(file) {
  const pin = args.pin || '8888';
  const speed = Math.max(0.1, parseFloat(args.speed || '1'));
  const loop = String(args.loop || 'false') === 'true';

  const frames = fs.readFileSync(file, 'utf8')
    .split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
    .filter((x) => x.type === 'frame');
  if (!frames.length) { console.error('[replay] 该文件没有可回放的游戏帧'); process.exit(1); }
  console.log(`[replay] 载入 ${file}: ${frames.length} 帧  ->  后端 ws://${BE_HOST}:${BE_PORT}  (speed=${speed}, loop=${loop})`);

  const connect = () => {
    const ws = new WebSocket(`ws://${BE_HOST}:${BE_PORT}`);
    ws.on('open', () => ws.send(`PIN:${pin}`));
    ws.on('message', (buf) => {
      const s = buf.toString();
      if (s === 'PIN:OK') { console.log('[replay] PIN 通过，开始回放'); play(ws); }
      else if (s === 'PIN:ERROR') { console.error('[replay] PIN 错误'); ws.close(); }
    });
    ws.on('close', () => { if (loop) setTimeout(connect, 800); else process.exit(0); });
    ws.on('error', (e) => console.error('[replay] 错误:', e.message));
  };
  const play = (ws) => {
    // 按录制时间轴用墙钟对齐的“追赶式”调度:不再用逐帧 setTimeout(帧间隔)累积漂移,
    // 而是每次把“已到点”的帧补发出去(通常1帧,落后时几帧),使平均帧率贴合原始录制。
    const startWall = Date.now();
    const t0 = frames[0].t;
    let i = 0;
    const tick = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const elapsedRec = (Date.now() - startWall) * speed; // 录制时间轴上已过去的毫秒
      let burst = 0;
      while (i < frames.length && frames[i].t - t0 <= elapsedRec) {
        ws.send(pako.deflate(JSON.stringify(frames[i].data)));
        i++;
        if (++burst >= 8) break; // 防极端卡顿后一次性猛发,余量下个 tick 继续补
      }
      if (i >= frames.length) { console.log('[replay] 回放完成'); ws.close(); return; }
      const nextDelay = Math.max(0, (frames[i].t - t0) / speed - (Date.now() - startWall));
      setTimeout(tick, nextDelay);
    };
    tick();
  };
  connect();
}

// ---------- 分发 ----------
if (args.replay && args.replay !== 'true') startReplay(args.replay);
else startRelay();
