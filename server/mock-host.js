/*
 * mock-host.js —— GixRadar 模拟数据端（伪造“读内存主机”）
 * ---------------------------------------------------------------
 * 作用：冒充真实的 PUBG 读内存程序，连上后端(index.js)的 WebSocket，
 *      用 PIN 鉴权后，按协议持续推送“假的”实时对局数据，
 *      让浏览器雷达界面真正动起来，用于联调验证。
 *
 * 协议（对照 service/index.js）：
 *   1) 连接 ws://<host>:<port>，收到 'connection:success'
 *   2) 发送文本 'PIN:<pin>' 鉴权 -> 后端回 'PIN:OK'
 *   3) 之后持续 send( pako.deflate(JSON.stringify(frame)) )
 *      frame = [ mapData, players, vehicles, items, packages ]
 *        mapData  = [2, mapKey, c1x,c1y,c1r, c2x,c2y,c2r, shadowCount, rank]
 *                   (mapData[0]==2 表示“在游戏中”)
 *        players  = [[teamName,userName,x,y,z,aimRAD,dogLevel,teamNumber,
 *                     health,downHealth,isMyTeam,kills,watchs,teamIndex], ...]  (14 个字段, aim 为弧度)
 *        vehicles = [[type,x,y,heading], ...]
 *        items    = [[itemIdKey,x,y], ...]                 (itemIdKey 取自 src/common/itemId.json)
 *        packages = [[x,y,[itemIdKey,...]], ...]           (空投)
 *   坐标系：game 坐标范围 [0, mapDimension]；本文件用 Baltic_Main(艾伦格)=816000。
 *
 * 用法：
 *   node mock-host.js                       # 默认 127.0.0.1:8888 pin=8888
 *   node mock-host.js host=127.0.0.1 port=8888 pin=8888 map=Baltic_Main players=16 hz=20
 */

const WebSocket = require('ws');
const pako = require('pako');

// ---------- 参数 ----------
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.split('=');
    return [k, v];
  })
);
const HOST = args.host || '127.0.0.1';
const PORT = parseInt(args.port || '8888', 10);
const PIN = args.pin || '8888';
const MAP_KEY = args.map || 'Baltic_Main'; // 艾伦格
const N = parseInt(args.players || '16', 10);
const HZ = parseInt(args.hz || '20', 10);

// 地图尺寸表（与前端 mapConfig 一致）
const MAP_DIM = {
  Erangel_Main: 816000, Baltic_Main: 816000, Desert_Main: 816000,
  Savage_Main: 408000, DihorOtok_Main: 816000, Summerland_Main: 204000,
  Range_Main: 204000, Chimera_Main: 306000, Heaven_Main: 102000,
  Tiger_Main: 816000, Kiki_Main: 816000, Neon_Main: 816000,
};
const DIM = MAP_DIM[MAP_KEY] || 816000;
const MARGIN = DIM * 0.1;
const LO = MARGIN, HI = DIM - MARGIN;

// 真实存在的物资键（取自 itemId.json，能被前端映射成图标）
const LOOT_KEYS = [
  'Item_Weapon_HK416_C', 'Item_Weapon_AWM_C', 'Item_Weapon_AK47_C', 'Item_Weapon_Groza_C',
  'Item_Weapon_M24_C', 'Item_Weapon_AUG_C', 'Item_Weapon_QBZ95_C', 'Item_Weapon_M249_C',
  'Item_Armor_C_01_Lv3_C', 'Item_Armor_D_01_Lv2_C',
  'Item_Back_F_02_Lv2_C', 'Item_Back_E_01_Lv1_C',
  'Item_Heal_MedKit_C', 'Item_Heal_FirstAid_C', 'Item_Boost_EnergyDrink_C', 'Item_Boost_PainKiller_C',
  'Item_Attach_Weapon_Upper_Scope6x_C', 'Item_Attach_Weapon_Upper_Holosight_C',
  'Item_Attach_Weapon_Upper_Scope3x_C', 'Item_Attach_Weapon_Muzzle_Compensator_Medium_C',
];
const AIRDROP_KEYS = ['Item_Weapon_AWM_C', 'Item_Armor_C_01_Lv3_C', 'Item_Heal_MedKit_C'];

// 简单可复现的伪随机（不依赖真随机）
let _seed = 1337;
const rnd = () => {
  _seed = (_seed * 1103515245 + 12345) & 0x7fffffff;
  return _seed / 0x7fffffff;
};
const rangeRnd = (lo, hi) => lo + rnd() * (hi - lo);

// ---------- 初始化实体 ----------
const players = Array.from({ length: N }, (_, i) => {
  const team = Math.floor(i / 4);
  return {
    team,
    idx: i,
    x: rangeRnd(LO, HI),
    y: rangeRnd(LO, HI),
    z: rangeRnd(100, 3000),
    ang: rangeRnd(0, Math.PI * 2),
    speed: rangeRnd(150, 420),
    health: 100,
    down: 0,
    kills: (i * 7) % 5,
    watchs: 0,
  };
});

// 固定散布的地面物资
const loot = Array.from({ length: 40 }, () => ({
  key: LOOT_KEYS[Math.floor(rnd() * LOOT_KEYS.length)],
  x: rangeRnd(LO, HI),
  y: rangeRnd(LO, HI),
}));

// 载具
const vehicles = Array.from({ length: 4 }, (_, i) => ({
  type: ['Dacia', 'BP_Motorbike_C', 'Boat_PG117_C', 'Buggy'][i % 4],
  x: rangeRnd(LO, HI),
  y: rangeRnd(LO, HI),
  ang: rangeRnd(0, Math.PI * 2),
  speed: rangeRnd(300, 800),
}));

