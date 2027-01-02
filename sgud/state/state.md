# 狀態(現況)

> 只記現況,不寫過程(過程見 `../exp/experience.md`);規則細節見 `../rule/rulebook.md`.接續工作先讀本檔.

- 語料 wire 案處置(2026-12-16,r28a): `api-diagwire` 之「wire案歸類全集」對 wsemi 1.9.116 語料 wire 案 24 個全數歸類(DETAIL 9、BRIEF 1、REJECT 2〔T07 與 DETAIL 重疊〕、NA 13);新增之 R28(持有共用之連線資源之錯誤值)判不適用: 本套件之 reject 經 `maskDiagErr`,惟下層 level(classic-level 原生 LevelDB,內嵌式、無網路連線)之錯誤只有訊息、`code` 與 `cause`,不持有 agent、socket、Session、分派器(理由見帳本 R-DIAG-01).
- 語料 wire 案處置(2026-11-01,orm233): wsemi 1.9.36 之 A11(`genDiagFunLog` 之 `opt.safeKeys`)、C14(`getDiagBriefErr` 之 `types`)、U22(`getDiagSecrets` 之 `conns`)皆判不適用: `src/WOrmLevel.mjs` 只引入 `getDiag`(:23)與 `getDiagSecrets`(:24),兩者不引入 `genDiagFunLog`;宣告為 `paths`(`getStoragePaths`)、`codes:['level']`、`safeKeys:['mode']`(:154-157),無 `types`、`conns`.
- 本輪(om2118,2027-01-02,晚於 1.0.120;w-orm-lmdb、w-orm-lowdb、w-orm-postgresql 同時修正): 取不到訊息之錯誤其訊息一律為 `unknown error`(R-WRITE-ERR-01 規則 6);日期範圍之錯誤訊息內,資料鍵之 U+0085、U+200B、U+202E、U+2028 等換為 `?`(R-DATE-01);診斷輸出另遮正規化後與絕對之儲存路徑及 `url/db` 一層(R-DIAG-01);日期節點以 `isDate` 判定,路徑截尾用 `strTruncate`,`hasProtoName` 已刪(R-FIND-01).
  - 驗證: `npm test` 為 **6,335 passing / 210 pending / 0 failing**(含驗收時補之「常用字不遮蔽」1 案);四個測試檔對改前 `src` 有 154 案為紅;改前改後對拍 169 批 1,124 步,不同者只有拋出值取不到訊息之 24 步;改動行之機械變異 66 項殺 64,存活 2 項已補案而被殺.
  - 未涵蓋: 全套只於 Windows 執行;逐筆 `err` 為外來值者於公開介面走不到,以變體測.
- 前輪(so2061,2027-01-01,晚於 1.0.119;w-orm-lowdb 同改): `save` 更新既有列而合併後之列帶可呼叫之 `toJSON` 者,只執行一次,以實際存入之內容與現值比對,相同者不寫入(R-ROWKEY-01、R-SAMEJSON-01);`opt.url` 給相對路徑者於建構當時定案,其後切換工作目錄不影響(R-STOREOPT-01,`src/toAbsPath.mjs` 與 w-orm-lowdb 逐字相同).
  - 驗證: `npm test` 為 **6121 passing / 210 pending / 0 failing**(210 pending 為既有之 GridFS 案);`unit-jsonrow`、`unit-abspath` 對改前 `src` 為 22 failing;改動行之機械變異 36 項全殺,`toAbsPath.mjs` 定稿後另跑 13 項全殺,改回舊寫法 3 項皆轉紅;於副本建置之產物實跑相符(`toolg/gDistRollup.mjs` 之 `globals`、`external` 已補 `path`).依賴升為 wsemi 1.9.135 後主控另跑全套,案數與結果相同;相對路徑、經目錄連結之 `..` 與 `toJSON` 之執行次數另以獨立腳本於 Windows 與 Linux 核對相符.
  - 未涵蓋: 只於 Windows 執行;`toAbsPath` 於其他平台之分支以替換路徑模組驗.
