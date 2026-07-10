/*
 * Settings.jsx —— 顶部 HUD(观战/迷雾/排名 + 刷新) + 设置抽屉
 * 控件通过 localStorage 键读写设置(见下),抽屉用 antd 布局。
 */
import { useState } from 'react';
import { useSelector } from 'react-redux';
import { Drawer, Button, Input, Switch, Slider, Segmented, Divider, Space } from 'antd';
import { SettingOutlined, ReloadOutlined } from '@ant-design/icons';

// 读/写 localStorage,并触发本组件重渲染(RadarStage 在渲染时读取这些键)
function useSetting(key, fallback) {
  const [val, setVal] = useState(localStorage.getItem(key) ?? fallback);
  const set = (v) => { localStorage.setItem(key, v); setVal(v); };
  return [val, set];
}

// 一个开关行
function ToggleRow({ label, k, def = 'true' }) {
  const [v, set] = useSetting(k, def);
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
      <span>{label}</span>
      <Switch checked={v === 'true'} onChange={(c) => set(c ? 'true' : 'false')} />
    </div>
  );
}

// 一个尺寸滑块行
function SizeRow({ label, k, def = '1', min = 0.2, max = 3, step = 0.1 }) {
  const [v, set] = useSetting(k, def);
  return (
    <div style={{ padding: '4px 0' }}>
      <div>{label}</div>
      <Slider min={min} max={max} step={step} value={Number(v)} onChange={(n) => set(String(n))} />
    </div>
  );
}

export default function Settings() {
  const [open, setOpen] = useState(false);
  const [addr, setAddr] = useSetting(
    'ServerAddress',
    `${window.location.hostname}:${window.location.port}`,
  );
  const [camera, setCamera] = useSetting('Camera', '0');
  const [bindId, setBindId] = useSetting('BindID', '');

  // HUD 上的观战/迷雾/排名:直接从当前帧取(实时更新)。
  // mapData[8]=迷雾(ShadowCount),mapData[9]=排名(Rank);观战=绑定/我方玩家的观战数 player[12]。
  const frame = useSelector((s) => s.data?.data?._);
  const md = frame?.[0];
  const framePlayers = Array.isArray(frame?.[1]) ? frame[1] : [];
  const cam =
    (bindId && framePlayers.find((p) => p[1] === bindId)) ||
    framePlayers.find((p) => p[10] === 1 || p[10] === true);
  const shadow = md?.[8] ?? '0';
  const rank = md?.[9] ?? '0';
  const spectated = cam?.[12] ?? '0';

  return (
    <>
      {/* 顶部 HUD */}
      <div className="gui">
        <div className="spectated"><div className="lable">观战</div><div className="value">{spectated}</div></div>
        <div className="spectated shadow"><div className="lable">迷雾</div><div className="value">{shadow}</div></div>
        <div className="spectated rank"><div className="lable">排名</div><div className="value">{rank}</div></div>
        <Button type="text" icon={<SettingOutlined style={{ color: '#fff', fontSize: 24 }} />} onClick={() => setOpen(true)} />
      </div>
      <div className="update">
        <Button type="text" size="large" icon={<ReloadOutlined style={{ color: '#fff', fontSize: 28 }} />} onClick={() => window.location.reload()} />
      </div>

      {/* 设置抽屉 */}
      <Drawer title="设置" placement="right" width={340} open={open} onClose={() => setOpen(false)}>
        <Divider orientation="left">连接</Divider>
        <Input addonBefore="ws://" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="127.0.0.1:8888" />

        <Divider orientation="left">视角</Divider>
        <Segmented
          block
          value={camera === 'bind' ? 'bind' : camera === '0' ? 'free' : 'index'}
          onChange={(v) => setCamera(v === 'free' ? '0' : v === 'bind' ? 'bind' : camera)}
          options={[{ label: '自由视角', value: 'free' }, { label: '绑定ID', value: 'bind' }]}
        />
        <div style={{ marginTop: 8 }}>
          <Input placeholder="输入要绑定的游戏ID" value={bindId} onChange={(e) => setBindId(e.target.value)} />
        </div>

        <Divider orientation="left">图层开关</Divider>
        <ToggleRow label="玩家" k="TeamPlayers" />
        <ToggleRow label="载具" k="Vehicles" />
        <ToggleRow label="物资" k="Items" />
        <ToggleRow label="空投" k="PackageBox" />
        <ToggleRow label="密室/掩体" k="BackRoom" def="false" />

        <Divider orientation="left">玩家信息显示</Divider>
        <ToggleRow label="血量" k="PlayerHealth" />
        <ToggleRow label="距离" k="PlayerDistance" />
        <ToggleRow label="击杀数" k="PlayerKills" def="false" />
        <ToggleRow label="名字/战队" k="PlayerInfo" />
        <ToggleRow label="密位" k="PlayerMortar" def="false" />

        <Divider orientation="left">尺寸</Divider>
        <SizeRow label="玩家点大小" k="PlayerDotSize" />
        <SizeRow label="载具大小" k="VehicleSize" />
        <SizeRow label="物资大小" k="ItemSize" />
        <SizeRow label="空投大小" k="PackageBoxSize" />
        <SizeRow label="描边宽度" k="StrokeWidth" def="0.15" min={0.05} max={0.5} step={0.05} />
        <SizeRow label="密室/POI 大小" k="BackRoomSize" def="30" min={10} max={60} step={5} />

        <Divider orientation="left">物资显示模式</Divider>
        <Segmented
          block
          defaultValue={localStorage.getItem('ItemDisplayMode') ?? 'icon'}
          onChange={(v) => localStorage.setItem('ItemDisplayMode', v)}
          options={[{ label: '图标', value: 'icon' }, { label: '圆点', value: 'dot' }]}
        />

        <Space style={{ marginTop: 16 }}>
          <Button type="primary" onClick={() => window.location.reload()}>应用并刷新</Button>
        </Space>
      </Drawer>
    </>
  );
}
