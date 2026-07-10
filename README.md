# GixRadar

PUBG 网页雷达:后端(WebSocket 中继 + 静态服务)+ React 前端。

> ⚠️ 仅供学习研究。本工程**不读取任何游戏内存**——真实数据来自外部“读内存主机”,
> 通过 WebSocket + PIN 推入;仓库自带 `mock`(模拟)与 `replay`(回放录制)两种数据源用于演示。

## 数据流
```
读内存主机(外部,不在本仓库)┐
mock-host / replay(自带) ─┼─WS(PIN鉴权,pako压缩)→ [server 后端 :8888] ─WS→ 浏览器雷达(web)
中转/录制 relay-server ────┘         └── 静态服务 server/build(= web 构建产物)
```

## 目录
```
gixradar/
├── server/                 后端 + 工具
│   ├── service/index.js    入口:Express 静态服 + WebSocket 中继(:8888)
│   ├── src/                itemId.json / key.json(授权 uuid)
│   ├── mock-host.js        模拟数据端(造假对局数据)
│   ├── relay-server.js     中转 + 按对局录制 + 回放
│   ├── recordings/         录制(含样例 + 真实采集)
│   └── build/              ← web 构建产物(后端 serve 这个;由 npm run build 生成)
└── web/                    React 前端(Vite + react-konva + antd + redux)
    ├── src/                WS客户端/雷达渲染/玩家·载具·物资·POI/设置面板…
    └── public/static/media 552 张地图切片 + 物资图标
```

## 环境
- **Node.js >= 22**

## 一键准备
```bash
npm run setup      # = 装 server 依赖 + 装 web 依赖 + 构建 web 到 server/build
```

## 运行(两种数据源二选一)
先起后端,再选一个数据源;然后浏览器打开 **http://localhost:8888/**(后端已 serve 前端,自动连本机 WS,免填地址)。
```bash
# 终端1  后端(:8888)
npm run server
# 终端2  数据源 —— 方式A:模拟数据
npm run mock
#            方式B:回放一局真实录制
node server/relay-server.js replay=server/recordings/sample-Baltic_Main.jsonl backend=127.0.0.1:8888 pin=8888 loop=true
```

## 中转 + 按对局录制(接真实主机时)
```bash
npm run relay                 # 中转 :9999 → 后端 :8888,按“一局”切分录制到 server/recordings/
# 真实主机 / mock 改连中转:  node server/mock-host.js port=9999
```

## 前端开发模式(改前端时)
```bash
npm run web:dev               # Vite 开发服务器 :5174(热更新)
# 此模式下前端默认连 :5174,需在界面 ⚙ 里把服务器地址填 127.0.0.1:8888
```
> 生产模式(`npm run build` 后由后端 serve)无需填地址:前端默认连当前 host:port,正好是后端。

## 资源更新(新物品 / 新地图)
物品与地图资源可从官方仓库 [pubg/api-assets](https://github.com/pubg/api-assets) 获取
(物品键格式与 `server/src/common/itemId.json` 一致;地图大图在 `Assets/Maps`)。
```bash
# 图标等资源放进 web/public/static/media 后,重建资源清单(npm run build 前也会自动执行)
npm --prefix web run gen:media
# 地图大图切成 N×N 切片(N 按 mapConfig 尺寸自动推断),并自动重建清单
npm --prefix web run slice:map -- img=<大图路径> key=<地图键,如 Baltic_Main>
```
新地图还需在 `web/src/mapConfig.js` 的 `PUBG_MAP_SIZE` 与 `server/mock-host.js` 的 `MAP_DIM` 补上尺寸。

## 数据端已知限制(实测两局真实对局后总结)
- 真实读内存端**不上报地面物资**(物资层多为空);载具、空投正常。
- 血量字段是“存活标志”(100/0),非真实 HP。
- 坐标极少数(飞机/跳伞/海边)会超出地图落在图外,属正常。