- 更早(or1923,2026-12-30～31,晚於 1.0.118;w-orm-lowdb、w-orm-lmdb、w-orm-level、w-orm-mongodb 一致): `src/hasRows.mjs`、`src/copyBytes.mjs`、`src/hideAccessors.mjs`、`src/chkStoreOpt.mjs` 四檔與其測試於四套件逐位元組相同(統一規格 T15);內建型別不看標籤,帶欄位者亦不是一列;不能讀取之位元組值整批拒絕;不是一列之元素不複製、不讀取;`opt` 為內建型別之物件者拒絕.`save` 之程式未改(同批前筆無法序列化者、`BigInt` 之檢核原即合於規則),以測試釘住.
  - 驗證: `npm test` 為 **6089 passing / 210 pending / 0 failing**;改前改後對拍 300 組、4,200 個操作 0 處不同;機械變異 共用檔 335 項殺 327(其餘 6 項等價、2 項為懸置),`copyRows.mjs` 與 `cloneRows.mjs` 26 項全殺(同檔,於 w-orm-lmdb 執行).
  - 未涵蓋: 只於 Windows 執行;w-orm-postgresql、w-orm-reladb、w-orm-mdb 尚未套用共用檔.
- 更早(ka1773 與續輪 ka1773b,2026-12-28～29,晚於 1.0.117;w-orm-lowdb、w-orm-level、w-orm-lmdb 一致): 事件改經 wsemi `evEmit` 派發;批次內有不是一列之元素者整批拒絕;檢核與寫入皆不執行呼叫端之程式;他領域之 `Date`、`Map`、`ArrayBuffer` 等與本領域者結果相同.本套件另改條件以字串限定 `id` 者只讀取該些主鍵、`toJSON` 之輸出須保有同一 `id`、`BigInt` 於入口拒絕、開啟失敗與逾時之錯誤、`close()` 呼叫後之操作一律拒絕.皆見 `rulebook_evt.md` 與 README〈Breaking changes〉.
  - 驗證: `npm test` 為 **5922 passing / 210 pending / 0 failing**;改前改後對拍 ka1773 為 330 組、ka1773b 為 300 組有效輸入,皆 0 處不同;機械變異 ka1773 抽樣 60 項殺 59,等價 1;ka1773b 改動行 128 項殺 126,補案後轉被殺 2,逐處改回 27 項全殺;三套件共用四檔 100 項殺 94,補案後轉被殺 3,等價 2,懸置 1.
  - 量測(20,000 列): `select` 單一主鍵 216.1 → 0.59 毫秒,`$in` 100 個主鍵 357.6 → 2.54 毫秒,`delAll` 單一主鍵 279.9 → 1.52 毫秒.
  - 未涵蓋: 只於 Windows 實測;本輪未另派外審.
