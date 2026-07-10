/*
 * useRadarSocket.js —— 雷达 WebSocket 客户端(浏览器端)
 * 依赖:react、react-redux、pako。
 *
 * 协议(对照后端 service/index.js):
 *   连上后先发 'CLIENT' 表明自己是“浏览器端”;
 *   之后收到二进制帧(Blob):若是 zlib(首字节 0x78)则 pako.inflate,否则按明文 JSON;
 *   解析出 { _: [...] } 后 dispatch(setData) 交给 redux,雷达组件再渲染。
 */
import { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import pako from 'pako';
import { setData } from './radarSlice';

// 读 localStorage,带默认值
const getStored = (key, fallback) => localStorage.getItem(key) ?? fallback;

export function useRadarSocket() {
  const dispatch = useDispatch();

  const [dimensions, setDimensions] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const [fps, setFps] = useState(0);

  const wsRef = useRef(null);
  const reconnectTimer = useRef(null);
  const lastMsgTime = useRef(Date.now());
  const fpsWindowStart = useRef(Date.now());
  const msgCount = useRef(0);

  useEffect(() => {
    // ---- 连接(可自我重连)----
    const connect = () => {
      // 服务器地址:界面里可设,存 localStorage;默认取当前页面 host:port
      const serverAddr = getStored(
        'ServerAddress',
        `${window.location.hostname}:${window.location.port}`,
      );
      if (!serverAddr) return;

      try {
        const ws = new WebSocket(`ws://${serverAddr}`);
        wsRef.current = ws;

        ws.onopen = () => {
          console.log('WebSocket连接成功');
          if (reconnectTimer.current) {
            clearTimeout(reconnectTimer.current);
            reconnectTimer.current = null;
          }
          ws.send('CLIENT'); // 标记为浏览器端,后端据此把雷达数据广播过来
        };

        ws.onclose = () => {
          console.log('WebSocket连接关闭，准备重连');
          reconnectTimer.current = setTimeout(connect, 1000); // 断线 1 秒后重连
        };

        ws.onerror = () => ws.close();

        ws.onmessage = (evt) => {
          // 统计每秒到帧数(FPS 显示)
          lastMsgTime.current = Date.now();
          msgCount.current += 1;
          const now = Date.now();
          if (now - fpsWindowStart.current >= 1000) {
            setFps(msgCount.current);
            msgCount.current = 0;
            fpsWindowStart.current = now;
          }

          try {
            if (evt.data instanceof Blob) {
              const reader = new FileReader();
              reader.onload = () => {
                const bytes = new Uint8Array(reader.result);
                // 判断是否 zlib 压缩:首字节 0x78(=120),次字节 0x01/0x9C/0xDA
                const isZlib =
                  bytes[0] === 120 &&
                  (bytes[1] === 1 || bytes[1] === 156 || bytes[1] === 218);
                const json = isZlib
                  ? pako.inflate(bytes, { to: 'string' })
                  : new TextDecoder().decode(bytes);
                dispatch(setData(JSON.parse(json)));
              };
              reader.readAsArrayBuffer(evt.data);
            } else {
              // 文本帧,直接按 JSON 处理
              dispatch(setData(JSON.parse(evt.data)));
            }
          } catch (err) {
            console.error('消息处理错误:', err);
          }
        };
      } catch (err) {
        console.error('WebSocket连接错误:', err);
        reconnectTimer.current = setTimeout(connect, 1000);
      }
    };

    // ---- 屏幕常亮(第二屏雷达常开着看)----
    let wakeLock = null;
    const supportsWakeLock = () => 'wakeLock' in navigator;
    const requestWakeLock = () => {
      if (!supportsWakeLock() || wakeLock) return;
      navigator.wakeLock
        .request('screen')
        .then((wl) => {
          wakeLock = wl;
          wl.addEventListener('release', () => (wakeLock = null));
        })
        .catch(() => {});
    };
    requestWakeLock();
    if (supportsWakeLock()) {
      document.addEventListener('visibilitychange', () => {
        if (wakeLock === null && document.visibilityState === 'visible') {
          requestWakeLock();
        }
      });
    }

    // ---- 窗口尺寸 ----
    const onResize = () =>
      setDimensions({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);

    connect();

    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (wsRef.current) wsRef.current.close();
      window.removeEventListener('resize', onResize);
    };
  }, [dispatch]);

  return { dimensions, fps };
}
