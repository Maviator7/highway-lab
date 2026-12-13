export function GotembaPreview() {
  return <section className="candidate panel" aria-labelledby="gotemba-preview-label">
    <details>
      <summary><strong id="gotemba-preview-label">御殿場JCTの分岐とデータ</strong></summary>
      <div className="candidate-body">
        <div className="candidate-scope">
          <p>御殿場IC側から東名下りで進入</p>
          <span className="candidate-status">実在走行は準備中</span>
        </div>
        <div className="candidate-grid">
          <figure className="candidate-figure">
            <figcaption>分岐直前の4車線 · 接続の概略</figcaption>
            <div className="candidate-lane-split">
              <div className="candidate-branch">
                <strong>E1A 新東名</strong>
                <span>静岡・名古屋方面</span>
                <div className="candidate-lane-pair" aria-hidden="true"><span>↖</span><span>↖</span></div>
                <b>左2車線</b>
              </div>
              <div className="candidate-branch">
                <strong>E1 東名</strong>
                <span>静岡・名古屋方面</span>
                <div className="candidate-lane-pair" aria-hidden="true"><span>↑</span><span>↑</span></div>
                <b>右2車線</b>
              </div>
            </div>
          </figure>
          <dl className="candidate-evidence">
            <div>
              <dt>車線のつながり</dt>
              <dd>左右の車線群が進む路線を確認。分岐の前後で個々の車線がつながる位置は照合中。</dd>
            </div>
            <div>
              <dt>新東名ランプの速度</dt>
              <dd>県警データの80 km/h（207119）は、分岐から約420 m〜2.41 kmに相当します。OSMの100 km/hと重なり、現地標識での切替位置は未確認です。</dd>
            </div>
            <div>
              <dt>進路変更</dt>
              <dd>映像で分岐の導流帯とランプ内の白い破線を確認。進路変更禁止の区間・対象車線は未確定です。</dd>
            </div>
          </dl>
        </div>
        <div className="candidate-sources" aria-label="御殿場JCTの出典">
          <span>確認日 <time dateTime="2026-12-11">2026年12月11日</time></span>
          <a href="https://www.c-nexco.co.jp/navi/jct_map/10.html" target="_blank" rel="noreferrer">NEXCOの案内標識</a>
          <a href="https://www.jartic.or.jp/service/opendata/" target="_blank" rel="noreferrer">JARTICの規制データ</a>
          <a href="https://www.openstreetmap.org/way/159646728/history" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
          <a href="https://www.youtube.com/watch?v=DzTM0sNIlS4&t=176s" target="_blank" rel="noreferrer">2025年1月の車載映像</a>
        </div>
      </div>
    </details>
  </section>;
}
