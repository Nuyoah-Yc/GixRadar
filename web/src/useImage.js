import { useEffect, useState } from 'react';

// 加载一张图片,返回已就绪的 HTMLImageElement(未就绪时为 null)。
export function useImage(src) {
  const [img, setImg] = useState(null);
  useEffect(() => {
    if (!src) { setImg(null); return; }
    const im = new window.Image();
    im.crossOrigin = 'anonymous';
    im.src = src;
    im.onload = () => setImg(im);
    return () => { im.onload = null; };
  }, [src]);
  return img;
}
