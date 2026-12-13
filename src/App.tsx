import {PadEditor} from './PadEditor';
import {usePadProfile} from './padProfile';
import {hasUSB,togglePowerA,usePowerA} from './powera';
import type {PadStatus} from './gamepad';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import threeLaneStage from '../data/fixtures/stage.json';
import fourLaneStage from '../data/fixtures/stage-four-lane.json';
import { GotembaPreview } from './GotembaPreview';
import { laneLabel, prepareStage, qualifyingLanes, type Graph } from './model';
import {View} from './View';
import { RoadCanvas } from './road';
import { evaluate } from './scoring';
import { currentEntry, currentRoad, ENTRY_WINDOW_M, type Drive, type DriveEvent, type Settings, type TrafficLevel } from './sim';
import { useDrive } from './useDrive';

const trafficLabels: Record<TrafficLevel, string> = { low: '少ない', medium: 'ふつう', high: '多い' };
const formatter = new Intl.NumberFormat('ja-JP');
const time = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const meters = (value: number) => formatter.format(Math.ceil(Math.max(0, value)));
const stages = [threeLaneStage, fourLaneStage].map(raw => {
  try {
    return { raw, graph: prepareStage(raw) };
  } catch (error) {
    return { raw, error: error instanceof Error ? error.message : 'ステージを読み込めませんでした。' };
  }
});
type StageEntry = typeof stages[number];
const branchArrows = { left: '↖', straight: '↑', right: '↗' } as const;

function laneGuide(graph: Graph, edgeId: string, lanes: string[]) {
  const all = graph.edges.get(edgeId)!.lanes;
  if (all.length >= 4 && lanes.length > 1 && lanes.length < all.length) {
    if (lanes.every((id, index) => id === all[index])) return `左${lanes.length}車線`;
    if (lanes.every((id, index) => id === all[all.length - lanes.length + index])) return `右${lanes.length}車線`;
  }
  return lanes.map(id => laneLabel(graph, id)).join('・');
}

function branchGuides(graph: Graph, edgeId: string) {
  return graph.stage.goalEdgeIds.flatMap(id => {
    const lanes = qualifyingLanes(graph, edgeId, id);
    if (!lanes.length) return [];
    const branch = graph.edges.get(id)!;
    const [name, kind = ''] = branch.destination.value?.split(' / ', 2) ?? [id];
    const direction = branch.signDirection ?? (kind === '出口' ? 'left' : 'straight');
    return [{ id, name, kind, guide: laneGuide(graph, edgeId, lanes), arrows: lanes.map(() => branchArrows[direction]).join(' ') }];
  });
}

function Header({ page }: { page: string }) {
  return <header className="masthead">
    <div className="wordmark">
      <span className="mark" aria-hidden="true"><i /><i /><i /></span>
      <div><strong>HIGHWAY<span> LAB</span></strong><small>高速道路の予習</small></div>
    </div>
    <div className="breadcrumbs" aria-label="現在の画面"><span>架空練習</span><span aria-hidden="true">/</span><strong>{page}</strong></div>
  </header>;
}

function Provenance({ graph }: { graph: Graph }) {
  return <details className="provenance">
    <summary>出典・データ状態</summary>
    <div className="provenance-body">
      {graph.stage.sources.map(source => <p key={source.id}><strong>{source.name}</strong><br />作成 {source.date} · {source.license}</p>)}
      <p>信頼度ラベル <code>synthetic</code>（架空）</p>
      {graph.stage.issues.map(issue => <p key={issue}>{issue}</p>)}
    </div>
  </details>;
}

function StagePicker({ selected, select }: { selected: StageEntry; select: (entry: StageEntry) => void }) {
  return <fieldset>
    <legend>ステージ</legend>
    <div className="segmented stage-options">
      {stages.map(entry => <label className="choice traffic-choice" key={entry.raw.id}>
        <input type="radio" name="stage" value={entry.raw.id} checked={entry === selected} onChange={() => select(entry)} />
        <span>{entry.raw.title}</span>
      </label>)}
    </div>
  </fieldset>;
}

