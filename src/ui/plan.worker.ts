/** The day's sun frames come as one picture (public/plan/sun_<w>): unpacked here, off the main thread, to one byte per cell. */
self.onmessage = async (e: MessageEvent<{ url: string; w: number; h: number; cols: number; count: number }>): Promise<void> => {
  const { url, w, h, cols, count } = e.data;
  try {
    const bmp = await createImageBitmap(await (await fetch(url)).blob());
    const ctx = new OffscreenCanvas(cols * w, h).getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2d');
    const out = new Uint8Array(count * w * h);
    // a row of frames at a time: the whole sheet as RGBA would be 43 MB
    for (let row = 0; row * cols < count; row++) {
      ctx.drawImage(bmp, 0, row * h, cols * w, h, 0, 0, cols * w, h);
      const px = ctx.getImageData(0, 0, cols * w, h).data;
      for (let c = 0; c < cols && row * cols + c < count; c++) {
        const o = (row * cols + c) * w * h;
        for (let y = 0; y < h; y++) for (let x = 0, i = (y * cols * w + c * w) * 4, j = o + y * w; x < w; x++, i += 4, j++) out[j] = px[i];
      }
    }
    bmp.close();
    (self as unknown as Worker).postMessage(out, [out.buffer]);
  } catch {
    (self as unknown as Worker).postMessage(null);
  }
  self.close();
};
