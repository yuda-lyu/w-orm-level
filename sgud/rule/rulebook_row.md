# 規則帳本:輸入之列(列之單位、未給之欄、空列、空批、同批同主鍵、合併、內容相同、自動插入)

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.八條規則皆於 2026-12-26 建立(晚於 1.0.112);R-MERGETYPE-01 於同日改寫(晚於 1.0.113).前五條依 w-orm 系列統一規格之「2026-12-26 增訂」,w-orm 各套件一致;R-MERGETYPE-01 依同規格〈save〉節之「給了之欄整個取代」,w-orm 各套件一致,R-SAMEJSON-01 於以 JSON 存值之 w-orm-lowdb、w-orm-level 一致.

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

`src/hasRows.mjs`、`src/copyBytes.mjs`(另 `src/hideAccessors.mjs`、`src/chkStoreOpt.mjs`)於 w-orm 系列各套件逐位元組相同(統一規格 T15);`src/cloneRows.mjs`、`src/dropUndefined.mjs` 於 w-orm-lowdb、w-orm-level、w-orm-lmdb 檔名與內容相同,`src/isSameJson.mjs` 於 w-orm-lowdb、w-orm-level 相同;改其一須各套件同步.wsemi 尚無等價之函數.

| 函數 | 行為 |
|---|---|
| `cloneRows(data, origins)` | 陣列逐元素各自深拷貝,其餘整個深拷貝;位元組值經 `copyBytes` 以 wsemi `cloneData` 複製,內容不能讀取者拋錯;給予 `origins` 者記入所走訪之原物件;讀取拋錯者不攔截.寫入入口經 `copyRows` 呼叫(R-OWNDATA-01) |
| `hasRows(data)`、`isRow(v)` | 是否有列、是否為一列(R-ROWSHAPE-01);`hasRows` 讀取拋錯者為 `false` |
| `dropUndefined(value)` | 物件去除值為 `undefined` 之鍵、陣列之 `undefined` 與空位改 `null`、`Map` 去除該項、`Set` 之元素改 `null`,不論深度;不改寫輸入,無異動者回原參照 |
| `isSameJson(a, b)` | 兩列以 JSON 存入後之內容是否相同,不計鍵序;無法序列化者拋錯 |

## R-ROWUNIT-01 列以陣列之元素為單位

**規則句**

1. 同一物件於一批內出現多次而未帶主鍵者(`[row, row]`),各自補主鍵,為多列.帶主鍵者即同批同主鍵,依各函數既有之處置.
2. 同一物件既為某列、又為他列之欄值者,欄值不得被補上 `id`.
3. 作法為逐元素各自深拷貝(`cloneRows`):`cloneDeep` 對整個陣列只呼叫一次時,重複出現之物件於複本內仍為同一物件,`procPk` 寫入其一即改到其他.
4. 各元素置於陣列內複製(`cloneDeepWith([v], …)[0]`),不以 `v` 為頂層:後者對頂層之函數與 `Error` 回傳空物件,會被當成沒有主鍵之列而寫入.

**盤點指令**:`copyRows\(` 1(`copyData` 內,其內呼叫 `cloneRows`);`copyData\(data\)` 1(`copyIn` 內,四個寫入入口共用);`cloneDeep\(` 2,皆為讀取側(快取之複本).新增會寫入呼叫端之列之入口,須經 `copyRows`.

## R-UNDEF-01 寫入之值為 `undefined` 之欄視為未給

**規則句**

1. `insert`、`insertBulk`、`save` 不存入該鍵,不論深度;陣列內之 `undefined` 與空位保留位置而存為 `null`.本套件以 JSON 存值,序列化本即如此,故寫入側不另處理.
2. `save` 既有之列,最外層之欄值為 `undefined` 者保留庫內之值,且不計為變更(`vIn` 先去除該等鍵).給了之欄其值內之 `undefined` 依規則 1 處置,庫內同名之巢狀鍵或陣列元素不保留(R-MERGETYPE-01).
3. 「內容相同」以 `isSameStored` 比對,兩側皆先經 `dropUndefined`:新值內可含值為 `undefined` 之鍵,不去除則恆判為不同.
4. `change` 事件之 `data` 為輸入之複本,值為 `undefined` 之鍵仍在其內.
5. 須清空欄位者由呼叫端給 `null`.

**盤點指令**:`isSameStored\(` 1(`save`);`dropUndefined\(` 2 列(`isSameStored` 內,兩側各一);`isDeepStrictEqual\(` 2 列,皆於 `isSameStored` 內.比對之後段見 R-SAMEJSON-01.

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
3. `save` 之作法:`saveIn` 先判定並複製 `data`(無數據者為 `null`)、再讀取 `option`;`saveCore` 取得兩者之後才就 `null` 回傳空陣列.