function PadInfo({status}:{status:PadStatus}){
  const {model,keycap:k}=usePadProfile();
  const {phase,message:usbMessage}=usePowerA();
  const active=phase==='ready'||phase==='waiting';
  const message={
    waiting:'パッドのボタンを押して接続',
    unavailable:'このブラウザではパッドを利用できません',
    lost:'パッド切断 · 再接続してボタンを押す',
    connected:model+' 接続中',
    unsupported:'標準配列のゲームパッドが必要です',
  }[status];
  return <div className="pad-info" data-state={status}>
    <div className="usb-row"><span role="status"><svg aria-hidden="true" width="23" height="19" viewBox="0 0 26 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M6 3 Q3 3 2 10 T5 17 L9 13 H17 L21 17 Q25 18 24 11 T20 3 Z"/><path d="M6 8h5M8.5 5.5v5M17 9h.1M20 6.5h.1"/>
    </svg>{active||phase==='opening'||phase==='closing'?usbMessage:message}</span>
    {status==='connected'&&<PadEditor/>}
    {hasUSB&&<button className="usb-link"  disabled={phase==='opening'||phase==='closing'} type="button" onClick={()=>void togglePowerA()}>{active?'USBを切断':'PowerA を接続'}</button>}</div>
    {phase==='error'&&<small role="alert">{usbMessage}</small>}
    {hasUSB&&!active&&phase!=='error'&&<small>有線のPowerAはテスト画面で切断し、Steamを終了してから接続</small>}
    {!hasUSB&&<small>PowerA のUSB接続にはGoogle Chromeを使用してください。</small>}
    {status==='connected'&&<small className="pad-menu-help">{k(12)}{k(13)} 項目 · {k(14)}{k(15)} 変更 · {k(0)} 決定 · {k(9)} 開始</small>}
  </div>
}

