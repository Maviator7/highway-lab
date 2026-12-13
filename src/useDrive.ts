import {useGamepad} from './gamepad';
import {displayDrive} from './geometry';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DT, newDrive, step, type Direction, type Drive, type Settings, type TickInput } from './sim';

const steering = new Map<string, Direction>([['ArrowLeft', -1], ['a', -1], ['ArrowRight', 1], ['d', 1]]);
const acceleration = new Map<string, -1 | 1>([['ArrowUp', 1], ['w', 1], ['ArrowDown', -1], ['s', -1]]);

export function useDrive(stage: unknown) {
  const [drive, setDrive] = useState<Drive | null>(null);
  const [pauseReason, setPauseReason] = useState('');
  const [error, setError] = useState('');
  const active = drive?.status === 'running';
  const samples=useRef<NonNullable<Drive['history']>>([]);
  const latest = useRef<Drive | null>(null);
  const pause = useRef('');
  const resetClock = useRef(false);
  const lanes = useRef<Direction | undefined>(undefined);
  const held = useRef(new Map<string, -1 | 1>());
  const analog=useRef(0);
  const steer=useRef(0),look=useRef(0),signal=useRef<Direction|0>(0);
  const pulse = useRef<-1 | 1 | undefined>(undefined);

  const clearInput = useCallback(() => {
    lanes.current = undefined;
    held.current.clear();
    analog.current=0;steer.current=look.current=signal.current=0;
    pulse.current = undefined;
    resetClock.current = true;
  }, []);

  const pauseFor = useCallback((reason: string) => {
    if (latest.current?.status !== 'running' || pause.current) return;
    clearInput();
    pause.current = reason;
    setPauseReason(reason);
  }, [clearInput]);

  const resume = useCallback(() => {
    if (document.hidden) return;
    clearInput();
    pause.current = '';
    setPauseReason('');
  }, [clearInput]);

  const start = useCallback((settings: Settings) => {
    try {
      const next = newDrive(stage, settings);
      clearInput();
      samples.current=[{point:displayDrive(next,undefined,1)!.point,speed:next.speed*3.6}];
      latest.current = next;
      pause.current = '';
      setPauseReason('');
      setError('');
      setDrive(next);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ステージを読み込めませんでした。');
      return false;
    }
  }, [stage, clearInput]);

  const reset = useCallback(() => {
    clearInput();
    latest.current = null;
    pause.current = '';
    setPauseReason('');
    setDrive(null);
    setError('');
  }, [clearInput]);

  const changeLane = useCallback((direction: Direction) => {
    if (!pause.current && latest.current?.status === 'running') lanes.current ??= direction;
  }, []);

  const hold = useCallback((id: string, value: -1 | 0 | 1) => {
    if (value === 0) held.current.delete(id);
    else if (!pause.current) held.current.set(id, value);
  }, []);

  const tap = useCallback((value: -1 | 1) => {
    pulse.current = value;
  }, []);

  const pad=useGamepad(!drive?'settings':!active?'review':pauseReason?'pause':'drive',{
    changeLane, pauseFor, resume, reset, pedal:(value,wheel,view,blink)=>{
      analog.current=value;steer.current=wheel;look.current=view;
      if(blink)signal.current=blink;
    }
  });

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (document.querySelector(".pad-editor[open]")) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,[contenteditable="true"]')) return;
      const current = latest.current;
      if (!current) return;
      if (current.status !== 'running') {
        if (key === 'r' && !event.repeat) start(current.settings);
        return;
      }
      if (key === 'Escape' || (key === ' ' && !target?.closest('button'))) {
        event.preventDefault();
        if (event.repeat) return;
        if (pause.current) resume();
        else pauseFor('操作で一時停止しました。');
        return;
      }
      if (pause.current) return;
      if ((key === 'y' || key === 'v') && !event.repeat && !event.isComposing) {
        document.querySelector<HTMLButtonElement>('.drive-map .seat-switch')?.click();
        return;
      }
      const direction = steering.get(key);
      const throttle = acceleration.get(key);
      if (direction !== undefined || throttle !== undefined) event.preventDefault();
      if (direction !== undefined && !event.repeat) changeLane(direction);
      if (throttle !== undefined) {
        hold(key, throttle);
        if (!event.repeat) tap(throttle);
      }
    }
    const keyup = (event: KeyboardEvent) =>
      hold(event.key.length === 1 ? event.key.toLowerCase() : event.key, 0);
    const blur = () => pauseFor('ウィンドウからフォーカスが外れました。');
    const visibility = () => {
      if (document.hidden) pauseFor('画面が非表示になりました。');
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [changeLane, hold, pauseFor, resume, start, tap]);

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last: number | null = null;
    let pending = 0;
    const run = (time: number) => {
      if (resetClock.current || pause.current || last === null) {
        pending = 0;
        last = time;
        resetClock.current = false;
      }
      const elapsed = Math.max(0, time - last);
      last = time;
      pending = elapsed <= 250 ? pending + elapsed : 0;
      let current = latest.current;
      let updated = false;
      while (!pause.current && current?.status === 'running' && pending >= DT * 1000) {
        const inputs = [...held.current.values()];
        const throttle = pulse.current === -1 || inputs.includes(-1) ? -1
          : analog.current<0 ? analog.current : pulse.current === 1 || inputs.includes(1) ? 1 : analog.current;
        const input: TickInput = { throttle, lane: lanes.current, steer:steer.current,look:look.current,signal:signal.current };
        signal.current=0;
        lanes.current = undefined;
        pulse.current = undefined;
        pending -= DT * 1000;
        current = step(current, input);
        samples.current.push({point:displayDrive(current,undefined,1)!.point,speed:current.speed*3.6});
        if(current.status!=='running')current.history=samples.current;
        updated = true;
      }
      if (updated && current) {
        latest.current = current;
        setDrive(current);
      }
      if (current?.status === 'running') frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return { drive, error, pad, analog, pauseReason, start, reset, pauseFor, resume, changeLane, hold, tap };
}
