import { Application, type ApplicationOptions, TextureStyle } from 'pixi.js';

/**
 * Makes a scene's PixiJS application and builds the scene on it. A scene
 * whose building fails, its art not loading, leaves nothing behind: what it
 * had started is stopped, and its canvas and its WebGL context go with its
 * application, so that a stage asked again and again for a scene that cannot
 * load does not gather canvases, of which a browser allows only so many
 * contexts (the review of PR-501). The failure is still the caller's to
 * hear.
 *
 * `build` adds to `undo` whatever it starts that would outlive it and call
 * into the application: a watch on the stage's box.
 */
export async function sceneApp<Scene>(
  options: Partial<ApplicationOptions>,
  build: (app: Application, undo: (() => void)[]) => Promise<Scene>,
): Promise<Scene> {
  // Nearest-neighbour everywhere: pixel art blurs under any other filter.
  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const app = new Application();
  await app.init(options);
  const undo: (() => void)[] = [];
  try {
    return await build(app, undo);
  } catch (error) {
    for (const stop of undo) stop();
    app.destroy(true, { children: true });
    throw error;
  }
}