function StageIntro({ pad,graph, selectedStage, selectStage, settings, setSettings, start, error }: {
  pad:PadStatus; graph: Graph; settings: Settings; setSettings: (settings: Settings) => void;
  selectedStage: StageEntry; selectStage: (entry: StageEntry) => void;
  start: (settings: Settings) => boolean; error: string;
}) {
  const [seed, setSeed] = useState(String(settings.seed));
  const seeded = /^\d+$/.test(seed) && Number(seed) <= 0xFFFF_FFFF;
  const branches = branchGuides(graph, graph.stage.startEdgeId);
  const feeder = graph.merges.values().next().value;
  const fromFeeder = settings.startMode === 'feeder' && feeder;
  const mapLabel = fromFeeder ? '架空道路の俯瞰図。右側の連絡路から本線の右車線へ合流します。'
    : `架空道路の俯瞰図。${branches.map(branch => `${branch.guide}は${branch.name}の${branch.kind}へ進みます。`).join('')}`;
  const destinations = fromFeeder ? branches.filter(branch => graph.reachable.get(branch.id)?.has(fromFeeder.feederLaneId)) : branches;
  const selectStart = (startMode: Settings['startMode']) => {
    const goal = startMode && feeder ? branches.find(branch => graph.reachable.get(branch.id)?.has(feeder.feederLaneId)) : branches[0];
    if (goal) setSettings({ ...settings, startMode, goalEdgeId: goal.id });
  };
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  return <>
    <Header page="ステージ選択" />
    <main className="workspace intro">
      <div className="page-heading">
        <div>
          <p className="eyebrow">DRIVING SIMULATOR</p>
          <h1 ref={heading} tabIndex={-1}>分岐を予習する</h1>
          <p>{fromFeeder ? '本線の車との間隔を見ながら、左へ合流しましょう。' : '標識と周囲の車を見ながら、目的の方面につながる車線を選びましょう。'}</p>
        </div>
        <PadInfo status={pad} />
      </div>

      <div className="intro-grid">
        <section className="overview" aria-label="分岐のプレビュー">
          <div className="overview-map">
            <View graph={graph} quality={settings.quality} settingsGoal={settings.goalEdgeId}
              settingsStartLaneId={fromFeeder ? fromFeeder.feederLaneId : undefined} label={mapLabel} />
            <div className="map-caption">
              <span className="map-label">STAGE  /  {feeder ? '02' : '01'}</span>
              <h2>{graph.stage.title}</h2>
              {fromFeeder ? <span>右側の連絡路から出発</span> : <>
                <span>分岐まで {meters(graph.stage.junctions[0].distanceM)} m</span>
                {feeder && <span>左分岐の先に合流</span>}
              </>}
            </div>
          </div>
          <div className="map-legend"><span><i className="legend-car" />自車</span><span><i className="legend-car ai" />周辺車</span><span><i className="legend-route" />目的方面へ進める車線</span></div>
        </section>

        <section className="panel settings" aria-labelledby="settings-title">
          <h2 id="settings-title">練習設定</h2>
          <form onSubmit={event => {
            event.preventDefault();
            if (!seeded) return;
            const chosen = { ...settings, seed: Number(seed) };
            setSettings(chosen);
            start(chosen);
          }}>
            <StagePicker selected={selectedStage} select={entry => {
              setSeed(String(entry.raw.trafficSeed));
              selectStage(entry);
            }} />
            {feeder && <fieldset>
              <legend>出発位置</legend>
              <div className="segmented stage-options">
                <label className="choice traffic-choice"><input type="radio" name="start-mode" value="approach"
                  checked={!fromFeeder} onChange={() => selectStart(undefined)} /><span>分岐手前</span></label>
                <label className="choice traffic-choice"><input type="radio" name="start-mode" value="feeder"
                  checked={Boolean(fromFeeder)} onChange={() => selectStart('feeder')} /><span>右側の連絡路</span></label>
              </div>
            </fieldset>}
            <fieldset>
              <legend>目的方面</legend>
              <div className="destination-options">
                {destinations.map(branch => <label className="choice destination-choice" key={branch.id}>
                  <input type="radio" name="destination" value={branch.id} checked={branch.id === settings.goalEdgeId}
                    onChange={() => setSettings({ ...settings, goalEdgeId: branch.id })} />
                  <span className="choice-label"><strong>{branch.name} <span>{branch.kind}</span></strong>
                    <small>{fromFeeder ? '合流先の本線' : branch.guide}</small></span>
                </label>)}
              </div>
            </fieldset>
            <fieldset>
              <legend>画質</legend>
              <div className="segmented">{(['low','medium','high'] as const).map((quality,i)=>
                <label className="choice traffic-choice" key={quality}><input type="radio" name="quality" checked={(settings.quality??'medium')===quality}
                onChange={()=>setSettings({...settings,quality})}/><span>{['低','中','高'][i]}</span></label>)}</div>
            </fieldset>
            <fieldset>
              <legend>走行視点</legend>
              <div className="segmented stage-options">
                {[false,true].map(cockpit=><label className="choice traffic-choice" key={String(cockpit)}>
                  <input type="radio" name="perspective" checked={!!settings.cockpit===cockpit} onChange={()=>setSettings({...settings,cockpit})} />
                  <span>{cockpit?'運転席':'後方から追従'}</span>
                </label>)}
              </div>
            </fieldset>
            <fieldset className="traffic-field">
              <legend>交通量</legend>
              <div className="segmented">
                {(Object.entries(trafficLabels) as [TrafficLevel, string][]).map(([value, label]) =>
                  <label className="choice traffic-choice" key={value}>
                    <input type="radio" name="traffic" value={value} checked={settings.traffic === value}
                      onChange={() => setSettings({ ...settings, traffic: value })} />
                    <span>{label}</span>
                  </label>)}
              </div>
              <p className="difficulty">{fromFeeder
                ? {low:'本線の車に合わせて加速',medium:'車列の切れ目に合わせて合流',high:'続けて来る車を見て、次の間隔を判断'}[settings.traffic]
                : {low:'広い車間で基本操作を練習',medium:'後続車との速度差を見て車線変更',high:'周辺車のウインカーと速度差を見て判断'}[settings.traffic]}</p>
            </fieldset>
            <div className="setting-line">
              <div><strong>練習ナビ</strong><small>目的方面へ進める車線を表示</small></div>
              <button type="button" role="switch" aria-label="練習ナビ" aria-checked={settings.nav}
                onClick={() => setSettings({ ...settings, nav: !settings.nav })} className="switch">
                <span>{settings.nav ? 'ON' : 'OFF'}</span><i aria-hidden="true" />
              </button>
            </div>
            <label className="setting-line seed-line"><span>交通シード</span><input aria-invalid={!seeded} inputMode="numeric"
              onKeyDown={event=>{
                if(!event.altKey||!['ArrowLeft','ArrowRight'].includes(event.key))return;
                event.preventDefault();
                setSeed(String(Math.max(0,Math.min(0xffff_ffff,(seeded?Number(seed):0)+(event.key==='ArrowLeft'?-1:1)))));
              }} pattern="[0-9]+" value={seed} onChange={event => setSeed(event.target.value)} maxLength={10} /></label>
            {!seeded && <p className="field-error" role="alert">0〜4294967295 の整数を入力してください。</p>}
            {error && <p className="field-error" role="alert">{error}</p>}
            <button type="submit" className="primary start-button" disabled={!seeded}>練習を開始 <span aria-hidden="true">→</span></button>
          </form>
        </section>
      </div>

      <div className="stage-meta">
        <GotembaPreview />
        <Provenance graph={graph} />
      </div>
    </main>
    <Footer />
  </>;
}