- 更早(oa1681b,2026-12-27;排程第 1681 項甲輪與其修正輪,三套件一致): 決定儲存位置之設定給了而無效者建構時拋錯,任一段以點結尾者同;輸入於呼叫當下複製;`save` 之 `option.autoInsert` 讀取即拋錯者整批拒絕;`change` 事件交 `res` 之複本;`cloneRows.mjs` 與 w-orm-lmdb 同一份,`Buffer` 不再與呼叫端共用記憶體.皆為破壞性變更,見 README 與帳本〈破壞性變更紀錄〉.
- 前次全套驗證(oa1681b,2026-12-27,晚於 1.0.114): `npm test` 為 **5698 passing / 210 pending / 0 failing**;`unit-storeopt`、`unit-copytime` 對改前 `src` 為 264 failing;改前改後對拍 1,200 組有效設定(6,058 次操作,含使用端回呼之次數與次序)0 處不同;逐行改壞 82 項皆抓到.只於 Windows 實測;本輪無外審.
- 前一次全套驗證(2026-12-26,`save` 以給了之欄整個取代,R-MERGETYPE-01 改寫,晚於 1.0.113): 2026-12-27 改內容比對後 `npm test` 為 **5223 passing / 210 pending / 0 failing**.改前改後比對: 5156 組新舊值中 341 組不同(有給之欄為陣列或物件而缺庫內內容者),17 組只差鍵序,餘 4798 組與 75 段操作序列 0 處不同.變異見 `rulebook_row.md`.
- 前一次全套驗證(2026-12-26,輸入之列五條規則與 `save` 之合併、比對、`autoInsert` 三條規則,晚於 1.0.112): `npm test` 於 wsemi 1.9.127 與未發布之 1.9.128 皆 **5201 passing / 210 pending / 0 failing**.改前改後比對: 五條規則 11010 案 0 處不同;三條規則 11166 案中 288 案不同,逐類核對皆為該三條規則所定者.變異見 `rulebook_row.md`.
- 前一次全套驗證(2026-12-16,r28a〔登錄 wire 案 R28,`src/` 0 改動〕,wsemi 1.9.116): `npm test`(單一 `quiet-run --lock`)**4981 passing / 210 pending / 0 failing**(8 分 14 秒,exit 0;210 pending 為既有之 GridFS 案;跟跑時 4980 passing / 1 failing,僅「wire案歸類全集」因 R28 未歸類).
- 前一次全套驗證(2026-12-10,ol1051〔第 1051 項②,配合 wsemi 1.9.112 之 `getDiag`〕,wsemi 1.9.112): `npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`,單一 `quiet-run --lock`)**4981 passing / 210 pending / 0 failing**(7 分 56 秒,exit 0;210 pending 為既有之 GridFS 案,名單與跟跑時相同;跟跑時 4979 passing / 2 failing,皆為 `api-diaglog`〈規則⑥〉之「console 拋錯後補寫」案,`src/` 只改 JSDoc 註);鑑別力(鏡像根對 wsemi `getDiag` 植入「恢復補寫」「不呼叫 console」): 新測試皆紅、舊測試對「恢復補寫」綠;mutcheck 改動行無可變異之語法點(0/0);`npx eslint` 改動檔 0 error;private-guard CLEAN.
- 前一次全套驗證(2026-11-26,olv492k〔第 492 項批 10 下游連動〕,wsemi 1.9.79): `mocha --parallel "test/*.test.mjs" --timeout 180000`(同 `npm test`,於單一 `quiet-run --lock` 內)**4981 passing / 210 pending / 0 failing**(8 分 12 秒,exit 0;210 pending 為既有之 GridFS 案;跟跑時 4972 passing / 5 failing,皆為本次改寫之 `unit-probe-readable` 對照案,`src/` 未改);變異(wsemi `readKeys` 退回只讀字串鍵之描述子,鏡像根注入): 新測試紅 4、改前之測試檔全綠 171/171、改前之測試檔對 1.9.79 紅 5;`npx eslint` 改動檔 0 error;private-guard CLEAN.
- 前一次全套驗證(2026-11-20,olv569〔第 569 項〕,wsemi 1.9.70): `mocha --parallel "test/*.test.mjs" --timeout 180000`(同 `npm test`,於單一 `quiet-run --lock` 內)**4977 passing / 210 pending / 0 failing**(9 分 51 秒,exit 0;210 pending 為既有之 GridFS 案);修前紅(最終測試對修前 `src`)5 檔 1083 案中紅 217;變異 16/16 轉紅(基準 428/428 綠);`npx eslint` 改動檔 0 error;private-guard CLEAN.
- 前一次全套驗證(2026-11-20,oro557b2〔第 557 項對齊輪〕,wsemi 1.9.70): `npm test`(`quiet-run --lock`)**4725 passing / 210 pending / 0 failing**(8 分 45 秒,exit 0;210 pending 為既有之 GridFS 案);修前紅(最終測試對修前 `src`)6 檔 1008 案中紅 398;變異新增 33/33 + 既有 R1 9/9、R2 13/14(R2-14 僅原始碼文字鎖定案可殺);`npx eslint` 改動檔 0 error;private-guard CLEAN.
- 前一次全套驗證(2026-11-20,oro557b,wsemi 1.9.70): 4498 passing / 210 pending / 0 failing(8 分 25 秒).

## 功能現況

