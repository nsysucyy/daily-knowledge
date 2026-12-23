# 第三方素材

這個資料夾裡的檔案不是我們寫的，照各自的授權重新散布。

## three.js

- 檔案：`three.module.js`、`three.core.js`
- 來源：https://github.com/mrdoob/three.js
- 授權：MIT，全文在 `three-LICENSE.txt`

## 芫荽 Iansui

- 檔案：`iansui-subset.woff2`
- 來源：https://github.com/ButTaiwan/iansui （版本 1.012）
- 授權：SIL Open Font License 1.1，全文在 `iansui-OFL.txt`
- 說明：這是**子集化**的檔案，只保留網站會用到的字，用
  `pyftsubset iansui.ttf --text-file=… --flavor=woff2 --layout-features='' --no-hinting --desubroutinize`
  產生。OFL 允許修改與重新散布，但衍生字型不可單獨販售，也不可使用保留字型名稱
  （Reserved Font Name）；這裡檔名已改成 `iansui-subset`，網頁 `font-family` 仍叫
  `Iansui` 只是本機別名，沒有對外發布新字型。
