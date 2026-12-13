import * as T from 'three';

// Normalized windshield coordinates shared by the WebGL images and the trim.
export const mirrors = [
  { side: -1, label: '左サイドミラー', left: 0.017, top: 0.54, width: 0.218, height: 0.205 },
  { side: 0, label: 'ルームミラー', left: 0.333, top: 0.026, width: 0.334, height: 0.153 },
  { side: 1, label: '右サイドミラー', left: 0.765, top: 0.54, width: 0.218, height: 0.205 },
];

export function createMirrors() {
  const hud = new T.Scene();
  const screen = new T.OrthographicCamera(0, 1, 1, 0, 0, 2);
  screen.position.z = 1;
  const views = mirrors.map((layout) => {
    const { side, left, top, width, height } = layout;
    const target = new T.WebGLRenderTarget(side ? 320 : 480, 144);
    // A rearward camera swaps left and right. Reflect its image once, like a real mirror.
    target.texture.repeat.x = -1;
    target.texture.offset.x = 1;
    const pane = new T.Mesh(
      new T.PlaneGeometry(width * 0.958, height * 0.923),
      new T.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false }),
    );
    pane.position.set(left + width / 2, 1 - top - height / 2, 0);
    hud.add(pane);
    return { layout, target, pane, camera: new T.PerspectiveCamera(30, 1, 0.12, 190) };
  });
  let lastTick = -1,
    lastAspect = 0;
  return {
    draw(renderer: T.WebGLRenderer, scene: T.Scene, ego: T.Mesh, aspect: number, tick: number) {
      if (tick !== lastTick || aspect !== lastAspect) {
        for (const {
          layout: { side, width, height },
          target,
          camera,
        } of views) {
          camera.aspect = (aspect * width) / height;
          const yaw = ego.rotation.y;
          camera.position
            .set(side * 1.01, side ? 1.22 : 1.43, -0.68)
            .applyAxisAngle(T.Object3D.DEFAULT_UP, yaw)
            .add(ego.position);
          camera.rotation.set(side ? -0.095 : -0.035, Math.PI + yaw + side * 0.33, 0, 'YXZ');
          camera.fov = (2 * Math.atan(Math.tan(side ? 0.46 : 0.32) / camera.aspect) * 180) / Math.PI;
          camera.updateProjectionMatrix();
          renderer.setRenderTarget(target);
          renderer.render(scene, camera);
        }
        renderer.setRenderTarget(null);
        lastTick = tick;
        lastAspect = aspect;
      }
      renderer.autoClear = false;
      renderer.render(hud, screen);
      renderer.autoClear = true;
    },
    dispose() {
      for (const { target, pane } of views) {
        target.dispose();
        pane.material.dispose();
        pane.geometry.dispose();
      }
    },
  };
}