| 功能 | 狀態 | 規則帳本 | 測試檔 |
|---|---|---|---|
| 條件(find)白名單與轉譯(`select`/`delAll`) | 已套 | R-FIND-01、R-FIND-02 | `unit-find-whitelist`、`unit-selectbypk`、`unit-delall` |
| 寫入數據之 Date 範圍檢核 | 已套 | R-DATE-01 | `unit-date-write` |
| 寫入入口前置處理移入 `try`(error 事件恰一次 → reject) | 已套 | R-WRITE-ERR-01 | `unit-write-pre-error`、`unit-event` |
| **呼叫端給的值之可讀性**(wsemi ≥ 1.9.69 判斷函數回布林後,不可讀之 `data`、`option.returnList`、經原型存取器讀出之 `id`、`selectByPk` 之 `pk`、建構 `opt` 仍走原失敗通道;**2026-11-20 起改用 wsemi `chkReadable`,訊息為固定詞彙 `invalid <名稱>: must be a readable value`**) | **已套(2026-11-19 olv492i 本地探針;2026-11-20 oro557b 改 `chkReadable`)** | **R-PROBE-01**(15 站〔S01~S15,oro557b2 增 S13~S15〕;與 R-WRITE-ERR-01 規則 1 銜接) | **`unit-probe-readable`、`unit-write-pre-error`**(敵意值建構器 `test/lib/hostile.mjs`) |
| **主鍵(id)之「未帶」與「給了而非字串」**(未帶只有 `undefined`/`null`/`''`;給了而非字串者拒絕、不替換為新主鍵,通道不隨 `autoGenPk` 改變) | **已套(2026-11-20,oro557b)** | **R-PKGIVEN-01** | **`unit-pk-given`**、`unit-wellformed`、`unit-autogenpk` |
| **全族對齊口徑 A1~A6**(選項容器不可讀 → `invalid opt`/`invalid option`;存取器拋錯與複製階段之巢狀不可讀值 → 固定詞彙、不轉出拋出者之文字;入口階段拒絕之 `error` 事件 `data` 為 `null`;`selectByPk` 不可讀 `pk` reject;主鍵給了而無效) | **已套(2026-11-20,oro557b2)** | **R-ALIGN-01**(A1~A6;與 R-PROBE-01、R-PKGIVEN-01、R-WRITE-ERR-01 銜接) | **`unit-align-readable`**、`unit-probe-readable`、`unit-write-pre-error`、`unit-pk-given` |
| **主鍵只認自有可列舉之資料屬性**(列之 `id` 為繼承〔原型鏈〕或自有不可列舉者視為未帶:`autoGenPk` true 補新主鍵〔`defineProperty`,不經賦值〕、false 整批 reject;`del` 該筆 `ok:0` 且不刪同值列;繼承存取器之回傳值不探測) | **已套(2026-11-20,olv569,第 569 項)** | **R-PKOWN-01**(與 R-PKGIVEN-01、R-PROBE-01 S12、R-ALIGN-01 A2 銜接) | **`unit-pk-own`**(257 案)、改釘 `unit-pk-given`、`unit-probe-readable`、`unit-align-readable`、`api-diagwire` |
| 輸入之列(w-orm 系列一致): 同一物件於一批出現多次者各自補主鍵、值為 `undefined` 之欄視為未給、`[{}]` 為一列、無數據時仍檢核選項、同批同主鍵以最後一筆為準 | 已套(2026-12-26,晚於 1.0.112) | R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-EMPTYOPT-01、R-SAMEPK-01(`rulebook_row.md`) | `unit-rowinput`、`unit-rowfuncs` |
| `save` 有給之欄整個取代、未給之欄保留,不往內合併;內容相同以存入後之內容判定;`option.autoInsert` 僅嚴格之 `false` 才不插入,讀取即拋錯者整批拒絕 | 已套(2026-12-26;整個取代晚於 1.0.113,餘晚於 1.0.112) | R-MERGETYPE-01、R-SAMEJSON-01、R-AUTOINS-01(`rulebook_row.md`) | `unit-savetype` |
| 決定儲存位置之設定(`opt`、`opt.url`、`opt.db`、`opt.cl`)給了而無效者建構時拋錯,不改用預設;未給(`undefined`、`null`)者取預設;任一段以點結尾者拒絕;`opt.url` 給相對路徑者於建構當時轉為絕對路徑 | 已套(2026-12-27,晚於 1.0.114;相對路徑晚於 1.0.119) | R-STOREOPT-01 | `unit-storeopt`、`unit-chkstoreopt`、`unit-abspath`(工具 `test/tools/storeOptCases.mjs`) |
| 輸入(資料、選項、條件)於呼叫當下讀取並複製,呼叫返回後改動不影響該次操作;`Error`、`URL`、帶自訂型別標籤之物件不複製 | 已套(2026-12-27,晚於 1.0.114) | R-ORMSTR-01、R-WRITE-ERR-01 規則 1 | `unit-copytime`(工具 `test/tools/copyTimeCases.mjs`) |
| `change`、`error` 之每個監聽函數皆被呼叫;同步拋錯與 Promise 被拒者各輸出一次診斷,不影響操作 | 已套(2026-12-28,晚於 1.0.117) | `rulebook_evt.md`: R-EVSEND-01 | `unit-eventsend`(工具 `test/tools/eventSendScenario.mjs`) |
| `insert`、`insertBulk`、`save` 之批次內有不是一列之元素者整批拒絕;陣列只以 `Array.isArray` 判定;內建型別(含 `Blob`、`URL` 等)帶欄位者亦不是一列,不是一列之元素原樣交回 `error` 事件 | 已套(2026-12-28,晚於 1.0.117) | `rulebook_evt.md`: R-ROWSHAPE-01 | `unit-rowshape`、`unit-hasrows` |
| 檢核與寫入皆不執行呼叫端之程式(遮蔽繼承之存取器);他領域之內建值與本領域者結果相同;不能讀取之位元組值(緩衝區已分離,或縮小至容不下該值)整批拒絕 | 已套(2026-12-28,晚於 1.0.117) | `rulebook_evt.md`: R-OWNDATA-01 | `unit-copyrows`、`unit-copybytes`、`unit-hideaccessors`、`unit-wellformed`、`unit-interfere`(工具 `test/tools/randOps.mjs`) |
| `select`、`delAll` 之條件以字串限定 `id` 者(等值、`$eq`、`$in`,含最上層 `$and` 之任一項)只讀取該些主鍵之列,次序與走訪整表相同 | 已套(2026-12-28,晚於 1.0.117) | `rulebook_evt.md`: R-PKFIND-01 | `unit-find-bypk` |
| 帶 `toJSON` 之列,其輸出須保有同一 `id`,否則拒絕;檢查、比對與存入為同一份,`save` 更新者只執行一次 | 已套(2026-12-29,晚於 1.0.117;`save` 之比對晚於 1.0.119) | `rulebook_evt.md`: R-ROWKEY-01 | `unit-jsonrow` |
| 含 `BigInt` 之列於入口整批拒絕,與是否需要寫入無關 | 已套(2026-12-29,晚於 1.0.117;`src/chkBigInt.mjs` 與 w-orm-lowdb 逐字相同) | `rulebook_evt.md`: R-BIGINT-01 | `unit-jsonrow` |
| 開啟失敗之實例,各操作之 `Error` 帶 `code` `LEVEL_DATABASE_NOT_OPEN`;等待開啟以 10 秒為限,逾時者以 `Error` 拒絕 | 已套(2026-12-29,晚於 1.0.117) | `rulebook_evt.md`: R-OPEN-01 | `unit-openclose` |
| `close()` 一呼叫即視為已關閉,其後之操作一律拒絕,先前送出者照常完成 | 已套(2026-12-29,晚於 1.0.117) | `rulebook_evt.md`: R-CLOSE-01 | `unit-openclose`、`unit-closed` |
| 同一資料庫不能同時開啟兩次(LevelDB 之獨佔鎖),故快取與佇列不需跨實例之登記 | 不適用(2026-12-28 查證) | `rulebook_evt.md`: R-FILEKEY-01 | `unit-filekey` |
| `change` 事件之 `res` 為複本,監聽者改寫不影響回傳 | 已套(2026-12-27,晚於 1.0.114) | R-EVENTRES-01(`rulebook_row.md`) | `unit-event-res` |
| 位元組值不與呼叫端共用記憶體(含打包後之 `dist`) | 已套(2026-12-27,晚於 1.0.114) | R-VIEWBYTES-01 規則 3(`rulebook_row.md`) | `unit-bufcopy` |
| 字串良構(主鍵、寫入資料、`opt.url/db/cl`) | 已套 | R-ORMSTR-01 | `unit-wellformed` |
| 主鍵存在性以 `Map` 判定 | 已套 | R-PKMAP-01 | `unit-protokey` |
| **診斷輸出與遮罩**(`opt.logDetail`、`opt.funLog`;對外錯誤值遮憑證) | **已套(2026-10-29,mig-level:改用 wsemi 共用實作)** | **R-DIAG-01**(依 dspec〈診斷輸出與遮罩〉) | **`unit-diaglog`、`api-diagwire`、`api-diaglog`** |
| 其餘基本操作(insert/insertBulk/save/del/delAll/select/selectByPk/close、快取、併發、關閉終態、autoGenPk) | 已套 | —(各 `unit-*` 測試) | `unit-basic`、`unit-insert`、`unit-insertbulk`、`unit-save`、`unit-del`、`unit-cache`、`unit-concurrency`、`unit-closed`、`unit-autogenpk`、`unit-returnlist` |

