# HIGHWAY LAB の素材と権利

オリジナルのコード・モデル・画像・練習データには、このリポジトリ独自の再配布ライセンスをまだ設定していません。以下の第三者素材とライブラリにはそれぞれの条件が適用されます。

## 素材

- 路面の色、法線、粗さは [Poly Haven / Asphalt 02](https://polyhaven.com/a/asphalt_02)。
- 地表は [Poly Haven / Grass Path 2](https://polyhaven.com/a/grass_path_2)。
- 空と環境光は [Poly Haven / Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)。
- 上記テクスチャと HDR は [Poly Haven の CC0 素材](https://polyhaven.com/license)です。
- 樹木・山並みの画像は生成AIで制作しました。車両形状は art/fastback.py で生成します。
- プレイ用道路と監査サンプルは架空のデータです。御殿場JCTは参考情報のみで、ゲーム内に出典リンクがあります。[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
- Xbox、PowerA は対応機器の識別のために記載しています。メーカー公式製品ではありません。

## ソフトウェア

実行時の依存関係は Three.js、React、React DOM、Scheduler、Ajv、fast-uri、fast-deep-equal、json-schema-traverse、require-from-string です。ビルド時に各パッケージのライセンス全文を dist/NOTICE.txt と単体HTML内のコメントに含めます。WebUSBの入力形式は [Linux xpad の公開実装](https://github.com/torvalds/linux/blob/master/drivers/input/joystick/xpad.c)を参照しています。
