import { usePadProfile } from './padProfile';
import { assetsReady } from './surface';
import { useLayoutEffect, useState, useRef } from 'react';
import { Cockpit } from './Cockpit';
import { createScene } from './scene';
import { RoadCanvas } from './road';
import { type RoadView } from './geometry';
import { DT, type Drive } from './sim';

export function View(props: RoadView & { label: string }) {
  const pad = usePadProfile();
  const [cockpit, setCockpit] = useState(!!props.drive?.settings.cockpit);
  const seat = useRef(cockpit);
  useLayoutEffect(() => {
    seat.current = cockpit;
  }, [cockpit]);
  const [map, setMap] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const current = useRef({ props, previous: undefined as Drive | undefined, time: 0 });
  const running = !!props.drive;
  useLayoutEffect(() => {
    current.current = { props, previous: current.current.props.drive, time: performance.now() };
  }, [props]);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const fail = () => setFailed(true);
    let scene: ReturnType<typeof createScene>;
    try {
      scene = createScene(canvas, current.current.props);
    } catch {
      fail();
      return;
    }
    if (!scene) {
      fail();
      return;
    }
    canvas.addEventListener('webglcontextlost', fail);
    let frame = 0;
    const draw = (now: number) => {
      const { props, previous, time } = current.current;
      scene.paint(props.drive, previous, Math.max(0, Math.min(1, (now - time) / (DT * 1000))), seat.current);
    };
    const loop = (now: number) => {
      draw(now);
      if(running || !assetsReady()) frame = requestAnimationFrame(loop);
    };
    const resize = new ResizeObserver(() => draw(performance.now()));
    resize.observe(canvas);
    draw(performance.now());
    frame = requestAnimationFrame(loop);
    return () => {
      canvas.removeEventListener('webglcontextlost', fail);
      cancelAnimationFrame(frame);
      resize.disconnect();
      scene.dispose();
    };
  }, [running, map, failed, props.graph, props.quality, props.settingsGoal, props.settingsStartLaneId]);
  return (
    <>
      {map || failed ? (
        <RoadCanvas {...props} />
      ) : (
        <>
          <canvas
            ref={ref}
            role="img"
            className="road-canvas perspective"
            onDoubleClick={running ? () => setCockpit(v => !v) : undefined}
            aria-label={cockpit ? '運転席から見た前方の道路' : props.label.replace('俯瞰図', '3D表示')}
          />
          {props.drive && cockpit && <Cockpit drive={props.drive} />}
          {running && (
            <button className="seat-switch" type="button" aria-keyshortcuts="Y V"
              title="視点切替（Y キー・V キー・道路のダブルクリック）" onClick={() => setCockpit(v => !v)}>
              <kbd aria-hidden="true">{pad.id ? pad.keycap(3) : 'Y'}</kbd>{' '}
              {cockpit ? '追従視点' : '運転席'}
            </button>
          )}
          {running && !cockpit && (
            <div className="radar">
              <RoadCanvas {...props} radar label="自車の前後と隣の車線" />
            </div>
          )}
        </>
      )}
      {failed ? (
        <span className="camera">2D 表示</span>
      ) : (
        <button type="button" className="camera" onClick={() => setMap(!map)}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17" />
          </svg>
          {map ? '3Dに戻す' : '俯瞰に切替'}
        </button>
      )}
    </>
  );
}
