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

### 怎麼重新產生子集

`iansui-subset-chars.txt` 是這個網站**實際會用到手寫字型的字**。清單是量出來的，
不是憑印象列的：用 Playwright 走過所有畫面（14 局隨機劇情＋機率頁＋開場＋
「真的要考」的每個分頁），把 `getComputedStyle(el).fontFamily` 以 `Iansui` 開頭的
元素裡的文字全部蒐集起來，再跟手動列的固定字（標題、數字、標籤）取聯集。
量測抓到 40 個手動列會漏掉的字（颱風、台南、高雄、☕🍚 等）。

改到會出現在手寫字型元素的新字串時，要重跑一次，不然那幾個字會掉回系統字型。

```
pyftsubset iansui.ttf --text-file=iansui-subset-chars.txt --flavor=woff2 \
  --output-file=iansui-subset.woff2 --layout-features='' --no-hinting --desubroutinize
```

手邊沒有完整的 ttf 時（2026-12-25 的做法）：npm 套件 `@fontsource/iansui`（同樣是 1.012 版、OFL 1.1）的
`iansui-chinese-traditional-400-normal.woff2` 有常用字，但**沒有全形標點**，不能整個換掉。用 pyftsubset 只取出
缺的字，再用 `fontTools.merge` 併進現有的子集，行高數值照舊檔。

改完字型檔，`night.html` 和 `style.css` 的 `?v=` 要一起加一（Cloudflare 會把
靜態檔在瀏覽器留 4 小時，不換版號使用者看到的還是舊的）。
