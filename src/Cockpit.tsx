import { mirrors } from './mirrors';
import { displayDrive, trafficPose } from './geometry';
import { type Drive } from './sim';

export function Cockpit({ drive }: { drive: Drive }) {
  const {
    point: [x, y],
    vector: [dx, dy],
  } = displayDrive(drive, undefined, 1)!;
  const nearby = new Set<number>();
  for (const car of drive.traffic) {
    const {
      point: [a, b],
    } = trafficPose(drive.graph, car, car.s);
    const across = (a - x) * dy - (b - y) * dx,
      along = (a - x) * dx + (b - y) * dy;
    if (Math.abs(across) > 1.25 && Math.abs(across) < 5.6 && along > -10 && along < 4)
      nearby.add(Math.sign(across));
  }
  const speed=Math.round(drive.speed*3.6);
  return (
    <div className="cockpit">
      <div className="pillar left-post" />
      <div className="pillar right-post" />
      {mirrors.map(({ label, side, left, top, width, height }) => (
        <div
          key={label}
          role="img"
          aria-label={label + (nearby.has(side) ? '・側方に車あり' : '')}
          className={'glass mirror-' + side}
          style={{
            left: left * 100 + '%',
            top: top * 100 + '%',
            width: width * 100 + '%',
            height: height * 100 + '%',
          }}
        >
          {nearby.has(side) && <span className="side-alert">!</span>}
        </div>
      ))}
      <svg viewBox="-360 0 720 170" className="cluster" aria-label={speed+' km/h'}>
        {[-1,1].map(side=><g key={side} transform={'translate('+side*175+' 118)'}>
          <circle r="94" fill="#0c1722" stroke="#506173" strokeWidth="3"/>
          {Array.from({length:41},(_,i)=><line key={i} transform={'rotate('+(i*5-100)+')'}
            y1="-88" y2={i%5?-81:-73} stroke={i>34?'#fa8652':'#cde2e8'} strokeWidth={i%5?1.6:3}/>)}
          {[0,2,4,6,8].map(n=><text key={n} x={Math.sin((n-4)*.436)*59} y={5-Math.cos((n-4)*.436)*59} fontSize="15">{side<0?n*20:n*10}</text>)}
          <path fill="#ffad46" d="M-4 5L0 -79L4 5Z" transform={'rotate('+(-100+Math.min(200,side<0?speed*1.25:drive.tick*.05/80*200))+')'}/>
          <circle r="8" fill="#a5b6bb"/>
          <text y="32" fontSize="15">{side<0?'km/h':'秒'}</text>
        </g>)}
        <text y="63" fontSize="18" fill="#aceda6">D</text>
        <text y="120" fontSize="62" fontWeight="bold">{speed}</text>
        <text y="145" fontSize="18">km/h</text>
      </svg>
    </div>
  );
}