function Footer() {
  return <footer className="footer"><span>HIGHWAY LAB</span><a href="./powera.html" target="_blank" rel="noreferrer">PowerA 入力テスト ↗</a><span>運転前の予習専用 · 実運転中は使用しないでください</span></footer>;
}

function GasButton({ name, keycap, value, controller }: {
  name: string; keycap: string; value: -1 | 1; controller: ReturnType<typeof useDrive>;
}) {
  const id = `pedal-${value}`;
  function press(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    controller.hold(id, value);
    controller.tap(value);
  }
  return <button type="button" className="control" style={{backgroundImage:'linear-gradient(90deg,'+(value>0?'#4a955b77':'#cc754d80')+' '+Math.max(0,controller.analog.current*value*100)+'%,transparent 0)'}} onPointerDown={press}
    onPointerUp={() => controller.hold(id, 0)} onLostPointerCapture={() => controller.hold(id, 0)}
    onPointerCancel={() => controller.hold(id, 0)} onClick={event => { if (event.detail === 0) controller.tap(value); }}>
    <kbd aria-hidden="true">{keycap}</kbd>{name}
  </button>;
}

function Driving({ drive, controller }: { drive: Drive; controller: ReturnType<typeof useDrive> }) {
  const {keycap:k}=usePadProfile();
  const usingPad=controller.pad==='connected';
  const power=usePowerA();
  const road = currentRoad(drive);
  const goal = drive.graph.edges.get(drive.settings.goalEdgeId)!;
  const junction = drive.graph.stage.junctions.find(item => item.edgeId === road.id && item.distanceM >= drive.s);
  const merge = drive.graph.merges.get(road.id);
  const entry = currentEntry(drive);
  const remaining = junction ? junction.distanceM - drive.s : road.lengthM - drive.s;
  const recommended = qualifyingLanes(drive.graph, road.id, goal.id);
  const latest = drive.logs.filter(event=>event.kind!=='traffic-change').at(-1);
  const warning = latest?.severity === 'caution' && drive.tick - latest.tick <= 100 ? latest : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const pauseDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (controller.pauseReason && !pauseDialog.current?.open) pauseDialog.current?.showModal();
  }, [controller.pauseReason]);
  const navText = entry ? (entry.approvedTick !== null && drive.speed < .5
    ? '間隔を見ながら加速して進みます' : '加速しながら、本線を走る前後の車との間隔を見ます')
    : merge ? (drive.laneId === merge.sharedLaneId ? '合流車との車間を確認' : '右側から合流車が来ます')
    : !junction ? '現在の方面を維持' : recommended.includes(drive.laneId)
    ? '現在の車線で進めます'
    : laneGuide(drive.graph, road.id, recommended) + 'が目的方面につながります';
  const entryStatus = entry?.approvedTick != null ? '合流を選択済み'
    : remaining <= 1 && drive.speed < .5 ? '連絡路で待機中'
      : remaining <= ENTRY_WINDOW_M ? '車間を見て合流を判断' : '本線の流れを確認';

  return <>
    <Header page="走行中" />
    <main className="workspace driving">
      <div className="drive-heading">
        <div><p className="eyebrow">今回の目的方面</p><h1 ref={heading} tabIndex={-1}>{goal.destination.value}</h1></div>
        <div className="drive-clock"><span>走行時間</span><strong>{time(drive.tick / 20)}</strong></div>
      </div>
      <div className="narrow-notice">狭い画面では下の操作ボタンを使って走行できます。</div>

      <div className="drive-grid">
        <section className="drive-board" aria-label="走行ビュー">
          <div className="drive-map">
            <View graph={drive.graph} drive={drive} label="進行方向を上に表示した走行中の道路。黄色が自車。" />
            <div className="road-signs" aria-label="簡略標識">
              {junction ? branchGuides(drive.graph, road.id).map(branch => <div className="road-sign" key={branch.id}>
                <strong>{branch.name}</strong><span>{branch.kind}</span><b aria-hidden="true">{branch.arrows}</b>
              </div>) : entry ? <div className="road-sign passed">
                <strong>連絡路から本線へ</strong><span>{entryStatus}</span>
              </div> : merge ? <div className="road-sign passed">
                <strong>右から合流</strong><span className="merge-car-key">水色が合流車</span>
              </div> : <div className="road-sign passed"><strong>{road.destination.value}</strong><b aria-hidden="true">↑</b></div>}
            </div>
            {drive.signal&&<div className="indicator" data-lit={drive.tick%14<7}>{drive.signal<0?'◀ 左合図':'右合図 ▶'}</div>}
            <div className="map-warning" role="status">{warning && <span><b aria-hidden="true">!</b> {warning.message}</span>}</div>

          </div>
          <div className="controls" aria-label="走行操作">
            <button type="button" className="control" onClick={() => controller.changeLane(-1)}><kbd aria-hidden="true">{usingPad?k(14):'←'}</kbd>{entry ? '合流する' : '左へ'}</button>
            <button type="button" className="control" onClick={() => controller.changeLane(1)}><kbd aria-hidden="true">{usingPad?k(15):'→'}</kbd>右へ</button>
            <GasButton name="加速" keycap={usingPad?k(7):'↑'} value={1} controller={controller} />
            <GasButton name="減速" keycap={usingPad?k(6):'↓'} value={-1} controller={controller} />
            <button type="button" className="control pause-button" onClick={() => controller.pauseFor('操作で一時停止しました。')}>
              <kbd aria-hidden="true">{usingPad?k(9):'Space'}</kbd>一時停止
            </button>
          </div>
        </section>

        <aside className="drive-aside" aria-label="走行情報">
          <section className="panel instrument distance">
            <span>{junction ? '次の分岐まで' : merge || entry ? '合流まで' : '練習区間の終了まで'}</span>
            <div data-testid="distance"><strong>{meters(remaining)}</strong> <small>m</small></div>
            <div className="distance-track"><i style={{ width: Math.min(100, drive.s / road.lengthM * 100) + '%' }} /></div>
          </section>
          <section className="panel instrument speed">
            <span>現在速度</span><div><strong>{Math.round(drive.speed * 3.6)}</strong> <small>km/h</small></div>
            <p><b className="speed-sign">{road.speedKmh.value ?? '—'}</b>{road.speedKmh.value === null ? '制限速度 不明' : '練習用制限速度'}</p>
          </section>
          <section className="panel instrument lane-instrument">
            <div className="lane-heading"><span>現在の車線</span><strong data-testid="current-lane">{laneLabel(drive.graph, drive.laneId)}</strong></div>
            <div className="lanes" aria-hidden="true">{road.lanes.map(id =>
              <span className={id === drive.laneId ? 'ego-lane' : drive.settings.nav && recommended.includes(id) ? 'recommended-lane' : ''} key={id}>
                {id === drive.laneId ? '■' : '↑'}
              </span>)}</div>
            <strong className="nav-label">{drive.settings.nav ? 'ナビ ON' : 'ナビ OFF'}</strong>
            {drive.settings.nav && <p>{navText}</p>}
          </section>
        </aside>
      </div>
      <div className="drive-meta"><p>{usingPad ?
        <span className="pad-help">{power.phase==='ready'?'PowerA · ':''}左スティック / {k(14)}{k(15)}で{entry?'合流を判断':'車線変更'} · 右スティック 左右確認 · {k(4)} / {k(5)} 合図 · <b>{k(3)}</b> 視点 · <b>{k(2)}</b> 俯瞰</span>
        : entry ? '← / Aで合流を判断 · ↑ / Wで加速 · Space / Escで一時停止' : '矢印キー / WASDで操作 · Space / Escで一時停止'}</p><Provenance graph={drive.graph} /></div>
    </main>
    {controller.pauseReason && <dialog ref={pauseDialog} className="panel pause-modal" aria-labelledby="pause-title"
      onCancel={event => { event.preventDefault(); controller.resume(); }}>
      <p className="eyebrow">架空練習</p><h2 id="pause-title">一時停止中</h2><p>{controller.pauseReason}</p>
      {(hasUSB||usingPad)&&<PadInfo status={controller.pad}/>}
      {usingPad && <p className="pad-help">{k(0)} / {k(9)} 再開 · {k(1)} ステージ選択</p>}
      <button type="button" autoFocus className="primary" onClick={controller.resume}>走行を再開</button>
      <button type="button" className="secondary" onClick={controller.reset}>ステージ選択へ</button>
    </dialog>}
  </>;
}