## R-DIAG-01 現況(mig-level)

- 實作: 遮罩、摘要、出口全用 wsemi ≥ 1.9.31 之 `getDiag`/`getDiagSecrets`(`src/getDiag.mjs` 已刪,D1 單一實作);本套件診斷面只有宣告與接線(`src/` 除七個列處理函數 `cloneRows`、`copyRows`、`hasRows`、`dropUndefined`、`isSameJson`、`chkBigInt`、`toJsonRow` 、儲存位置之檢核 `chkStoreOpt.mjs` 與 `toAbsPath.mjs` 外只有兩個檔;2026-11-20 起本地 `probeReadable.mjs` 已刪,改用 wsemi `chkReadable`): `src/getStoragePaths.mjs`(`paths` 來源:`url`、`url/db`、`url/db/cl` 三層,各取原樣、正規化、絕對路徑與去尾端分隔字元者)與 `src/WOrmLevel.mjs`(`getDiag(opt, { secrets: getDiagSecrets({ paths }), codes: ['level'], safeKeys: ['mode'] })`、`mkOwnErr`/`outErr`/`outMsg`).
- 預設輸出: `change handler threw { mode, errType, errCode? }` / `error handler threw { … }`(`console.log`,stdout);`logDetail:true` 輸出 `console.log(標籤, 細節)`(遮罩拷貝);`funLog(label, safe, detail)` 取代 console,`detail` 為遮罩拷貝.
- 診斷輸出自身拋錯(2026-12-10 ol1051 起依 wsemi 1.9.112): 取細節拋錯時細節為 `(unprintable)`;`console.log` 每次診斷恰呼叫一次,其本身拋錯即放棄、不補寫;操作結果不受影響.測試 `api-diaglog`〈規則⑥〉change、error 兩站;README〈診斷輸出〉、`src/WOrmLevel.mjs` JSDoc 註同步.
- 儲存位址視同連線字串: 診斷輸出(細節)遮為 `***`;**對外錯誤值不遮路徑**(Q3).
- 對外錯誤值遮憑證(新): 外來值(後端、使用端存取器/回呼拋出者)之 reject、'error' 事件、逐筆 `err` 含憑證者以 `***` 取代(同類別副本),不含者原物件;帶自有存取器/可偵測 Proxy 者交遮罩副本(fail-closed);套件自身固定詞彙訊息不遮.站點全集 × 處置見帳本 R-DIAG-01.
- 回傳契約: `diagGolden.json` 0 改變(未重產).
- 文件: README〈診斷輸出〉(含〈對外錯誤值不含憑證〉)與〈Breaking changes〉兩條;JSDoc.
- 版號/發布: 由主控與使用者處理(本輪未動 `package.json` 之 `version`,未 commit).

