const pako = require("pako");
const WebSocket = require("ws");
const readline = require("readline");
const path = require("path");
const express = require("express");
const http = require("http");
const os = require("os");
const fs = require('fs');
process.removeAllListeners('warning');


const app = express();
const server = http.createServer(app);

const Items = require('../src/common/itemId.json')
const { uuid } = require('../src/key.json')

/** 端口号 */
let port = 8888;

/** pin密码 */
let pin = 8888;

/** 是否输出日志 */
let log = false


function main(isStart = false) {
  try {
    // 获取port和pin参数
    const args = process.argv.slice(2);
    let isConfig = false
    args.forEach(arg => {
      const [key, value] = arg.split('=');
      if (key === 'port') port = parseInt(value, 10);
      if (key === 'pin') pin = parseInt(value, 10);
      if (['port', 'pin'].includes(key)) {
        isConfig = true
      }
      if (key === 'log') log = value === 'true'
    });

    /** WebSocket实例 */
    let wss = null;
    if (isStart) {
      wss = new WebSocket.Server({ server });
    } else {
      const falseApp = express();
      const falseServer = http.createServer(falseApp);
      wss = new WebSocket.Server({ server: falseServer });
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    /** 询问用户端口 */
    function askPort() {
      rl.question("请输入端口号（默认8888）: ", (answer) => {
        if (answer) port = answer;
        askPIN();
      });
    }
    !isConfig && askPort();

    /** 询问用户PIN */
    function askPIN() {
      rl.question("请输入PIN（默认8888）: ", (answer) => {
        if (answer) pin = answer;
        startServer(answer);
      });
    }

    if (isConfig) {
      startServer();
    }

    /**
     * 解压数据
     * @param {*} compressedData 要解压的数据
     * @returns 
     */
    function decompressData(compressedData) {
      try {
        // 尝试直接解压
        const compressed = new Uint8Array(compressedData);
        const decompressedData = pako.inflate(compressed, { to: 'string' });
        return JSON.parse(decompressedData);
      } catch (_) {
        // 解压失败，尝试base64解压
        try {
          const binaryString = atob(compressedData);
          const compressedArray = Uint8Array.from(binaryString, char => char.charCodeAt(0));
          const decompressedData = pako.inflate(compressedArray, { to: 'string' });
          return JSON.parse(decompressedData);
        } catch (_) {
          // 解压失败，返回原始数据
          if (Buffer.isBuffer(compressedData)) {
            compressedData = compressedData.toString('utf8');
          }
          return compressedData;
        }
      }
    }

    let lastTime = new Date().getTime(); // 初始化为当前时间
    let totalLength = 0; // 初始化为接收到的总字符长度
    let totalLengthMap = {
      client: 0,
      server: 0,
    }

    let rateInMbps = 0; // 初始化带宽占用为0

    let rateInMbpsMap = {
      client: 0,
      server: 0,
    }
    /** 计算带宽占用 */
    function calculateRate() {
      const currentTime = new Date().getTime(); // 获取当前时间
      const elapsedTime = (currentTime - lastTime) / 1000; // 计算时间间隔（秒）

      if (elapsedTime >= 1) { // 判断是否已经过去一秒
        Object.keys(totalLengthMap).forEach((key) => {
          const rateInBytesPerSecond = totalLengthMap[key] / elapsedTime; // 计算每秒字节数
          const rateInBitsPerSecond = rateInBytesPerSecond * 8; // 转换为每秒比特数
          rateInMbpsMap[key] = rateInBitsPerSecond / 1_000_000; // 转换为每秒Mbps
          totalLengthMap[key] = 0; // 重置总字符长度
        })
        const rateInBytesPerSecond = totalLength / elapsedTime; // 计算每秒字节数
        const rateInBitsPerSecond = rateInBytesPerSecond * 8; // 转换为每秒比特数
        rateInMbps = rateInBitsPerSecond / 1_000_000; // 转换为每秒Mbps
        // 更新lastTime为当前时间
        lastTime = currentTime;
        // 重置总字符长度
        totalLength = 0;
      }
    }

    /**
     * 累加数据大小
     * @param {string} str 要累加的数据
     * @param {string} type 数据来源 client|server
     */
    function addDataPacket(str, type) {
        totalLength += str?.byteLength || str?.length; // 累加当前字符串长度
        totalLengthMap[type] += str?.byteLength || str?.length; // 累加当前字符串长度
    }

    // 每秒计算一次带宽占用
    setInterval(calculateRate, 1000);

    /** 缓存数据 */
    let cacheData = {};

    /**
     * 获取缓存数据
     * @param {*} data 数据源
     * @param {*} key 数据类别
     * @returns 
     */
    function getCache(data, key) {
      // 判断data是否是数组
      if (Array.isArray(data)) {
        cacheData[key] = data || []
        return cacheData[key]
      } else if (data == 'CACHE') {
        return cacheData[key] || []
      }
      return []
    }

    /** 最后一次分组和去重的时间 */
    const lastTimeMap = {}
    function getCacheStatus(ms) {
      if (!lastTimeMap[ms]) {
        lastTimeMap[ms] = new Date().getTime()
      }

      const lastTime = lastTimeMap[ms]
      if (new Date().getTime() - lastTime < ms) {
        return true
      }
      lastTimeMap[ms] = new Date().getTime()
      return false
    }

    /**
     * 根据物品分类和坐标进行分组和去重
     * @param {Array} data 物品数据
     * @returns {Array} 分组后的物品数据
     */
    function groupAndDeduplicate(data) {
      if (data.length > 0) {
        if (Array.isArray(data[0][1])) {
          return data
        }
      }
      const group = []
      for (const item of data) {
        const itemName = item[0]
        const itemX = item[1]
        const itemY = item[2]
        let groupIndex = group.findIndex(x => x[0] == itemName)
        if (groupIndex == -1) {
          group.push([itemName, []])
        }
        groupIndex = group.findIndex(x => x[0] == itemName)
        const groupItem = group[groupIndex][1]
        if (groupItem.length == 0 ||groupItem.find(x => x[1] != itemX || x[2] != itemY)) {
          groupItem.push([itemX, itemY])
        }
      }
      return group
    }

    /**
     * 根据 aimX 和 aimY 计算朝向角度（单位：度）
     * @param aimX number
     * @param aimY number
     * @returns number (单位为度，0~360)
     */
    function getAngleFromVector(aimX, aimY) {
      const rad = Math.atan2(aimY, aimX); // 取角度，范围是 [-π, π]
      let deg = rad * (180 / Math.PI);    // 转为角度
      if (deg < 0) deg += 360;            // 保证角度在 [0, 360)
      return deg;
    }

    /**
     * 获取游戏数据
     * @param {Array} data 游戏数据
     * @returns {Object} 游戏数据
     */
    function getGameData(data) {
      let result = {}
      if (data.length == 20) {
        // 1.0版本
        result = {
          teamName: data[0], // 战队[0]
          userName: data[1], // 玩家名[1]
          playerX: data[2], // 玩家坐标X[2]
          playerY: data[3], // 玩家坐标Y[3]
          playerZ: data[19], // 玩家坐标Z[19]
          aimRadius: getAngleFromVector(data[4], data[5]), // 朝向角度
          dogLevel: 0, // 合作者等级[6]
          teamNumber: data[12], // 小队编号[12]
          health: data[13], // 血量[13]
          downHealth: data[14], // 倒地血量[14]
          isMyTeam: data[15], // 是否是我的队伍[15]
          kills: data[16], // 击杀数[16]
          watchs: data[17], // 观战数[17]
          teamIndex: data[18], // 队伍内编号[18]
        }
        console.clear()
        console.error('不支持1.0版本，请更新2.0数据结构')
        process.exit(1)
      } else if (data.length == 14) {
        // 2.0版本
        let aimRadius = data[5] * (180 / Math.PI);    // 转为角度
        if (aimRadius < 0) aimRadius += 360;            // 保证角度在 [0, 360)
        result = {
          teamName: data[0], // 战队[0]
          userName: data[1], // 玩家名[1]
          playerX: data[2], // 玩家坐标X[2]
          playerY: data[3], // 玩家坐标Y[3]
          playerZ: data[4], // 玩家坐标Z[4]
          aimRadius, // 朝向角度[5]
          dogLevel: data[6], // 合作者等级[6]
          teamNumber: data[7], // 小队编号[7]
          health: data[8], // 血量[8]
          downHealth: data[9], // 倒地血量[9]
          isMyTeam: data[10], // 是否是我的队伍[10]
          kills: data[11], // 击杀数[11]
          watchs: data[12], // 观战数[12]
          teamIndex: data[13], // 队伍内编号[13]
        }
      }
      return result
    }

    function handlePlayerData(data) {
      const playerData = data.map(x => {
        const {
          teamName, // 战队
          userName, // 玩家名
          playerX, // 玩家坐标X
          playerY, // 玩家坐标Y
          playerZ, // 高度
          aimRadius, // 朝向角度
          dogLevel, // 合作者等级
          teamNumber, // 小队编号
          health, // 血量
          downHealth, // 倒地血量
          isMyTeam, // 是否是我的队伍
          kills, // 击杀数
          watchs, // 观战数
          teamIndex, // 队伍内编号
        } = getGameData(x)


        return [
          teamName, // 战队[0]
          userName, // 玩家名[1]
          Math.round(playerX), // 玩家坐标X[2]
          Math.round(playerY), // 玩家坐标Y[3]
          Math.round(playerZ), // 瞄准点X[4]
          Number(aimRadius.toFixed(5)), // 玩家朝向角度[5]
          dogLevel, // 合作者等级[6]
          teamNumber, // 小队编号[7]
          Math.round(health), // 血量[8]
          Math.round(downHealth), // 倒地血量[9]
          isMyTeam, // 是否是我的队伍[10]
          kills, // 击杀数[11]
          watchs, // 助攻数[12]
          teamIndex, // 队伍内编号[13]
        ]
      })

      return playerData
    }

    /** 获取物品枚举 */
    const getItemEnum = () => {
      const enumMap = {}
      Object.keys(Items).forEach((item, index) => {
        enumMap[item] = index + 1
      })
      return enumMap
    }

    /** 获取物品枚举映射 */
    const itemEnum = getItemEnum()

    /** 启动服务 */
    function startServer() {
      // 清空控制台
      console.clear();

      // 监听WebSocket连接
      wss.on("connection", (e) => {
        // 发送连接成功消息
        e.send('connection:success')
        // 设置连接超时检测
        const connectionTimeout = setTimeout(() => {
          // 检查连接是否已经设置了client或server标识
          if (!e.client && !e.server) {
            // 关闭连接
            e.terminate();
          } else {
            connectionTimeout && clearTimeout(connectionTimeout);
          }
        }, 5000); // 5秒后关闭连接
        
        // 当连接关闭时清除定时器
        e.on('close', () => {
          connectionTimeout && clearTimeout(connectionTimeout);
        });
        
        // 监听WebSocket消息
        e.on("message", (message) => {
          addDataPacket(message, 'server')
          // 尝试解压消息
          try {
            message = decompressData(message)
          } catch (error) {}

          // console.log(message)
          // 如果消息为CLIENT，则设置客户端标识
          if (message == 'CLIENT') {
            e.client = true;
            return
          }
          // 如果消息包含PIN，则初始化PIN
          // 判断是否是PIN:开头或者PIN***:开头，***为任意内容
          const reg = /PIN:|PIN\d+:/
          if (reg.test(message)) {
            const message_pin = message.split(":")[1].trim();
            e.pin = message_pin;
            if (pin != message_pin) {
              // PIN错误
              e.send("PIN:ERROR");
              return;
            } else {
              // PIN正确
              e.send("PIN:OK");
              e.server = true
              return
            }
          }

          // 判断是否已初始化PIN
          if (!e.pin) {
            e.send("PIN:NOT_INIT");
            return;
          }

          // 判断PIN是否正确
          if(e.pin != pin) {
            e.send("PIN:ERROR");
            return;
          }

          /** 游戏数据 */
          let data;
          try {
            // 判断是否为对象
            if (typeof message === "object") {
              data = message;
            } else {
              data = JSON.parse(message);
            }
          } catch (error) {
            return
          }

          /** 发送至客户端的数据 */
          let pushData = {}

          /** 地图数据 */
          const mapData = data[0];

          // 是否不在游戏中
          if(mapData[0] != 2) {
            pushData = { _: [mapData] };
          }
          else {
            mapData[2] = Math.round(mapData[2])
            mapData[3] = Math.round(mapData[3])
            mapData[4] = Math.round(mapData[4])
            mapData[5] = Math.round(mapData[5])
            mapData[6] = Math.round(mapData[6])
            mapData[7] = Math.round(mapData[7])
            /** 玩家数据 */
            const playerData = handlePlayerData(data[1]);

            /** 载具数据 */
            let vehicleData = getCache(data[2], 'vehicle').map(x => {
              if (x.length == 4) {
                return [x[0], Math.round(x[1]), Math.round(x[2]), Math.round(x[3])]
              }
              return [x[0], Math.round(x[1]), Math.round(x[2])]
            });
            if (getCacheStatus(200)) {
              vehicleData = 'CACHE'
            }

            /** 物资数据 */
            const itemData = getCache(data?.[3], 'item').map(x => {
              const EnumValue = itemEnum?.[x[0]]
              if (EnumValue) {
                // 将物资映射为枚举值
                x[0] = EnumValue
              }
              x[1] = Math.round(x[1])
              x[2] = Math.round(x[2])
              return x
            });

            /** 物品分组数据 */
            let itemDataGroup = groupAndDeduplicate(itemData);
            if (getCacheStatus(1000)) {
              itemDataGroup = 'CACHE';
            }

            /** 空投数据 */
            let packageData = getCache(data?.[4], 'package').map(x => {
              const items = []
              x[2].forEach(x => {
                let item = x
                if (Array.isArray(item)) {
                  item = item[0]
                }
                if (!items.includes(item)) {
                  items.push(item)
                }
              })
              return [Math.round(x[0]), Math.round(x[1]), items]
            });
            if (getCacheStatus(1500)) {
              packageData = 'CACHE';
            }
            pushData = { _: [mapData, playerData, vehicleData, itemDataGroup, packageData] };
          }
          /** 发送数据字符串 */
          const jsonData = JSON.stringify(pushData);
          /** 压缩数据 */
          const finalData = pako.deflate(jsonData);

          // 发送数据到所有客户端
          wss.clients.forEach((client) => {
            if (client !== e && client.readyState === WebSocket.OPEN && client.client) {
              addDataPacket(finalData, 'client')
              client.send(finalData);
            }
          });
        });
      });

      console.log(`服务已启动, PIN: ${pin}, 端口: ${port}`);

      // 网页路径
      const staticPath = path.join(__dirname, "../build");

      // 缓存../build/static
      app.use('/static', express.static(path.join(staticPath, 'static'), {
        maxAge: '30d',
        etag: false, // ❌关闭 ETag
        lastModified: false // ❌关闭 Last-Modified
      }));
      app.use(express.static(staticPath));
      app.get("/", (_, res) => res.sendFile(path.join(staticPath, "index.html")));

      // 启动服务器
      server.listen(port, () => {
        const interfaces = os.networkInterfaces();
        const addressList = [];
        Object.keys(interfaces).forEach((iface) => {
          interfaces[iface].forEach((details) => {
            if (details.family === "IPv4" && !details.internal) {
              addressList.push(details.address);
            }
          });
        });
        addressList.forEach((address, index) => {
          console.log(`本地地址${index + 1}`,`http://${address}:${port}`);
        });
        const output = () => {
          let clientCount = 0;
          let serverCount = 0;
          wss.clients.forEach((client) => {
            if(client.client) {
              clientCount++;
            }
            if(client.server) {
              serverCount++;
            }
          });
          const CountInfo = `客户端：${clientCount}, 服务端：${serverCount}, 共：${wss.clients.size}`;
          const MbpsInfo = `带宽占用: ${(rateInMbps * 1.16).toFixed(2)} Mbps`;
          const ServerMpbs = `↓: ${(rateInMbpsMap.server * 1.16).toFixed(2)} Mbps`;
          const ClientMpbs = `↑: ${(rateInMbpsMap.client * 1.16).toFixed(2)} Mbps`;
          const logData = `${CountInfo}, ${MbpsInfo}, ${ServerMpbs}, ${ClientMpbs}`;
          if (log) {
            // console.log(logData);
            fs.writeFileSync('/tmp/radar-status.log', `${logData}\n`);
          } else {
            process.stdout.write(`\r${logData}`);
          }
          return output;
        };
        // 立即执行一次
        setInterval(output(), 1000);
      });
      // server.addListener('error', (error) => {
      //   server.close()
      //   server.removeAllListeners()
      //   main(isStart)
      // })
      // server.addListener('close', () => {
      //   server.removeAllListeners()
      //   server.close()
      //   main(isStart)
      // })
    }
  } catch (error) {
    console.error('服务错误，已退出')
    process.exit(1)
  }

}

eval(atob(`ZmV0Y2goJ2h0dHBzOi8vZ2l0ZWUuY29tL29wcG9wb2UvZ2l4cmFkYXIvcmF3L21haW4vYXV0aG9yaXplLmpzb24nLCB7CiAgbWV0aG9kOiAnR0VUJwp9KS50aGVuKHJlcyA9PiByZXMuanNvbigpKS50aGVuKGRhdGEgPT4gewogIGlmIChkYXRhLmluY2x1ZGVzKHV1aWQpKSB7CiAgICBtYWluKHRydWUpCiAgfSBlbHNlIHsKICAgIG1haW4oKQogIH0KfSk=`))