const labels: Record<DriveEvent['kind'], string> = {
  signal:'方向指示', 'traffic-change': '周辺車', change: '車線変更', denied: '変更拒否', warning: '注意', headway: '車間', speed: '速度', rough: '操作',
  branch: '分岐', 'wrong-branch': '経路', merge: '合流', 'merge-gap': '合流', 'merge-brake': '合流手前',
  finish: '完走', end: '終了', collision: '接触',
  'entry-accelerate': '加速', 'entry-choice': '合流判断', 'entry-denied': '見送り', 'entry-wait': '待機', 'entry-merged': '合流',
};

function ReviewMetrics({ event }: { event: DriveEvent }) {
  const metrics = event.metrics;
  if (!metrics) return null;
  if (!event.kind.startsWith('entry-')) {
    if (metrics.gapM === undefined) return null;
    return <small>{event.kind === 'merge' || event.kind === 'merge-gap' ? '合流車との車間' : '車間'} {meters(metrics.gapM)} m</small>;
  }
  const info: string[] = [];
  if (metrics.remainingM !== undefined) info.push(`合流まで ${meters(metrics.remainingM)} m`);
  if (metrics.speedKmh !== undefined) info.push(`速度 ${Math.round(metrics.speedKmh)} km/h`);
  if (metrics.mainlineSpeedKmh !== undefined) info.push(`近い本線車 ${Math.round(metrics.mainlineSpeedKmh)} km/h`);
  if (metrics.projected || event.kind === 'entry-merged' || metrics.frontGapM !== undefined || metrics.rearGapM !== undefined) {
    const gap = (value: number | undefined) => value === undefined ? '近い車なし' : `${meters(value)} m`;
    const label = metrics.projected ? '予測車間' : event.kind === 'entry-merged' ? '通過時の車間' : '合流点での車間';
    info.push(`${label} 前方 ${gap(metrics.frontGapM)} / 後方 ${gap(metrics.rearGapM)}`);
  }
  if (metrics.accelerationS !== undefined) {
    const delta = Math.round(metrics.speedChangeKmh);
    info.push(`加速操作 ${metrics.accelerationS.toFixed(1)} 秒 · 開始時から ${delta > 0 ? '+' : ''}${delta} km/h`);
  }
  if (metrics.decisionS !== undefined) info.push(`判断から合流 ${metrics.decisionS.toFixed(1)} 秒`);
  return <small>{info.map(line => <span className="review-metric" key={line}>{line}</span>)}</small>;
}
function outcomeCopy(drive: Drive, score: ReturnType<typeof evaluate>) {
  if (drive.status === 'arrived') return '目的方面の練習区間を走り切りました。タイムラインで走行中の判断を振り返れます。';
  if (drive.status === 'collision') return '車両の接触で練習を終了しました。タイムラインで前後の状況を確認できます。';
  if (drive.status === 'ended') return '選んだ車線の先に連続する走行区間がなかったため、練習を終了しました。';
  const actual = currentRoad(drive).destination.value;
  const goal = drive.graph.edges.get(drive.settings.goalEdgeId)?.destination.value;
  const passedExit = goal?.endsWith(' / 出口') && actual?.endsWith(' / 本線');
  if (passedExit) return score.safetyPass
    ? '出口を通過し、本線を維持しました。次は分岐までの距離と出口車線を早めに確認しましょう。'
    : '出口を通過し、本線側で練習を終了しました。タイムラインで車線変更や車間を確認しましょう。';
  return `${actual ? `「${actual}」` : '目的とは異なる方面'}で練習区間を走り切りました。次は分岐前の標識で車線を確認しましょう。`;
}

