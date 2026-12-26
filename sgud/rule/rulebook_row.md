# 規則帳本:輸入之列(列之單位、未給之欄、空列、空批、同批同主鍵、合併、內容相同、自動插入)

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.八條規則皆於 2026-12-26 建立(晚於 1.0.112),前五條依 w-orm 系列統一規格之「2026-12-26 增訂」,w-orm 各套件一致;R-MERGETYPE-01 於 w-orm-lowdb、w-orm-level、w-orm-lmdb 一致,R-SAMEJSON-01 於以 JSON 存值之 w-orm-lowdb、w-orm-level 一致.

各節之盤點指令以 Grep 對 `src/WOrmLevel.mjs` 執行,命中數為 2026-12-26 實跑.

## 入口對照(站點全集)

| 入口 | R-ROWUNIT-01 | R-UNDEF-01 | R-EMPTYROW-01 | R-EMPTYOPT-01 | R-SAMEPK-01 |
|---|---|---|---|---|---|
| `insert` | 套 | 符(JSON 本不存該鍵,陣列元素存 `null`) | 套 | 套(`option.returnList`;修改前已符) | 不套,只略過後者 |
| `insertBulk` | 套 | 符(JSON 本不存該鍵,陣列元素存 `null`) | 套 | 沒有選項 | 不套,整批 `reject` |
| `save` | 套 | 套(內容相同之比對,`isSameStored`) | 套 | 套(`option.autoInsert`) | 套(逐筆依序;修改前已符) |
| `del` | 不補主鍵,無此問題 | 不寫入 | 套 | 沒有選項 | 不寫入 |

R-MERGETYPE-01、R-SAMEJSON-01、R-AUTOINS-01 只涉及 `save`,已套.`select`、`selectByPk`、`delAll` 不收列,不在此表.

## 列處理函數

`src/cloneRows.mjs`、`src/hasRows.mjs`、`src/dropUndefined.mjs`、`src/mergeRow.mjs` 於 w-orm-lowdb、w-orm-level、w-orm-lmdb 檔名與內容相同,`src/isSameJson.mjs` 於 w-orm-lowdb、w-orm-level 相同;改其一須各套件同步.wsemi 尚無等價之函數.

| 函數 | 行為 |
|---|---|
| `cloneRows(data)` | 陣列逐元素各自深拷貝,其餘整個深拷貝;`cloneDeep` 沿用原參照之 `BigInt64Array`、`BigUint64Array`、`Float16Array` 另行複製;讀取拋錯者不攔截 |
| `hasRows(data)` | 有效物件、有效陣列、或唯一元素為物件之陣列為 `true`;讀取拋錯者為 `false` |
| `dropUndefined(value)` | 物件去除值為 `undefined` 之鍵、陣列之 `undefined` 與空位改 `null`、`Map` 去除該項、`Set` 之元素改 `null`,不論深度;不改寫輸入,無異動者回原參照 |
| `mergeRow(vv, vIn)` | 將輸入之列併入庫內之列而回傳新物件:兩值皆為一般物件或皆為陣列者往內合併,其餘取新值,新值為 `undefined` 者保留庫內之值;不改寫輸入 |
| `isSameJson(a, b)` | 兩列以 JSON 存入後之內容是否相同,不計鍵序;無法序列化者拋錯 |

## R-ROWUNIT-01 列以陣列之元素為單位

**規則句**

1. 同一物件於一批內出現多次而未帶主鍵者(`[row, row]`),各自補主鍵,為多列.帶主鍵者即同批同主鍵,依各函數既有之處置.
2. 同一物件既為某列、又為他列之欄值者,欄值不得被補上 `id`.
3. 作法為逐元素各自深拷貝(`cloneRows`):`cloneDeep` 對整個陣列只呼叫一次時,重複出現之物件於複本內仍為同一物件,`procPk` 寫入其一即改到其他.
4. 各元素置於陣列內複製(`cloneDeepWith([v], …)[0]`),不以 `v` 為頂層:後者對頂層之函數與 `Error` 回傳空物件,會被當成沒有主鍵之列而寫入.

**盤點指令**:`cloneRows\(` 1(`copyData` 內);`data = copyData\(data\)` 4;`cloneDeep\(` 2,皆為讀取側(快取之複本).新增會寫入呼叫端之列之入口,須經 `cloneRows`.

## R-UNDEF-01 寫入之值為 `undefined` 之欄視為未給