## R-PROBE-01 現況(olv492i 建立;oro557b 改用 wsemi `chkReadable`)

- 實作(2026-11-20 起): 無本地探針(`src/probeReadable.mjs` 已刪),於判斷函數回 `false` 之分支內以 wsemi `chkReadable` 分辨「不可讀」與「可讀而型別不符」(有效輸入不探測),接線於 `src/WOrmLevel.mjs` 與 `src/chkStoreOpt.mjs`(建構 `opt.url/db/cl` 經 `getLoc`〔R-STOREOPT-01〕,`useCache/autoGenPk` 經 `chkOptReadable`、`selectByPkCore` 之 `pk`、`insertCore` 之 `option.returnList` 與 `saveCore` 之 `option.autoInsert` 經 `getOptBol`、`insert`/`insertBulk`/`save`/`del` 之 `data` 經 `chkDataReadable`〔`ownKeys` 僅標籤為 `[object Object]` 者,單元素陣列 `[0]` 存取器由呼叫端自讀〕、`procPk` 之 `id`〔原型存取器〕),站點行號與不適用清單見帳本.不可讀者走各站原失敗通道,訊息為固定詞彙 `invalid <名稱>: must be a readable value`(不含原例外文字;2026-11-20 oro557b2 起 `cloneDeep` 等非判斷函數站點與容器、存取器之讀取拋錯亦轉固定詞彙,見 R-ALIGN-01).站點行號已於 oro557b2 更新(S01~S15).
- 行為: 與 wsemi 1.9.68 時之行為對照,敵意值矩陣①(160 格)僅 9 格不同——3 格已知邊界(僅 `has` 陷阱拋錯之 Proxy 作 `returnList`/`useCache`/`autoGenPk` 不再拒收)、6 格僅訊息文字;矩陣②(71 格)僅 15 格不同,皆為 wsemi 1.9.69 包裝物件語意變更(`id` 已由 R-PKGIVEN-01 拒收,其餘見帳本已知邊界③,待裁示).oro557b 修前修後 320 格入口 × 輸入矩陣之差異見第 557 項報告.
- 測試: `unit-probe-readable`(175 案;2026-11-26 olv492k: wsemi 1.9.79 起 `chkReadable` 之 `ownKeys` 一併讀 Symbol 鍵之描述子,「僅 Symbol 鍵而 `getOwnPropertyDescriptor` 拋錯之 Proxy」由可讀而早退改為不可讀〔4 入口 reject 固定詞彙 `invalid data`,`src/` 未改〕,對照案改為描述子可讀之同形 Proxy)、`unit-write-pre-error`(161 案)、`unit-pk-given`(382 案)、`unit-align-readable`(227 案,oro557b2 新);`unit-diaglog` 之 src 檔案清單改回 `WOrmLevel.mjs`、`getStoragePaths.mjs`,`throw` 站點全集計數隨 oro557b2 再更新(`mkOwnErr` 7、`mkInErr` 11、`new Error(` 5、`throw` 27).`api-diagwire` 之外來值注入點改為後端接縫(使用端存取器於複製階段拋出已為固定詞彙).
- 版號/發布: 由主控與使用者處理(本輪未動 `package.json` 之 `version`,未 commit).

