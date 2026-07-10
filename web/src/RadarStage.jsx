/*
 * RadarStage.jsx —— 雷达画布(Konva Stage)
 * 一个可缩放/拖动的 Stage,内含一个 Layer。
 * Layer 里按顺序叠放:地图底图 → 蓝圈 → 白圈 → 载具 → 空投 → 玩家。
 */
import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Stage, Layer } from 'react-konva';
import { getMapSize } from './mapConfig';
import { ZoneCircle, MapTiles, VehicleMarker, PackageMarker, ItemsLayer, PoiMarkers } from './markers';
import PlayerDot from './PlayerDot';

// 解析可能被后端缓存的字段:数组→缓存并返回;'CACHE'→返回上次缓存;其它→空。
function resolveCache(val, ref) {
  if (Array.isArray(val)) { ref.current = val; return val; }
  if (val === 'CACHE') return ref.current;
  return [];
}

export default function RadarStage({ initialWidth, initialHeight }) {
  const mapSize = initialWidth; // 地图渲染成 mapSize×mapSize 的正方形
  const stageRef = useRef(null);

  const [scale, setScale] = useState(Number(localStorage.getItem('StageScale') ?? '1'));
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [twoFinger, setTwoFinger] = useState(false); // 双指时禁用拖动
  const lastDist = useRef(0);                         // 上次双指间距(捏合缩放)
  const scaleRef = useRef(scale);                     // 供居中 effect 读取当前缩放而不进依赖
  scaleRef.current = scale;
  // 载具/物资/空投的客户端缓存:后端为省流量会周期性只发字符串 'CACHE',
  // 此时沿用上一次的完整数据。
  const vehCache = useRef([]);
  const itemCache = useRef([]);
  const pkgCache = useRef([]);

  // 从 redux 取当前帧: { _: [mapData, players, vehicles, items, packages] }
  const store = useSelector((s) => s.data);
  const frame = store?.data?._;

  // 仅在进场/窗口尺寸变化时把地图居中(不含 scale:否则每次缩放都会把视图弹回中心)
  useEffect(() => {
    const s = scaleRef.current;
    setPos({
      x: (initialWidth - mapSize * s) / 2,
      y: (initialHeight - mapSize * s) / 2,
    });
  }, [initialWidth, initialHeight, mapSize]);

  if (!frame) return null;

  const mapData = frame[0] || [];
  const players = Array.isArray(frame[1]) ? frame[1] : [];
  const vehicles = resolveCache(frame[2], vehCache);
  const items = resolveCache(frame[3], itemCache);   // 真实数据端一般不上报地面物资,此层多为空
  const packages = resolveCache(frame[4], pkgCache);

  const mapName = mapData[1];
  const pubgMapSize = getMapSize(mapName);
  if (!pubgMapSize) return null; // 未知地图

  // 白圈(安全区)= mapData[2..4],蓝圈(下一阶段)= mapData[5..7]
  const whiteCircle = { x: mapData[2], y: mapData[3], radius: mapData[4] };
  const blueCircle = { x: mapData[5], y: mapData[6], radius: mapData[7] };

  // 观战/绑定玩家:用于测距。BindID 设置了就优先按玩家名绑定,否则取第一个“我方”。
  const bindId = localStorage.getItem('BindID') || '';
  const cameraPlayer =
    (bindId && players.find((p) => p[1] === bindId)) ||
    players.find((p) => p[10] === 1 || p[10] === true);

  // 图层开关(设置项,默认开);RadarStage 每帧重渲染,改开关下一帧即生效
  const show = (k) => (localStorage.getItem(k) ?? 'true') !== 'false';

  // 滚轮缩放(以指针为中心),缩放范围 [1, 50]
  const onWheel = (e) => {
    e.evt.preventDefault();
    const st = e.target.getStage();
    const old = st.scaleX();
    const next = e.evt.deltaY < 0 ? old * 1.1 : old / 1.1;
    if (next > 50 || next < 1) return;
    const ptr = st.getPointerPosition();
    const mx = (ptr.x - st.x()) / old;
    const my = (ptr.y - st.y()) / old;
    setScale(next);
    localStorage.setItem('StageScale', String(next));
    setPos({ x: -(mx - ptr.x / next) * next, y: -(my - ptr.y / next) * next });
  };

  // 双指捏合缩放(以两指中点为中心) + 缩放范围 [1, 50]
  const onTouchMove = (e) => {
    const t1 = e.evt.touches[0];
    const t2 = e.evt.touches[1];
    if (!t1 || !t2) return;
    e.evt.preventDefault();
    setTwoFinger(true);
    const st = e.target.getStage();
    const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    if (lastDist.current) {
      const old = st.scaleX();
      const next = Math.max(1, Math.min(50, old * (dist / lastDist.current)));
      const center = { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
      const box = st.container().getBoundingClientRect();
      const rel = { x: (center.x - box.left - st.x()) / old, y: (center.y - box.top - st.y()) / old };
      setScale(next);
      localStorage.setItem('StageScale', String(next));
      setPos({ x: center.x - box.left - rel.x * next, y: center.y - box.top - rel.y * next });
    }
    lastDist.current = dist;
  };
  const onTouchEnd = () => { lastDist.current = 0; setTwoFinger(false); };

  const markerProps = { pubgMapSize, mapSize, mapScale: scale };

  return (
    <Stage
      ref={stageRef}
      width={initialWidth}
      height={initialHeight}
      scaleX={scale}
      scaleY={scale}
      x={pos.x}
      y={pos.y}
      draggable={!twoFinger}
      onWheel={onWheel}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onDragEnd={(e) => setPos({ x: e.target.x(), y: e.target.y() })}
    >
      <Layer listening={false} imageSmoothingEnabled clip={{ x: 0, y: 0, width: mapSize, height: mapSize }}>
        <MapTiles mapName={mapName} {...markerProps} />

        {blueCircle.radius > 0 && <ZoneCircle circle={blueCircle} color="blue" {...markerProps} />}
        {whiteCircle.radius > 0 && <ZoneCircle circle={whiteCircle} color="#fff" {...markerProps} />}

        <PoiMarkers mapName={mapName} {...markerProps} />
        {show('Items') && <ItemsLayer items={items} {...markerProps} />}

        {show('Vehicles') && vehicles.map((v, i) => (
          <VehicleMarker key={`veh_${i}`} vehicle={v} {...markerProps} />
        ))}

        {show('PackageBox') && packages.map((p, i) => (
          <PackageMarker key={`pkg_${i}`} packageBox={p} {...markerProps} />
        ))}

        {show('TeamPlayers') && players.map((p, i) => (
          <PlayerDot key={`p_${p[1]}_${p[13]}_${i}`} player={p} cameraPlayer={cameraPlayer} {...markerProps} />
        ))}
      </Layer>
    </Stage>
  );
}