**規則句**

1. `insert`、`insertBulk`、`save` 不存入該鍵,不論深度;陣列內之 `undefined` 與空位保留位置而存為 `null`.本套件以 JSON 存值,序列化本即如此,故寫入側不另處理.
2. `save` 既有之列保留庫內之值,且不計為變更.`merge` 對值為 `undefined` 之來源鍵(含陣列元素)保留目標既有之值,惟目標沒有該鍵時會留下值為 `undefined` 之鍵,使「內容相同」恆判為不同;故以 `isSameStored` 比對,兩側皆先經 `dropUndefined`.現值亦須去除:同批前筆剛寫入者為記憶體內之物件,可含值為 `undefined` 之欄.
3. 不得於合併之前去除或改寫輸入:陣列之 `undefined` 先改為 `null` 再合併,會蓋掉庫內既有之元素.
4. `change` 事件之 `data` 為輸入之複本,值為 `undefined` 之鍵仍在其內.
5. 須清空欄位者由呼叫端給 `null`.

**盤點指令**:`isSameStored\(` 1(`save`);`dropUndefined\(` 2 列(`isSameStored` 內,兩側各一);`isEqual\(` 2 列,皆於 `isSameStored` 內.比對之後段見 R-SAMEJSON-01.

## R-EMPTYROW-01 `[{}]` 為一列沒有主鍵之資料

**規則句**

1. 陣列之唯一元素為沒有自有可列舉欄位之物件者,處置與較長陣列內之同一元素相同,不視為無數據:
   - `insert`、`insertBulk`、`save`:`autoGenPk` 為 `true` 補主鍵後寫入,為 `false` 整批 `reject`(`can not <入口> by data[0] without valid id when autoGenPk is false`).
   - `del`:該筆 `ok: 0`,`invalid id: not a string at [data[0].id]`.
2. 其餘「無數據」之形態不變:不在陣列內之 `{}`、`[]`、`[null]`、`[undefined]`、`['']`、`[NaN]`、`[[]]`、只有一個空位之陣列、不是物件亦不是陣列者.
3. 判定集中於 `hasRows`,不得於四個入口各自判定.
4. `hasRows` 讀取時拋錯者回 `false`,由其後之可讀性檢核分辨不可讀與無數據.

**盤點指令**:`hasRows\(` 4,四入口各一;`iseobj\(data\)|isearr\(data\)` 0.

## R-EMPTYOPT-01 無數據時仍檢核選項

**規則句**

1. `insert`、`save` 之 `option` 讀取即拋錯者,不論有無數據一律整批 `reject`,訊息與事件同有數據時.
2. `save` 之讀取順序為先 `data`(判定與複製)後 `option`,`insert` 相反,兩者皆不可讀時各報先讀者;本規則不改此順序.
3. `save` 之作法:以 `bRows` 記下有無數據,無數據者略過複製,讀取 `option` 之後才回傳空陣列.

**盤點指令**:`if \(!bRows\)` 2(略過複製、讀取 `option` 之後回傳).新增有選項之入口,無數據之回傳須在選項檢核之後.

## R-SAMEPK-01 `save` 同批同主鍵者以最後一筆為準

**規則句**:依輸入次序逐筆套用(`pmSeries`),最終內容以最後一筆為準,較後者未給之欄保留較前者所寫之值;逐筆結果各自回報,較後者與較前者寫入後之內容相同時 `nModified` 為 0.不得改為並行,亦不得先合併或去除重複.

## R-MERGETYPE-01 `save` 只在兩值同類時往內合併

**規則句**

1. `save` 更新既有之列時逐欄合併,不論深度:庫內值與新值皆為一般物件(原型為 `Object.prototype` 或 `null`)者依鍵、皆為陣列者依索引往內合併;其餘一律以新值整個取代,結果同該值單獨存入一列.
2. 新值為 `undefined` 者保留庫內之值(R-UNDEF-01).
3. 庫內之類別以讀回之形態為準:以 JSON 存檔者,`Buffer`、型別陣列、`Map`、類別實例等讀回為一般物件,新值為一般物件時仍往內合併;`Date` 讀回為字串,一律取代.
4. 判定集中於 `mergeRow`,不得以 `merge` 併入庫內之列:庫內為陣列而新值為一般物件時,`merge` 把鍵加在陣列上,該等鍵不會存入;庫內為陣列而新值為二進位值時,`merge` 逐元素混入舊陣列.

