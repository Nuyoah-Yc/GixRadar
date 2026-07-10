/*
 * markers.jsx —— 雷达上除玩家外的各类标记
 * 安全区圈/地图切片/网格/载具/空投/物资/POI。用真实媒体资源(见 mediaManifest)。
 */
import { Group, Circle, Rect, Line, Text, RegularPolygon, Image as KonvaImage } from 'react-konva';
import { gameToPixel } from './mapConfig';
import { useImage } from './useImage';
import media from './mediaManifest';
import POI from './poiData';

// 载具类型编号 -> 名称
const VEHICLE_TYPES = {
  0: '直升机', 1: '紧急呼救器', 2: '飞机', 3: '自行车', 4: '装甲车', 5: '吉普', 6: '皮卡',
  7: '滑翔机', 8: '物资车', 9: '摩托艇', 10: '快艇', 11: '汽艇', 12: '皮卡车', 13: '跑车',
  14: '超跑', 15: '摩托车', 16: '雪地吉普', 17: '皮卡', 18: '公交车', 19: '踏板车', 20: '雪地摩托',
  21: '沙地车', 22: '汽车', 23: '双人跑车', 24: '越野摩托', 25: '全地形摩托车', 26: '货车',
  27: '警车', 28: '食品运输车', 29: 'NEOX BLANC SUV', 30: '迈凯伦', 31: '阿斯顿SUV',
  32: '阿斯顿轿跑', 33: '阿斯顿敞篷', 34: '电动巴士', 35: 'BLANC',
};
// POI 类型 -> 颜色(密室/熊窝/安全门/其它)
const POI_COLORS = { BACKROOM: '#ffcc00', BEAR: '#ff7043', SAFEDOOR: '#4fc3f7', TEST: '#9e9e9e', GOLD: '#ffd700' };

// 安全区 / 蓝圈:游戏坐标里的一个圆,换算到画布。color 白=安全区、blue=下一阶段。
export function ZoneCircle({ circle, pubgMapSize, mapSize, mapScale, color }) {
  return (
    <Circle
      x={gameToPixel(circle.x, pubgMapSize, mapSize)}
      y={gameToPixel(circle.y, pubgMapSize, mapSize)}
      radius={gameToPixel(circle.radius, pubgMapSize, mapSize)}
      stroke={color}
      strokeWidth={2 / mapScale}
      listening={false}
    />
  );
}

// 单张地图切片
function MapTile({ src, x, y, size }) {
  const img = useImage(src);
  if (!img) return null;
  return <KonvaImage image={img} x={x} y={y} width={size} height={size} listening={false} />;
}

// 地图底图:N×N 分块拼接(N = 地图尺寸首位数字,行主序)+ 灰色网格线。
export function MapTiles({ mapName, pubgMapSize, mapSize, mapScale }) {
  const N = parseInt(String(pubgMapSize)[0], 10) || 8; // 8×8 / 4×4 / 3×3 / 2×2 / 1×1
  const tile = mapSize / N;

  const tiles = [];
  for (let i = 0; i < N * N; i++) {
    const nn = String(i + 1).padStart(2, '0');
    const src = media[`${mapName}_${nn}`];
    tiles.push(
      <MapTile key={`tile_${i}`} src={src}
        x={(i % N) * tile} y={Math.floor(i / N) * tile} size={tile} />,
    );
  }

  const sw = 1 / mapScale;
  const grid = [];
  for (let k = 1; k < N; k++) {
    grid.push(<Line key={`h${k}`} points={[0, k * tile, mapSize, k * tile]} stroke="rgb(50,50,50)" strokeWidth={sw} listening={false} />);
    grid.push(<Line key={`v${k}`} points={[k * tile, 0, k * tile, mapSize]} stroke="rgb(50,50,50)" strokeWidth={sw} listening={false} />);
  }

  return <>{tiles}{grid}</>;
}