## R-PKGIVEN-01 現況(oro557b)

- 實作: `procPk`(`src/WOrmLevel.mjs`)以 `=== undefined/null/''` 判「未帶」(`autoGenPk` 為 true 補值、false 整批 reject,`save` 亦然),其餘為「給了」: 給了而非字串者不補值、不替換,交其後之良構檢核(`chkPk`)拒絕——`insert`/`insertBulk` 整批 reject、`save`/`del` 該筆 `ok:0`、`selectByPk` 回 `null`,訊息 `invalid id: not a string at [data[<k>].id]`,通道不隨 `autoGenPk` 改變.
- 不相容變更: README〈Breaking changes〉兩條、帳本〈破壞性變更紀錄〉.
- 已知邊界(帳本有詳述): 未帶與給了並存且 `autoGenPk` 為 false 時先報未帶;自有屬性之敵意物件主鍵於 `cloneDeep` 即拋錯(2026-11-20 起為固定詞彙 `invalid data: must be a readable value`,非 `not a string`);範圍外 `Date` 之 id 先報 Date.
- 版號/發布: 由主控與使用者處理(本輪未動 `package.json` 之 `version`,未 commit).

## R-PKOWN-01 現況(olv569,第 569 項)

- 實作(`src/WOrmLevel.mjs`): `isOwnPk`(`propertyIsEnumerable`)、`setPk`(物件列且非自有可列舉者 `defineProperty`,其餘賦值)、`procPk`(`noPk = id 未帶 || !isOwnPk(v)`,與取值同一 `try`)、`delCore`(整批取鍵與逐筆各於同一次 `guardRead` 內取值並查描述子;繼承之有效字串視為未給、不送進 `getMany`).`guardRead` 呼叫數仍為 10.
- 行為: 繼承/自有不可列舉之 `id` = 未帶(`autoGenPk` true 補新主鍵、false 整批 reject〔`save` 亦然〕;`del` 該筆 `ok:0`,同值列不被刪);繼承存取器之 getter 讀 1 次(`del` 2 次,既有),回傳值不探測不使用;補主鍵不執行原型 setter.`selectByPk` 不適用.
- 不相容變更: README〈Breaking changes〉、JSDoc(類別頭註、`opt.autoGenPk`、四個 `@param data`)、帳本〈破壞性變更紀錄〉.原型存取器 `id` 之舊契約(R-PROBE-01 S12:回傳不可讀值拒為 `invalid data`、R-PKGIVEN-01:回傳非字串拒為 `not a string`、回傳字串以之為鍵寫入無 `id` 欄之列)已移除,相關既有測試改釘新契約.
- 已知限制(帳本有詳述): `save` 逐筆路徑之外來值遮罩(`outMsg`)通道無使用端可達之刺激,僅餘原始碼鎖定;非主鍵欄之繼承欄位處置不變.
- 驗證(2026-11-20,olv569): 見第 569 項報告(修前紅、修後綠、變異、全套).
- 版號/發布: 由主控與使用者處理(本輪未動 `package.json` 之 `version`,未 commit).

## R-ALIGN-01 現況(oro557b2,第 557 項對齊輪)