function Results({ pad, drive, retry, reset }: { pad:PadStatus; drive: Drive; retry: () => void; reset: () => void }) {
  const {keycap:k}=usePadProfile();
  const score = evaluate(drive);
  const important = drive.logs.find(e=>e.severity==='critical') ?? drive.logs.find(event => event.severity !== 'info') ?? drive.logs.at(-1);
  const [selected, setSelected] = useState(important);
  const title = { arrived: '目的方面に到達', missed: '目的と異なる方面を走行', ended: '練習を終了', collision: '接触で練習を終了' }[drive.status as Exclude<Drive['status'], 'running'>];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);

  const warnings=drive.logs.filter(e=>e.severity!=='info');
  const [filter,setFilter]=useState<'all'|'warning'|'self'>('all');
  const personal=drive.logs.filter(e=>e.kind!=='traffic-change');
  const shown=filter==='warning'?warnings:filter==='self'?personal:drive.logs;
  const current=selected?shown.indexOf(selected):-1;
  const history=drive.history??[];
  const speed=selected?history[selected.tick]?.speed:undefined;
  const peak=Math.max(100,Math.ceil(drive.speedPeak*3.6/20)*20);
  const coords=(tick:number)=>[tick/Math.max(1,drive.tick)*480,62-56*(history[tick]?.speed??0)/peak];
  const path=history.flatMap((_,i)=>i%4===0||i===drive.tick?[coords(i).join(',')]:[]).join(' ');
  const list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const box=list.current,button=box?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(!box||!button)return;
    if(button.offsetTop<box.scrollTop||button.offsetTop+button.offsetHeight>box.scrollTop+box.clientHeight)
      box.scrollTop=button.offsetTop-12;
  },[selected,filter]);
  const weakest=score.categories.reduce((a,b)=>a.max-a.score>=b.max-b.score?a:b);
  const advice:Partial<Record<DriveEvent['kind'],string>>={
    denied:'左右のミラーで後続車を確認し、車間が広がってから車線を変えてみましょう。',
    headway:'前の車に近づく前にアクセルを緩め、車間の変化を見てみましょう。',
    speed:'速度計と練習用の制限速度を見比べ、早めに速度を調整しましょう。',
    'wrong-branch':'案内標識が見えたら、目的方面へ続く車線を確認しましょう。',
    rough:'前の車の減速を見て、早めにアクセルを緩めてみましょう。',
    collision:'接触の直前を選び、速度と周辺車の動きを確認しましょう。',
    'entry-denied':'本線の車列を見て、次に入れる間隔がいつ来るか考えてみましょう。',
    'merge-gap':'合流車が近づく前から、速度と車間の変化を見てみましょう。'
  };
  const focus=drive.status==='collision'?'collision':weakest.score<weakest.max?weakest.kind:warnings[0]?.kind;
  const tip=focus?(advice[focus]??'注意の場面を選び、直前の速度と車線を確認しましょう。'):'今回の走りを基準に、交通シードを変えて別の車列でも試しましょう。';
  const goal=drive.graph.edges.get(drive.settings.goalEdgeId)?.destination.value;
  const groups=[['all','すべて',drive.logs],['warning','要確認',warnings],['self','周辺車を除く',personal]] as const;
  return <>
    <Header page="振り返り" />
    <main className="workspace results">
      <div className="page-heading">
        <div><p className="eyebrow">走行レポート / {drive.graph.stage.title}</p>
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          <p>{score.routeReached?goal:'目標 '+goal} · {time(drive.tick/20)} · 交通量 {trafficLabels[drive.settings.traffic]} · シード {drive.settings.seed} · ナビ {drive.settings.nav?'ON':'OFF'}{drive.entry?' · 右側の連絡路から出発':''}</p>
        </div>
        <div className="result-actions"><button type="button" className="primary" onClick={retry}>同じ条件で再挑戦</button>
          <button type="button" className="secondary" onClick={reset}>ステージ選択へ</button></div>
      </div>
      {pad==='connected'&&<p className="pad-help results-help">{k(12)}{k(13)} 判断を移動 · {k(14)}{k(15)} 絞り込み · {k(2)} 採点の内訳 · {k(0)} 再挑戦 · {k(1)} ステージ選択</p>}
      {!score.routeReached&&<p className="outcome">{outcomeCopy(drive,score)}</p>}
      <section className="panel recap" aria-label="評価の概要">
        <div className="points">
          <div className="gauge">
            <svg viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="49" stroke="#334249"/>
              <circle cx="55" cy="55" r="49" pathLength="100" stroke="var(--active)" strokeDasharray={score.total+' 100'}/></svg>
            <strong>{score.total}</strong><small>/ 100</small>
          </div>
          <div><b>学習スコア</b>
            <span className={score.safetyPass?'pass':'check'}>安全面 {score.safetyPass?'合格':'要振り返り'}</span>
            <strong>{score.safety} <small>/ 75</small></strong>
          </div>
        </div>
        <dl className="bars">{score.categories.map(c=><div key={c.kind}>
          <dt>{c.label}</dt><dd><i><i style={{width:100*c.score/c.max+'%',background:c.score===c.max?'var(--active)':'var(--gold)'}}/></i>
          <span>{c.score} <small>/ {c.max}</small></span></dd></div>)}</dl>
        <div className="coach">
          <span>次の練習</span><h2>{focus===weakest.kind?weakest.label:focus?labels[focus]:'交通条件を変えて挑戦'}</h2>
          <p>{tip}</p>
        </div>
      </section>
      <div className="report-grid">
        <section className="panel timeline">
          <h2>判断のタイムライン</h2>
          <div className="filters">{groups.map(([id,name,items])=><button key={id} type="button" disabled={!items.length}
            aria-pressed={filter===id} onClick={()=>{setFilter(id);if(!selected||!items.includes(selected))setSelected(items[0])}}>
            {name} <b>{items.length}</b></button>)}</div>
          <div className="timeline-list" ref={list}>
            {shown.map(event=><button key={drive.logs.indexOf(event)} className="timeline-event" type="button"
              aria-pressed={selected===event} onClick={()=>setSelected(event)}>
              <time>{time(event.timeS)}</time><span className={'event-type '+event.severity}>{labels[event.kind]}</span>
              <span><span>{event.message}</span><ReviewMetrics event={event}/></span>
            </button>)}
          </div>
        </section>
        <section className="panel event-map" aria-label="イベントの位置">
          <div className="event-caption" aria-live="polite">
            <div><span>{selected&&time(selected.timeS)} {selected&&labels[selected.kind]}</span>
              <strong>{selected?drive.graph.edges.get(selected.edgeId)?.destination.value+' · 区間内 '+meters(selected.distanceM)+' m':'イベントなし'}</strong></div>
            <div className="steps">
              <button aria-label="前の判断" disabled={current<=0} onClick={()=>setSelected(shown[current-1])}>‹</button>
              <small>{current+1} / {shown.length}</small>
              <button aria-label="次の判断" disabled={current<0||current>=shown.length-1} onClick={()=>setSelected(shown[current+1])}>›</button>
            </div>
          </div>
          <div className="event-map-view">
            <RoadCanvas graph={drive.graph} history={history} event={selected} label="架空ステージの全体図と選択したイベント位置"/>
            <small>走行軌跡</small>
          </div>
          {selected&&speed!==undefined&&<div className="speed-plot">
            <div><span>速度の推移</span><strong>{Math.round(speed)} <small>km/h</small></strong></div>
            <svg viewBox="0 0 480 66" preserveAspectRatio="none" role="img" aria-label={'選択時の速度 '+Math.round(speed)+' km/h'}>
              <defs><linearGradient id="mint" x2="0" y2="1"><stop stopColor="#83e8b3" stopOpacity=".33"/><stop offset="1" stopColor="#83e8b3" stopOpacity=".02"/></linearGradient></defs>
              <polygon points={'0,66 '+path+' 480,66'} fill="url(#mint)"/>
              <polyline points={path} fill="none" stroke="#91e3b7" strokeWidth="2"/>
              <path d={'M'+coords(selected.tick)[0]+' 0v66'} stroke="#ffcf75" strokeDasharray="3 2"/>
              <circle cx={coords(selected.tick)[0]} cy={coords(selected.tick)[1]} r="5" fill="#ffcf75" stroke="#1a2227" strokeWidth="2"/>
            </svg><div><small>00:00</small><small>{time(drive.tick/20)}</small></div>
          </div>}
        </section>
      </div>
      <details className="panel score-details"><summary>採点の内訳</summary>
        <dl>{score.categories.map(c=><div key={c.kind}><dt>{c.label}</dt><dd>{c.count} 件 −{c.max-c.score} 点</dd></div>)}</dl>
        <p>安全面は車線変更・車間距離・速度管理の合計です。75点中60点以上で合格。接触があった場合は要振り返りです。経路未達の場合は経路選択からさらに5点引きます。各項目の下限は0点です。</p>
      </details>
    </main>
    <Footer/>
  </>;
}