// 载具:小方块 + 类型名(直升机/吉普/摩托…,来自 VEHICLE_TYPES)。
export function VehicleMarker({ vehicle, pubgMapSize, mapSize, mapScale }) {
  const [type, vx, vy] = vehicle; // [type, x, y, (heading)]
  const g = (Number(localStorage.getItem('VehicleSize') ?? '1') || 1) / mapScale;
  const name = VEHICLE_TYPES[type] ?? '载具';
  const showName = true; // 载具类型名随载具层显示(载具层本身由 Vehicles 开关控制)
  return (
    <Group x={gameToPixel(vx, pubgMapSize, mapSize)} y={gameToPixel(vy, pubgMapSize, mapSize)} scale={{ x: g, y: g }} listening={false}>
      <Rect x={-0.7} y={-0.7} width={1.4} height={1.4} fill="rgba(255,255,255,0.9)" cornerRadius={0.35} />
      {showName && (
        <Text text={name} fontSize={0.85} fill="#9fe6ff" align="center" width={12} x={-6} y={0.9}
          shadowColor="rgb(0,0,0)" shadowBlur={0.15} shadowEnabled />
      )}
    </Group>
  );
}

// 掩体/密室/熊窝/安全门 POI(部分地图有:艾伦格/维寒迪/泰戈/帝斯顿)。
// 静态坐标表见 poiData;受设置项 BackRoom 开关控制。以颜色方块区分类型。
export function PoiMarkers({ mapName, pubgMapSize, mapSize, mapScale }) {
  if ((localStorage.getItem('BackRoom') ?? 'true') === 'false') return null;
  const pts = POI[mapName] || [];
  const r = 1.4 * ((Number(localStorage.getItem('BackRoomSize') ?? '30') || 30) / 30) / mapScale;
  return (
    <>
      {pts.map(([x, y, type], i) => (
        <RegularPolygon key={`poi_${i}`} sides={4} rotation={45}
          x={gameToPixel(x, pubgMapSize, mapSize)} y={gameToPixel(y, pubgMapSize, mapSize)}
          radius={r} fill={POI_COLORS[type] || '#fff'} stroke="rgba(0,0,0,0.5)" strokeWidth={r * 0.15}
          listening={false} />
      ))}
    </>
  );
}

// 空投。packageBox = [x, y, [物品...]]。
export function PackageMarker({ packageBox, pubgMapSize, mapSize, mapScale }) {
  const [x, y] = packageBox;
  const k = (Number(localStorage.getItem('PackageBoxSize') ?? '1') || 1); // 尺寸设置
  const half = (0.9 * k) / mapScale;
  return (
    <Rect
      x={gameToPixel(x, pubgMapSize, mapSize) - half}
      y={gameToPixel(y, pubgMapSize, mapSize) - half}
      width={half * 2}
      height={half * 2}
      fill="rgba(255,80,80,0.95)"
      stroke="#fff"
      strokeWidth={0.15 / mapScale}
      listening={false}
    />
  );
}

// 单个物资图标
function ItemIcon({ src, x, y, size }) {
  const img = useImage(src);
  if (!img) return null;
  return <KonvaImage image={img} x={x - size / 2} y={y - size / 2} width={size} height={size} listening={false} />;
}

// 物资层:data[3] 分组结构 [[名/枚举, [[x,y],...]], ...]。
// 名字能在媒体清单里找到图标则画图标,否则画黄点。真实数据端一般不上报物资(此层多为空)。
export function ItemsLayer({ items, pubgMapSize, mapSize, mapScale }) {
  const out = [];
  const size = (1.6 * (Number(localStorage.getItem('ItemSize') ?? '1') || 1)) / mapScale;
  const dotMode = (localStorage.getItem('ItemDisplayMode') ?? 'icon') === 'dot'; // 圆点模式
  (items || []).forEach((group, gi) => {
    const name = group[0];
    const positions = Array.isArray(group[1]) ? group[1] : [];
    const icon = !dotMode && typeof name === 'string' ? media[name] : null;
    positions.forEach(([x, y], pi) => {
      const px = gameToPixel(x, pubgMapSize, mapSize);
      const py = gameToPixel(y, pubgMapSize, mapSize);
      out.push(
        icon
          ? <ItemIcon key={`it_${gi}_${pi}`} src={icon} x={px} y={py} size={size} />
          : <Circle key={`it_${gi}_${pi}`} x={px} y={py} radius={0.5 / mapScale} fill="rgba(255,235,60,0.9)" listening={false} />,
      );
    });
  });
  return <>{out}</>;
}