**盤點指令**:`mergeRow\(` 1(`save`);`merge\(` 2 列,皆於 `save` 取 `vIn` 處(其一為註解),不涉庫內之列.

**全表**:`test/unit-savetype.test.mjs` 之庫內 20 種 × 新值 20 種,各於頂層之欄、巢狀物件內、陣列內.

## R-SAMEJSON-01 `save` 以存入後之內容判定是否相同

**規則句**

1. 含 `Date`、`NaN`、`Infinity`、`Map`、`Set`、`RegExp`、`Buffer`、型別陣列、函數、類別實例等經 JSON 存入後會改變之值者,同值再存不寫入而回 `nModified: 0`,與 w-orm-lmdb 之 `Date` 一致.
2. `isSameStored` 先以去除 `undefined` 後之內容比對,相同即止;不同者才以 `isSameJson` 逐欄序列化比對,遇第一個不同之欄即結束.
3. 同批前筆剛寫入之列(主鍵記於 `news`)為記憶體內之物件,較後之同主鍵者以 `toStored` 取其 JSON 往返後之內容為現值,令同批與分批之結果相同.
4. 無法序列化者(`BigInt`、循環參照等)判為不同,由其後之寫入以既有通道回報.

**盤點指令**:`isSameJson\(` 1(`isSameStored` 內);`toStored\(` 1(`save` 取現值處).

**耗時**(1 萬列一次 `save`,每列 8 欄,改前與改後交替各 5 輪取中位數):

| 情形 | 改前 | 改後 |
|---|---|---|
| 內容相同,不含 `Date` | 586 ms | 719 ms |
| 內容相同,含 `Date` | 937 ms(1 萬列皆寫入) | 1148 ms(0 列寫入) |
| 每列改一欄,含 `Date` | 884 ms | 963 ms |

## R-AUTOINS-01 `option.autoInsert` 僅嚴格之 `false` 才不插入

**規則句**:未給或給了而不是布林者(`null`、`0`、`''`、`NaN`、`'false'` 等)一律取預設 `true`,與 w-orm-lmdb、w-orm-mdb、w-orm-mongodb 一致;不以真假值判定.讀取即拋錯者仍依 R-EMPTYOPT-01 整批 `reject`.

**盤點指令**:`'autoInsert'` 1 列,其比較為 `!== false`.

## 對應測試

| 檔 | 內容 |
|---|---|
| `test/unit-rowinput.test.mjs` | 116 案(對修改前 `src` 為 82 紅、34 綠):五條規則 × 各入口、儲存內容於關閉後以 `level` 直讀資料庫、事件、呼叫端物件不被改寫、無數據之其餘形態 |
| `test/unit-rowfuncs.test.mjs` | `cloneRows`、`hasRows`、`dropUndefined` 之行為 15 案;與另二套件之同名檔相同 |
| `test/unit-savetype.test.mjs` | 89 案(對修改前 `src` 為 52 紅、37 綠):R-MERGETYPE-01 全表與同批兩列、R-SAMEJSON-01 之 14 種值與對照、R-AUTOINS-01 之各種給值、`mergeRow` 與 `isSameJson` 之行為 |

**變異**:於副本對上列二檔逐點改回或改壞 31 項(四入口之判定與複製、`save` 之回傳時點與比對、三個函數之各分支),全數轉紅.另對 R-MERGETYPE-01、R-SAMEJSON-01、R-AUTOINS-01 逐點改回或改壞 23 項,21 項轉紅;存活 2 項為等價(略去「先以 `isEqual` 比對」,只影響耗時;同批前筆無法序列化時改為拋錯,該批本即整批 `reject`).

## 已知限制

1. `option` 可讀而 `option.autoInsert` 之值本身不可讀(如已撤銷之 `Proxy`)者,不論有無數據皆取真值而不拒絕.既有行為;w-orm-lmdb 亦不拒絕,w-orm-mongodb 拒絕.
2. `data` 為 `Array` 之子類別實例者,事件所收之 `data` 為一般陣列(修改前 `autoGenPk` 為 `false` 時為該子類別);結果與儲存內容不變.
3. 巢狀物件之處置隨後端而異:本套件為深層合併(限同類,R-MERGETYPE-01),庫內同名之巢狀鍵保留;w-orm-mongodb 以頂層之欄為單位整個取代,不保留.