// 空投
const airdrop = { x: rangeRnd(LO, HI), y: rangeRnd(LO, HI) };

// 蓝圈（会缩小）
const zoneStart = { x: DIM / 2, y: DIM / 2, r0: DIM * 0.42 };

const step = (e) => {
  e.ang += rangeRnd(-0.25, 0.25);
  e.x += Math.cos(e.ang) * e.speed;
  e.y += Math.sin(e.ang) * e.speed;
  if (e.x < LO || e.x > HI) { e.ang = Math.PI - e.ang; e.x = Math.max(LO, Math.min(HI, e.x)); }
  if (e.y < LO || e.y > HI) { e.ang = -e.ang; e.y = Math.max(LO, Math.min(HI, e.y)); }
};

let t0 = null;
function buildFrame(now) {
  if (t0 === null) t0 = now;
  const elapsed = (now - t0) / 1000;

  players.forEach(step);
  vehicles.forEach(step);

  // 血量小幅波动 + 偶尔倒地
  players.forEach((p, i) => {
    if (i % 9 === 3) { p.health = 0; p.down = 30 + ((now / 1000 | 0) % 40); }
    else p.health = 60 + Math.round(40 * Math.abs(Math.sin(elapsed / 3 + i)));
  });

  // 缩圈：白圈(当前) + 蓝圈(下一阶段, 更小并偏移)
  const shrink = Math.max(0.12, 1 - (elapsed % 120) / 140);
  const whiteR = zoneStart.r0 * shrink;
  const blueR = whiteR * 0.62;
  const blueX = zoneStart.x + Math.cos(elapsed / 6) * whiteR * 0.25;
  const blueY = zoneStart.y + Math.sin(elapsed / 6) * whiteR * 0.25;

  const alive = players.filter((p) => p.health > 0 || p.down > 0).length;

  const mapData = [
    2,                       // [0] 在游戏中
    MAP_KEY,                 // [1] 地图 key
    Math.round(zoneStart.x), Math.round(zoneStart.y), Math.round(whiteR), // [2..4] 白圈
    Math.round(blueX), Math.round(blueY), Math.round(blueR),              // [5..7] 蓝圈
    0,                       // [8] shadowCount(观战)
    String(alive),           // [9] rank(存活数)
  ];

  const playerData = players.map((p) => [
    `T${p.team + 1}`,        // [0] teamName
    `Player_${p.idx + 1}`,   // [1] userName
    p.x, p.y, p.z,           // [2..4] x,y,z
    p.ang,                   // [5] aim(弧度)
    0,                       // [6] dogLevel
    p.team + 1,              // [7] teamNumber
    p.health,                // [8] health
    p.down,                  // [9] downHealth
    p.team === 0 ? 1 : 0,    // [10] isMyTeam(0队为“我方”)
    p.kills,                 // [11] kills
    p.watchs,                // [12] watchs
    p.idx,                   // [13] teamIndex(全局唯一)
  ]);

  const vehicleData = vehicles.map((v) => [v.type, v.x, v.y, v.ang]);
  const itemData = loot.map((l) => [l.key, l.x, l.y]);
  const packageData = [[airdrop.x, airdrop.y, AIRDROP_KEYS]];

  return [mapData, playerData, vehicleData, itemData, packageData];
}

// ---------- 连接 & 推流 ----------
let ws = null;
let timer = null;
let frames = 0;

function connect() {
  const url = `ws://${HOST}:${PORT}`;
  console.log(`[mock] 连接 ${url} ...`);
  ws = new WebSocket(url);

  ws.on('open', () => {
    console.log('[mock] 已连接，发送 PIN 鉴权');
    ws.send(`PIN:${PIN}`);
  });

  ws.on('message', (buf) => {
    const msg = buf.toString();
    if (msg === 'connection:success') return;
    if (msg === 'PIN:OK') {
      console.log('[mock] PIN 通过，开始推送对局数据');
      startStreaming();
    } else if (msg === 'PIN:ERROR') {
      console.error(`[mock] PIN 错误(pin=${PIN})，请确认与后端一致`);
      ws.close();
    } else if (msg === 'PIN:NOT_INIT') {
      ws.send(`PIN:${PIN}`);
    }
  });

  ws.on('close', () => {
    console.log('[mock] 连接关闭，1 秒后重连');
    stopStreaming();
    setTimeout(connect, 1000);
  });
  ws.on('error', (e) => {
    console.error('[mock] 连接错误:', e.message);
    try { ws.close(); } catch {}
  });
}

function startStreaming() {
  stopStreaming();
  const interval = Math.max(20, Math.round(1000 / HZ));
  let last = Date.now();
  timer = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    const frame = buildFrame(now);
    const payload = pako.deflate(JSON.stringify(frame)); // 与后端 decompressData 对应
    ws.send(payload);
    frames++;
    if (now - last >= 1000) {
      process.stdout.write(
        `\r[mock] 推流中: ${MAP_KEY} 玩家=${players.length} 载具=${vehicles.length} 物资=${loot.length} 帧率≈${frames}fps   `
      );
      frames = 0;
      last = now;
    }
  }, interval);
}

function stopStreaming() {
  if (timer) { clearInterval(timer); timer = null; }
}

process.on('SIGINT', () => { console.log('\n[mock] 退出'); stopStreaming(); try { ws.close(); } catch {}; process.exit(0); });

console.log(`[mock] 配置: host=${HOST} port=${PORT} pin=${PIN} map=${MAP_KEY}(dim=${DIM}) players=${N} hz=${HZ}`);
connect();
