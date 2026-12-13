# 公開手順

[ゲームを開く](https://maviator7.github.io/highway-lab/)

main がソース、gh-pages が公開用ビルドです。GitHub Pages の公開元は gh-pages のルートです。自動デプロイは未設定です。

更新時は Node.js 22 と Python 3.12 で npm ci、npm run verify を実行し、成功したら dist の内容を gh-pages のルートに反映します。公開後はゲーム開始と PowerA 入力テストへのリンクを確認してください。
