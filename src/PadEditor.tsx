import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {assign,defaults,layouts,names,normalized,sample,saveProfile,usePadProfile,type Profile} from './padProfile';

const actions=['決定・再挑戦','戻る','俯瞰・採点内訳','視点切替','左合図','右合図','減速','加速','','開始・一時停止','','','上','下','左へ','右へ'];
export function PadEditor(){
  const [open,setOpen]=useState(false);
  const {id}=usePadProfile();
  return <><button className="usb-link" type="button" onClick={()=>setOpen(true)}>パッド設定</button>
    {open&&id&&createPortal(<Editor key={id} close={()=>setOpen(false)}/>,document.body)}</>;
}
function Editor({close}:{close:()=>void}){
  const {id,model,profile}=usePadProfile();
  const [p,set]=useState(profile);
  const [message,tell]=useState('');
  const [raw,update]=useState(sample);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const timer=setInterval(()=>{
      if(sample)update({axes:[...sample.axes],buttons:sample.buttons.map(b=>({value:b.value,pressed:b.pressed,touched:b.touched}))});
    },50);
    return ()=>{clearInterval(timer);el.close()};
  },[]);
  const labels=names(model,p);
  const values=raw&&normalized(raw,p);
  function calibrate(center:boolean){
    if(!raw)return;
    const axes=p.center.map((_,i)=>raw.axes[i]||0);
    const pedals=[6,7].map(i=>raw.buttons[i]?.value??0);
    if(center){
      if(axes.some(v=>Math.abs(v)>.35)||pedals.some(v=>v>.3))return tell('スティックとトリガーを離してから再度測定してください。');
      set({...p,center:axes,rest:pedals});
      tell('中央とトリガーの静止位置を記録しました。');
    }else{
      if(pedals.some(v=>v<.5))return tell('左右のトリガーを両方とも半分以上押してください。');
      set({...p,peak:pedals});
      tell('トリガーの最大値を記録しました。');
    }
  }
  return <dialog ref={dialog} className="pad-editor" aria-labelledby="editor-title" onCancel={e=>{e.stopPropagation();e.preventDefault();close()}}
    onKeyDown={e=>e.stopPropagation()}>
    <header><div><small>{model} ／ {id.startsWith('usb:')?'WebUSB':'Gamepad API'}</small>
      <h2 id="editor-title">パッド設定</h2></div>
      <label>ボタン表記 <select value={p.layout} onChange={e=>set({...p,layout:e.target.value as Profile['layout']})}>
        {['自動',...Object.keys(layouts)].map(l=><option key={l}>{l}</option>)}</select></label></header>
    <section><h3>キーコンフィグ</h3><p>使用中のボタンを選ぶと割り当てが入れ替わります。押したボタンの項目が点灯します。</p>
      <div className="bindings">{actions.map((a,i)=>a&&<label key={a} data-on={!!values?.buttons[i]?.pressed}>{a}
        <select aria-label={a} value={p.map[i]} onChange={e=>set(assign(p,i,Number(e.target.value)))}>
          {labels.map((l,j)=><option key={j} disabled={!raw?.buttons[j]} value={j}>{l}</option>)}</select></label>)}</div>
    </section>
    <section><h3>キャリブレーション</h3>
      <div className="readings">{['左 X','左 Y','右 X','右 Y',labels[6],labels[7]].map((label,i)=>{
        const value=i<4?values?.axes[i]??0:values?.buttons[p.map.indexOf(i)]?.value??0;
        return <div key={i}>{label}<b>{Math.round(value*100)}%</b><meter min={i<4?-1:0} max={1} value={value}/></div>
      })}</div>
      <label>スティックの遊び {Math.round(p.zone*100)}%
        <input type="range" min="5" max="45" value={Math.round(p.zone*100)} onChange={e=>set({...p,zone:Number(e.target.value)/100})}/></label>
      <p>① 手を離して中央を記録 ② {labels[6]} と {labels[7]} を両方押し切ったまま最大値を記録</p>
      <button onClick={()=>calibrate(true)}>① 中央を記録</button> <button onClick={()=>calibrate(false)}>② 最大値を記録</button>
      <p role="status">{message||'設定はこのブラウザに機種ごとに保存されます。'}</p>
    </section>
    <footer><button onClick={()=>{set(defaults());tell('初期値に戻しました。保存すると反映されます。')}}>初期値に戻す</button>
      <button onClick={close}>キャンセル</button>
      <button className="apply" onClick={()=>{try{saveProfile(id,p);close()}catch{tell('保存できません。ブラウザのストレージ設定を確認してください。')}}}>保存</button></footer>
  </dialog>
}
