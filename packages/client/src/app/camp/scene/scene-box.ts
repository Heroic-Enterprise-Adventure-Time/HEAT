/**
 * A scene's box, watched: its size in device pixels, which the browser
 * reports exactly where it can (`device-pixel-content-box`; not Safari, which
 * falls back to the CSS size times the ratio), and in CSS pixels for the
 * canvas's own size, at the device pixel ratio it was measured at. A scene
 * draws one canvas pixel to a device pixel, so it follows all three
 * (Issue-95).
 */
export interface SceneBox {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}

/**
 * Calls `onBox` with the host's box now, and again whenever its size
 * changes or the device pixel ratio does: a change of ratio alone, browser
 * zoom or another screen, may leave the device size as it was. Answers what
 * stops the watching.
 */
export function watchSceneBox(host: HTMLElement, onBox: (box: SceneBox) => void): () => void {
  const measured = (): SceneBox => {
    const ratio = window.devicePixelRatio;
    return { cssWidth: host.clientWidth, cssHeight: host.clientHeight, width: Math.round(host.clientWidth * ratio), height: Math.round(host.clientHeight * ratio), ratio };
  };
  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    const ratio = window.devicePixelRatio;
    const css = entry.contentBoxSize[0];
    // Safari has no devicePixelContentBoxSize, though the DOM types say every browser does.
    const device = 'devicePixelContentBoxSize' in entry ? entry.devicePixelContentBoxSize[0] : undefined;
    const cssWidth = css?.inlineSize ?? entry.contentRect.width;
    const cssHeight = css?.blockSize ?? entry.contentRect.height;
    onBox({ cssWidth, cssHeight, width: device?.inlineSize ?? Math.round(cssWidth * ratio), height: device?.blockSize ?? Math.round(cssHeight * ratio), ratio });
  });
  try {
    observer.observe(host, { box: 'device-pixel-content-box' });
  } catch {
    observer.observe(host);
  }
  let ratioQuery: MediaQueryList | null = null;
  const onRatio = () => {
    onBox(measured());
    watchRatio();
  };
  const watchRatio = () => {
    ratioQuery?.removeEventListener('change', onRatio);
    ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    ratioQuery.addEventListener('change', onRatio);
  };
  watchRatio();
  onBox(measured());
  return () => {
    observer.disconnect();
    ratioQuery?.removeEventListener('change', onRatio);
  };
}