- 實作(`src/WOrmLevel.mjs`): `getOptVal`(建構 `opt` 容器/成員)、`getOpt`(`option`)、`copyData`(`cloneRows` 包裝,4 個寫入入口)、`guardRead`(複本之後之讀取: `toJSON`、繼承存取器、`save` 取有給之欄、`del` 之 id)、`mkInErr`/`inErrs`(固定詞彙之本套件錯誤與登記,各 Core 之 `catch` 見之即 `data = null`)、`procPk`(id 讀取與補主鍵指派)、`procClosed`(事件 `data` 之標籤可讀性).
- 口徑: 容器不可讀 → `invalid opt`/`invalid option`;成員存取器拋錯 → `invalid opt.<名>`/`invalid option.<名>`/`invalid data`;複製階段之巢狀不可讀值與過深/null 原型 Date → `invalid data`(不分辨頂層與巢狀);入口階段拒絕之 `error` 事件 `data` 為 `null`;`selectByPk` 不可讀 `pk` reject `invalid pk`;主鍵給了而無效 → `invalid id: not a string`(R-PKGIVEN-01,已合).
- 不相容變更: README〈Breaking changes〉、JSDoc、帳本〈破壞性變更紀錄〉.
- 已知邊界(帳本有詳述): 逐筆路徑之 `error` 事件 `data` 為複本;原型上之存取器一律不讀取(R-OWNDATA-01).
- 版號/發布: 由主控與使用者處理(本輪未動 `package.json` 之 `version`,未 commit).

## 已知缺口與待辦

0. R-PROBE-01 已知邊界(帳本有詳述,待裁示者為③):①僅 `has` 陷阱拋錯之 Proxy 作為 `option.returnList`、`opt.useCache`、`opt.autoGenPk` 時視為可讀而型別不符(忽略/預設);②有狀態(只在特定次讀取拋錯)之敵意物件結果依讀取次數;③wsemi 1.9.69 之包裝物件(`new String`/`new Boolean`/`new Number`)語意變更使 `returnList`、`[new String('')]` 之行為改變(後者會寫入空值紀錄;`opt.url` 等已由 R-STOREOPT-01 拒收),是否於本庫補守或請 wsemi 調整待裁示(`id` 為包裝物件者已由 R-PKGIVEN-01 拒收).
0a. 〔已由主控裁定,2026-11-20 oro557b2 落實〕讀取即拋錯之 `id` 之措辭: 複製階段(自有屬性)與經原型存取器讀出而不可讀者,皆為 `invalid data: must be a readable value`(原失敗通道,`save` 亦整批 reject,`error` 事件 `data` 為 `null`);可讀而非字串者為 `invalid id: not a string`.〔2026-11-20 olv569 更新: 僅適用於**自有可列舉**之 `id`;經原型存取器讀出之 `id` 屬繼承,視為未帶,其回傳值不探測不使用(R-PKOWN-01),存取器自身拋錯者仍為 `invalid data`.〕
1. 固定詞彙訊息回顯呼叫端輸入(如 `can not insertBulk by existed id[<id>]`、`invalid find: unsupported column name [<欄名>]`、`invalid data: .. at [data[0].<鍵名>]`)屬回傳契約,不遮;若要去回顯須另案裁示(破壞性).
2. 外來值帶自有存取器/可偵測 Proxy 者,reject 與 'error' 事件交遮罩副本(R-WRITE-ERR-01 規則 1「reject 為拋出者本身」之例外,`unit-write-pre-error` 該案期望已改):待主控確認此契約變化.
3. 本套件無憑證來源,對外遮罩只靠 wsemi 之通用規則(網址帳密、`password=`/`token=` 鍵值對、Bearer);reject 清單為空,短密碼等 wsemi 已知限制不適用.
4. 取不到 `util.types`(非 Node 或舊版 Node)時無法偵測 Proxy(wsemi 已知限制);未宣告 `types`,自訂錯誤子類別之 `errType` 為 `Error`.
5. Level 建構期之 `diag.err` 站點無法由外部觸發(儲存位址恆為非空字串),僅原始碼盤點鎖定;LevelDB 原生層若直接寫 stderr 不在 JS 層可攔範圍.
6. 選項型別錯誤採忽略(本套件慣例),w-serv-orm 則 throw(已知差異).
7. 無 e2e(純函式庫);測試鎖用 `quiet-run --lock`.

## 最近一次驗證

- 2026-10-29 mig-level(凍結碼): 全套 `npm test` **3921 passing / 210 pending / 0 failing**(約 8 分,exit 0;210 pending 為既有之 GridFS 案);診斷三檔 105 案綠(約 35 秒);修前紅(新測試對 git HEAD 之 src)4 檔 241 案中紅 46;變異 23/23 殺死(基準 105/105 綠);`npx eslint`(專案設定)0 error;rollup 打包(`./tmp/mig-level/dist`,不動 `./dist`)後 UMD 實跑預設輸出與 reject 遮罩皆符.