export default function App() {
  const [selected, setSelected] = useState(stages[0]);
  const graph = selected.graph;
  const [settings, setSettings] = useState<Settings>({
    goalEdgeId: selected.raw.goalEdgeIds[0],
    traffic: 'low',
    seed: selected.raw.trafficSeed,
    nav: true,
  });
  const controller = useDrive(selected.raw);
  function selectStage(entry: StageEntry) {
    controller.reset();
    setSelected(entry);
    setSettings(current => ({ ...current, goalEdgeId: entry.raw.goalEdgeIds[0], seed: entry.raw.trafficSeed, startMode: undefined }));
  }
  if (!graph) return <><Header page="データエラー" /><main className="workspace">
    <h1>ステージを開けません</h1><p role="alert">{selected.error}</p>
    <StagePicker selected={selected} select={selectStage} />
  </main></>;
  const { drive } = controller;
  if (!drive) return <StageIntro pad={controller.pad} graph={graph} selectedStage={selected} selectStage={selectStage}
    settings={settings} setSettings={setSettings} start={controller.start} error={controller.error} />;
  if (drive.status === 'running') return <Driving drive={drive} controller={controller} />;
  return <Results pad={controller.pad} drive={drive} retry={() => controller.start(drive.settings)} reset={controller.reset} />;
}