**盤點指令**:`if \(data === null\)` 4(四個寫入入口各一,皆在 `getIn()` 之後).新增有選項之入口,無數據之回傳須在選項檢核之後.

## R-SAMEPK-01 `save` 同批同主鍵者以最後一筆為準

**規則句**:依輸入次序逐筆套用(`pmSeries`),最終內容以最後一筆為準,較後者未給之欄保留較前者所寫之值;逐筆結果各自回報,較後者與較前者寫入後之內容相同時 `nModified` 為 0.不得改為並行,亦不得先合併或去除重複.

## R-MERGETYPE-01 `save` 以給了之欄整個取代庫內之值

**規則句**

1. `save` 更新既有之列時,欄之值視為整體:有給之欄(輸入最外層之自有可列舉鍵,值不為 `undefined`)以新值整個取代庫內之值,不分純量、陣列、物件、空陣列、空物件、`null`、二進位值、類別實例,不往內合併;結果同該值單獨存入一列.未給之欄(含值為 `undefined` 者)保留庫內之值.
2. 新值內之 `undefined` 依單獨存入之規則處置(物件內之鍵不存,陣列元素存為 `null`),庫內同名之巢狀鍵不保留.
3. 原型上之欄位不屬該列,不存入亦不計為變更,與插入路徑一致.自有鍵 `__proto__`、`constructor` 為一般欄名,結果同插入後讀回,且不改動任何原型.
4. 作法為 `{ ...vv, ...vIn }`,`vIn` 為去除值為 `undefined` 者之自有欄位.不得以 `merge` 往內合併,亦不得逐鍵賦值(自有鍵 `__proto__` 會改到原型).
5. 陣列縮短、置空,或物件少給鍵,皆為變更(`nModified: 1`);取代後與庫內存入之內容相同者不寫入(R-SAMEJSON-01).
6. 只改物件欄之部分鍵者,由呼叫端先讀出再整欄寫回.

**盤點指令**:`\.\.\.vv, \.\.\.vIn` 1(`save`);`merge\(|mergeRow` 0.

**全表**:`test/unit-savetype.test.mjs` 之庫內 24 種 × 新值 24 種(含彼此前段相同之陣列、鍵互為子集之物件),各於頂層之欄、巢狀物件內、陣列內,期望值取自該新值單獨存入一列之結果.

**耗時**(1 萬列,每列含一個 1 KB 之物件欄,`save` 100 列,改前與改後交替各 9 輪取中位數):

| 情形 | 改前 | 改後 |
|---|---|---|
| 內容相同 | 13.2 ms | 11.6 ms |
| 改純量欄 | 16.3 ms | 13.0 ms |
| 改物件欄之內容 | 21.3 ms | 12.5 ms |

## R-SAMEJSON-01 `save` 以存入後之內容判定是否相同

**規則句**

1. 比對之兩側為取代後之列與庫內之列(R-MERGETYPE-01);取代後之列自有可呼叫之 `toJSON` 者,為其輸出(R-ROWKEY-01 規則 2).含 `Date`、`NaN`、`Infinity`、`Map`、`Set`、`RegExp`、`Buffer`、型別陣列、函數、類別實例等經 JSON 存入後會改變之值者,同值再存不寫入而回 `nModified: 0`,與 w-orm-lmdb 之 `Date` 一致.
2. `isSameStored` 先以去除 `undefined` 後之內容比對,相同即止;不同者才以 `isSameJson` 逐欄序列化比對,遇第一個不同之欄即結束.
3. 同批前筆剛寫入之列(主鍵記於 `news`)為記憶體內之物件,較後之同主鍵者以 `toStored` 取其 JSON 往返後之內容為現值,令同批與分批之結果相同;前筆為帶 `toJSON` 之類別實例者即需此,其存入者為回傳值而非自有欄位.
4. 無法序列化者(`BigInt`、循環參照等)判為不同,由其後之寫入以既有通道回報.
5. 比對用 `util.isDeepStrictEqual`,不得用 lodash 之 `isEqual`:其遇自有鍵 `__wrapped__` 呼叫其 `value()` 而拋錯,該筆 `ok: 0`(2026-12-27).

**盤點指令**:`isSameJson\(` 1(`isSameStored` 內);`toStored\(` 1(`save` 取現值處).

**耗時**(1 萬列一次 `save`,每列 8 欄,改前與改後交替各 5 輪取中位數):

| 情形 | 改前 | 改後 |
|---|---|---|
| 內容相同,不含 `Date` | 586 ms | 719 ms |
| 內容相同,含 `Date` | 937 ms(1 萬列皆寫入) | 1148 ms(0 列寫入) |
| 每列改一欄,含 `Date` | 884 ms | 963 ms |

## R-AUTOINS-01 `option.autoInsert` 僅嚴格之 `false` 才不插入

