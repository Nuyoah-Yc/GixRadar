/*
 * mapConfig.js —— 地图尺寸表 + 坐标换算
 */

// PUBG 各地图的“游戏坐标尺寸”(单位:游戏内 cm)。玩家坐标范围 [0, size]。
export const PUBG_MAP_SIZE = {
  Erangel_Main: 816000,   // 艾伦格
  Baltic_Main: 816000,    // 艾伦格(新)
  Desert_Main: 816000,    // 米拉玛
  Savage_Main: 408000,    // 萨诺
  DihorOtok_Main: 816000, // 维寒迪
  Summerland_Main: 204000,// 卡拉金
  Range_Main: 204000,     // 训练场
  Chimera_Main: 306000,   // 帕拉莫
  Heaven_Main: 102000,    // 荒岛
  Tiger_Main: 816000,     // 泰戈
  Kiki_Main: 816000,      // 帝斯顿
  Neon_Main: 816000,      // 荣都
};

// 游戏坐标 -> 画布像素:coord / 地图尺寸 * 画布尺寸。
export const gameToPixel = (coord, pubgMapSize, canvasSize) =>
  (coord / pubgMapSize) * canvasSize;

// 由地图 key 取尺寸;未知地图返回 undefined(前端据此显示“该地图暂不支持”)。
export const getMapSize = (mapName) => PUBG_MAP_SIZE[mapName];
