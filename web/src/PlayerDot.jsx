/*
 * PlayerDot.jsx —— 单个玩家在雷达上的标记
 * 一个 Konva Group,放在换算后的坐标处,含:
 *   朝向指示(线/图标) + 圆点(队伍色) + 血量扇形 + 小队编号 + 名字/血量/距离标签。
 */
import { Group, Circle, Wedge, Line, Text, Image as KonvaImage } from 'react-konva';
import { gameToPixel } from './mapConfig';
import { useImage } from './useImage';
import media from './mediaManifest';

// 小队编号 -> RGB 颜色(1..36,超出后循环取色)
const TEAM_COLORS = [
  [247, 248, 19], [250, 127, 73], [90, 198, 227], [90, 189, 77], [225, 99, 120],
  [115, 129, 168], [159, 126, 105], [255, 134, 200], [210, 224, 191], [154, 52, 142],
  [98, 146, 158], [226, 214, 239], [4, 167, 119], [115, 113, 252], [255, 0, 255],
  [93, 46, 140], [0, 255, 0], [0, 50, 255], [255, 165, 0], [128, 0, 128],
  [255, 192, 203], [128, 128, 0], [255, 215, 0], [75, 0, 130], [0, 191, 255],
  [255, 105, 180], [139, 69, 19], [220, 20, 60], [0, 255, 127], [0, 250, 154],
  [72, 61, 139], [143, 188, 143], [178, 34, 34], [153, 50, 204], [233, 150, 122],
  [148, 0, 211],
];
const teamColor = (teamNumber) => TEAM_COLORS[(teamNumber - 1) % TEAM_COLORS.length] || [0, 0, 0];

// 标记的基准缩放:除以舞台缩放,使标记在任意缩放下屏幕尺寸恒定
const MARKER_BASE_SCALE = 1;

export default function PlayerDot({ player, pubgMapSize, mapSize, mapScale, cameraPlayer }) {
  const [
    teamName, userName, x, y, z,
    aimDeg, dogLevel, teamNumber,
    health, downHealth, isMyTeam, kills, watchs, teamIndex,
  ] = player;

  const aimImg = useImage(media['player-aim']); // 敌方朝向图标(真实资源)

  // 朝向单位向量(玩家帧里的朝向是角度,后端已由弧度换算)
  const rad = (aimDeg * Math.PI) / 180;
  const aimX = Math.cos(rad);
  const aimY = Math.sin(rad);

  const mine = isMyTeam === 1 || isMyTeam === true;
  const [r, g, b] = teamColor(teamNumber);
  const healthAngle = (health / 100) * 360;   // 血量扇形角度

  // 显示相关设置项(默认开;击杀数默认关)
  const opt = (k, def = 'true') => (localStorage.getItem(k) ?? def) !== 'false';
  const showInfo = opt('PlayerInfo');
  const showHealth = opt('PlayerHealth');
  const showDist = opt('PlayerDistance');
  const showKills = opt('PlayerKills', 'false');
  const dotSize = Number(localStorage.getItem('PlayerDotSize') ?? '1') || 1;
  const strokeW = Number(localStorage.getItem('StrokeWidth') ?? '0.15') || 0.15;

  // 到“绑定/观战玩家”的距离(米):游戏单位折算成米。
  let distanceM = 0;
  if (cameraPlayer) {
    const [, , cx, cy] = cameraPlayer;
    const d = Math.hypot(x - cx, y - cy);
    const toMeters = (parseInt(pubgMapSize.toString()[0], 10) * 1000) / pubgMapSize;
    distanceM = d * toMeters;
  }

  // 名字/击杀/血量/距离标签(受各显示开关控制)
  let label = teamName ? `[${teamName}] ${userName}` : userName || '玩家';
  if (showKills) label += `\n${kills}杀`;
  if (showHealth && !mine) label += `\nHP:${Math.round(health)}`;
  if (showDist && cameraPlayer && distanceM > 0) label += `\n${distanceM.toFixed(0)}m`;

  const px = gameToPixel(x, pubgMapSize, mapSize);
  const py = gameToPixel(y, pubgMapSize, mapSize);
  const s = (MARKER_BASE_SCALE * dotSize) / mapScale;

  return (
    <Group x={px} y={py} scale={{ x: s, y: s }}>
      {/* 朝向:我方/观战用长白线;敌方用旋转的朝向图标(真实 player-aim.png,加载前退化为短线) */}
      {mine ? (
        <Line points={[aimX * 0.9, aimY * 0.9, aimX * 100, aimY * 100]}
              stroke="rgb(250,250,250)" strokeWidth={strokeW} />
      ) : aimImg ? (
        <KonvaImage image={aimImg} width={4.2} height={4.2} offsetX={2.1} offsetY={2.1}
              rotation={(Math.atan2(aimY, aimX) * 180) / Math.PI + 180} />
      ) : (
        <Line points={[aimX * 0.9, aimY * 0.9, aimX * 3, aimY * 3]}
              stroke={dogLevel > 0 ? 'rgb(0,255,0)' : 'rgb(250,250,250)'} strokeWidth={strokeW} />
      )}

      {/* 圆点:我方填队伍色,敌方填白 */}
      <Circle radius={0.95}
              fill={mine ? `rgba(${r},${g},${b},0.85)` : 'rgb(250,250,250)'} />

      {/* 血量扇形(仅非我方 + 开启血量显示时) */}
      {!mine && showHealth && (
        <Wedge angle={healthAngle} radius={0.75}
               fill={`rgb(${r},${g},${b})`} rotation={-healthAngle / 2} />
      )}

      {/* 小队编号(>100 视为 AI) */}
      {!mine && (
        <Text text={teamNumber > 100 ? 'AI' : String(teamNumber)}
              fontSize={1} fontStyle="bold" fill="#fff" align="center" verticalAlign="middle"
              width={3} height={1} x={-1.5} y={-0.45}
              shadowColor="rgb(0,0,0)" shadowBlur={0.15} shadowEnabled />
      )}

      {/* 名字/血量/击杀/距离标签(受 PlayerInfo 开关控制) */}
      {showInfo && (
        <Text text={label} fontSize={1} fontStyle="bold"
              fill={mine ? '#fff' : `rgb(${r},${g},${b})`} align="center"
              width={20} x={-10} y={1.5}
              shadowColor="rgb(0,0,0)" shadowBlur={0.15} shadowEnabled />
      )}
    </Group>
  );
}