**規則句**:未給或給了而不是布林者(`null`、`0`、`''`、`NaN`、`'false'` 等)一律取預設 `true`,與 w-orm-lmdb、w-orm-mdb、w-orm-mongodb 一致;不以真假值判定.讀取即拋錯者,及值本身不可讀者(已撤銷之 `Proxy` 等,2026-12-27 起),依 R-EMPTYOPT-01 整批 `reject`,訊息為 `invalid option.autoInsert: must be a readable value`.

**盤點指令**:`'autoInsert'` 1 列,經 `getOptBol` 取值.

## R-VIEWBYTES-01 複製所得之位元組值不與呼叫端共用記憶體

**規則句**(編號沿用 w-orm-lmdb 帳本之同名條目;其餘各條屬該套件之儲存格式,本套件不適用)

3. `cloneRows` 複製之 `Buffer`、型別陣列、`DataView`、`ArrayBuffer` 皆為新配置之記憶體,直接使用 `src` 與打包後之 `dist` 相同.
   - 作法:位元組值由 `src/copyBytes.mjs` 以 wsemi `cloneData` 複製,不交給 lodash:打包後之 `dist` 內,lodash 依有無 `exports` 與 `module` 判定而以 `buffer.slice()` 複製 `Buffer`,所得與原值共用記憶體;直接使用 `src` 時則不然,故測試須含打包後之條件.
   - 可觀察之後果:打包後改前,呼叫後而寫入完成前改動 `Buffer`(例如重複使用同一個 `Buffer`)者,存入改動後之位元組,與同列之陣列欄不一致;現皆存入複製當下者.存入之格式(JSON)不變.

**盤點指令**:`copyBytes\(` 於 `src/cloneRows.mjs` 1、`src/copyRows.mjs` 1;`src/copyBytes.mjs` 之比對見統一規格 T15.1.

## R-EVENTRES-01 `change` 事件之 `res` 為複本

**規則句**:`emitChange` 交給監聽者之 `res` 為 `cloneDeep(res)`,監聽者改寫之不影響該次操作之回傳值與其後之事件;沒有監聽者時不複製.w-orm 系列一致.

**盤點指令**:`evEmit\(ee, 'change'` 1,其引數陣列之第三項為 `cloneDeep(res)`(R-EVSEND-01).

## 對應測試

| 檔 | 內容 |
|---|---|
| `test/unit-rowinput.test.mjs` | 116 案(對 1.0.113 之 `src` 為 2 紅、114 綠):五條規則 × 各入口、儲存內容於關閉後以 `level` 直讀資料庫、事件、呼叫端物件不被改寫、無數據之其餘形態 |
| `test/unit-rowfuncs.test.mjs` | `cloneRows`、`hasRows`、`dropUndefined` 之行為 16 案;與另二套件之同名檔相同 |
| `test/unit-savetype.test.mjs` | 109 案(其中 `__wrapped__` 1 案後增;前 108 案對 1.0.113 之 `src` 為 47 紅、61 綠):R-MERGETYPE-01 全表與同批兩列、陣列縮短與置空、巢狀 `undefined`、原型上之欄位、自有鍵 `__proto__` 與 `constructor`、輸入與讀回者不共用參照,R-SAMEJSON-01 之 14 種值與對照,R-AUTOINS-01 之各種給值,`isSameJson` 之行為 |
| `test/unit-event-res.test.mjs` | R-EVENTRES-01:四個寫入函數、`delAll`,及 `save` 逐筆插入之 `insert` 事件,監聽者改寫 `res` 後回傳值不變 |
| `test/unit-bufcopy.test.mjs` | R-VIEWBYTES-01:以直接使用 `src` 與打包後之條件各跑一次 |

**變異**:建立時於副本對 R-ROWUNIT-01 至 R-SAMEPK-01 逐點改回或改壞 31 項(四入口之判定與複製、`save` 之回傳時點與比對、各函數之分支),全數轉紅.R-MERGETYPE-01、R-SAMEJSON-01 現行作法逐點改回或改壞 18 項(往內合併之三種寫法、未給之欄不保留、`undefined` 之二種處置、比對之三種改法、同批現值、入口不複製、原型上之欄位、逐鍵賦值、再檢核、`SharedArrayBuffer` 之複製),全數轉紅.

## 已知限制

1. (已解,2026-12-27)`option.autoInsert` 之值本身不可讀者,不論有無數據皆整批拒絕(R-AUTOINS-01).
2. `data` 為 `Array` 之子類別實例者,事件所收之 `data` 為一般陣列(修改前 `autoGenPk` 為 `false` 時為該子類別);結果與儲存內容不變.
3. 物件欄之鍵序不計為內容:只有鍵序不同者不寫入,庫內保留原鍵序.
