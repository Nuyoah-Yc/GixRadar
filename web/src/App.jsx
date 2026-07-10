/*
 * App.jsx —— 根组件:连 WebSocket、按主机状态显示等待页或雷达
 */
import { useSelector } from 'react-redux';
import { useRadarSocket } from './useRadarSocket';
import { getMapSize } from './mapConfig';
import RadarStage from './RadarStage';
import Settings from './Settings';

export default function App() {
  const { dimensions, fps } = useRadarSocket();
  const store = useSelector((s) => s.data);

  const mapData = store?.data?._?.[0];
  const status = mapData?.[0];   // 0/1=未进游戏, 2=在游戏中
  const mapName = mapData?.[1];
  const mapDim = getMapSize(mapName);

  // 主机状态文案(中/英)
  let zh = '等待主机连接';
  let en = 'Waiting for host connection';
  if (status === 0) { zh = '等待主机游戏进程'; en = 'Waiting for host game process'; }
  if (status === 1) { zh = '等待主机进入游戏'; en = 'Waiting for host to enter the game'; }
  if (status === 2) {
    zh = '正在加载游戏地图'; en = 'Loading game map';
    if (!mapDim) { zh = '该地图暂不支持'; en = 'This map is not supported'; }
  }

  // 非游戏中、或大厅/无效地图、或不支持的地图 -> 等待页;否则渲染雷达
  const isLobbyOrInvalid =
    typeof mapName === 'string' &&
    (mapName.includes('fail') || mapName.includes('None') || mapName.includes('Tsl'));
  const showRadar = status === 2 && !isLobbyOrInvalid && !!mapDim;

  return (
    <>
      {showRadar ? (
        <RadarStage initialWidth={dimensions.width} initialHeight={dimensions.height} />
      ) : (
        <div className="eac-screen-content">
          <div className="eac-screen-content-box">
            <div className="eac-title"><span><b>Gix Radar</b> <b>2.1.0</b></span></div>
            <div className="eac-desc">{zh}</div>
            <div className="eac-sm">{en}</div>
          </div>
        </div>
      )}
      <Settings />
      <div className="fps">FPS: {fps}</div>
    </>
  );
}
