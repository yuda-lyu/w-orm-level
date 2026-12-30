# 規則帳本:主鍵

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## R-PKGIVEN-01 主鍵(id)之「未帶」與「給了而非字串」(w-orm 系列共同規則一)

- 狀態: 已套(2026-11-20,oro557b,排程第 557 項;依據主控共同規則一、dspec〈輸入參數之檢測機制〉K2、K3、V17、V19、§11;w-orm-mongodb 1.2.39 之 `procPk` 為參考).
- 成因: wsemi 1.9.69 起 `isestr` 不收 `String` 包裝物件,原 `procPk` 以 `!isestr(id)` 判「未帶」,使**給了而非字串**者(數字、布林、物件、陣列、`String` 包裝物件、`Symbol`、`BigInt` 等)於 `autoGenPk` 為 `true`(預設)時被靜默換成新產生之主鍵並寫入(主鍵為資料之身分,給了錯值卻換成新主鍵寫入,事後無從對應);`autoGenPk` 為 `false` 時則與未帶同報 `without valid id`(整批,含 `save`).修前實測(`tmp/oro557b/probe.mjs`,320 格;7 入口 × id 值 9 種 × autoGenPk 2 × 取值路徑 2): `id` 為 `5` 或 `new String('a')` 者,`insert`/`insertBulk`/`save`/`save(autoInsert:false)` 皆 resolve 且資料庫多一列 UUID 主鍵(或 `save(autoInsert:false)` 回 `n:0` 而不寫入),事件無 error.
- 單一擁有者: `procPk`(`src/WOrmLevel.mjs :502`,判定「未帶」,一律以 `===` 比對 `undefined`/`null`/`''`)與 `getWellFormedMsg`/`chkPk`(`:536`/`:521`,判定「給了」之主鍵,`invalid id: <原因> at [data[<k>].id]`).
- 規則:
  1. **未帶只有三種**: `id` 為 `undefined`、`null`、`''`(含鍵不存在).`autoGenPk` 為 `true` 時自動產生(不改寫呼叫端之物件以外之複本); 為 `false` 時 `insert`/`insertBulk`/`save` 整批 reject,訊息 `can not <入口> by data[<k>] without valid id when autoGenPk is false`(`save` 不降為逐筆,承 `unit-autogenpk`).
  2. **給了而非字串一律拒絕,不補值、不替換**: 數字、布林、物件、陣列、`String`/`Number`/`Boolean` 包裝物件、`Symbol`、`BigInt`、函數、`Date` 等,訊息為固定詞彙 `invalid id: not a string at [data[<k>].id]`(不回顯值;含 `chkOrmStr` 之 NUL、孤立代理字元原因,承 R-ORMSTR-01).
  3. **失敗通道依各入口既有者,不隨 `autoGenPk` 改變**: `insert`、`insertBulk` 整批 reject(`error` 事件於 reject 之前恰一次、不發 `change`、資料庫不變、無部分寫入); `save` 該筆 `ok: 0` 並附 `err`(同批其他筆照常); `del` 該筆 `ok: 0` 並附 `err`(既有,核實不改); `selectByPk` 回 `null`、不發事件(既有,核實不改).本庫無 GridFS 類入口.
  4. **判定不得改用 `isestr` 等語意可隨 wsemi 版本改變之判斷函數**,且不呼叫被檢測值之任何方法或陷阱(以 `===` 比對).
  5. **讀取即拋錯之 `id`**: 自有屬性之值於資料複製階段(`cloneDeep`)即拋錯,2026-11-20 oro557b2 起轉固定詞彙 `invalid data: must be a readable value`(R-ALIGN-01 A3;原為拋出者之原錯誤;不補值、不寫入、error 事件恰一次且 `data` 為 `null`);存取器自身拋錯者同轉固定詞彙(A2;原為其原錯誤).經類別實例原型上之存取器讀出者: 2026-11-20 olv569 起屬繼承之 `id`,視為未帶(R-PKOWN-01),其回傳之值不探測、不適用本規則 2(原:標籤不可讀 → 固定詞彙整批 reject;可讀而非字串 → 規則 2).
  6. **主鍵只認自有可列舉之資料屬性**: 見 R-PKOWN-01(繼承或自有不可列舉者視為未帶).
- 盤點指令: Grep `src/WOrmLevel.mjs` 搜 `\bprocPk\b|\bchkPk\(|id === undefined|isestr\(id\)`.預期: `procPk` 內無 `isestr`; `id === undefined || id === null || id === ''` 僅 `procPk` 一處; `chkPk(` 於 `getWellFormedMsg`(寫入)、`selectByPkCore`、`delCore`(2 處).
- 站點全集與判準:

| 入口 | 未帶(autoGenPk true) | 未帶(autoGenPk false) | 給了而非字串(兩者同) | 判準 | 測試 |
|---|---|---|---|---|---|
| `insert`(陣列、單一物件、`returnList:true`) | 產生並寫入 | 整批 reject(without valid id) | 整批 reject(not a string) | 已套(改) | `unit-pk-given` |
| `insertBulk` | 同上 | 同上 | 同上 | 已套(改) | 同上 |
| `save`(含 `autoInsert:false`) | 產生並插入 | 整批 reject | 該筆 `ok:0` 附 `err` | 已套(改) | 同上 |
| `del` | 該筆 `ok:0`(not a string/string is empty) | 同左 | 該筆 `ok:0` 附 `err` | 核實不改 | 同上 |
| `selectByPk` | `null` | `null` | `null` | 核實不改 | `unit-pk-given`、`unit-probe-readable` |

  **不適用**: `select`/`delAll` 之 `find`(條件值,由 `cvOrmFind` 白名單檢核,非主鍵入口,見 R-FIND-01); `close`.
- 軸(測試輸入空間): 入口 {`insert`〔陣列、單一物件、`returnList`〕、`insertBulk`、`save`〔含 `autoInsert:false`〕、`del`、`selectByPk`} × id 值 {未帶 4 格(鍵不存在、`undefined`、`null`、`''`)、給了而非字串 16 種(`5`、`0`、`NaN`、`true`、`false`、物件、帶 `toString` 之物件、陣列、空陣列、`String`/`Number`/`Boolean` 包裝物件、`Symbol`、`BigInt`、函數、`Date`)、自有屬性之敵意物件 3 種、原型存取器回傳 `5`/`String` 包裝物件/`ownKeys` 拋錯之 Proxy/字串/拋錯〔2026-11-20 olv569 起,除「拋錯」外皆為繼承之未帶,見 R-PKOWN-01〕} × autoGenPk {true, false} + 批內索引(索引 1 給了非字串: `insert`/`insertBulk` 整批 reject 於 `data[1]`、不部分寫入,`save` 僅該筆失敗)+ 不回顯值(物件、`toString`、陣列、包裝物件、`Symbol` 之標記字串不出現於訊息與事件)+ 呼叫端物件不被改動(未帶者不寫回 id)+ 對照(字串主鍵、其他欄位為數字者不受影響).
- 測試: `test/unit-pk-given.test.mjs`(382 案);`test/unit-wellformed.test.mjs`〈autoGenPk 為 true 時未帶 id…〉改為未帶三種(原含 `id: 12345` 被換新主鍵,與本規則相反);單檔指令: `npx mocha --no-parallel test/unit-pk-given.test.mjs --timeout 180000`.
- 修前紅(對 HEAD 之 `src` 搭最終測試): `unit-pk-given` 382 案中**紅 249**(綠 133 為對照組: 未帶且 `autoGenPk` 為 true、`del`/`selectByPk`、自有敵意物件、良構字串);同批 `unit-probe-readable` 紅 79、`unit-write-pre-error` 紅 36(訊息期望改固定詞彙)、`unit-diaglog` 紅 2(src 檔清單、`throw` 全集計數);共 366 案紅(730 案中).
- 變異(第 557 項,`tmp/oro557b/mutate.mjs rule1`,`tmp` 副本單項變異,基準 399/399 綠〔`unit-pk-given` + `unit-autogenpk`〕): 未帶判定改回 `!isestr(id)`(紅 249)、不含空字串(紅 6)、不含 `null`(紅 6)、改為 `!id`(紅 42)、`autoGenPk` 為 `false` 時給了而非字串者改走未帶之整批通道(紅 125)、`chkPk` 放行非字串(紅 286)、`autoGenPk` 為 `false` 之未帶不拋(紅 21)、`String` 包裝物件仍換新主鍵(紅 20)、良構檢核不檢主鍵(紅 246),**9/9 全數轉紅**.
- 已知邊界: ① 未帶與給了並存於同一批且 `autoGenPk` 為 `false` 時,`procPk` 先報未帶(`without valid id`,依索引序遇到之第一筆未帶),給了者於其後之良構檢核才報,故兩者並存時報告之索引未必最小(兩者皆為整批 reject,結果同;`unit-pk-given`〈boundary〉釘住); ② 自有屬性之敵意物件主鍵於 `cloneDeep` 即拋錯,2026-11-20 起為固定詞彙 `invalid data: must be a readable value`(原為原錯誤;非 `not a string`,因複製階段不分辨頂層與巢狀,R-ALIGN-01 A3); ③ 〔2026-11-20 olv569 已由 R-PKOWN-01 解:原型存取器 `id` 屬繼承而視為未帶,不再以存取器回傳之字串為鍵寫入無 `id` 欄之列〕; ④ 給了而非字串之 `id` 同時為範圍外 `Date` 者,R-DATE-01 之 Date 範圍檢核先於良構檢核(既有優先序),整批 reject(含 `save`,不降逐筆),訊息為 `invalid data: Date year is out of range 0000-9999 at [data[<k>].id]`(`unit-pk-given`〈boundary〉釘住); ⑤ `data` 陣列元素本身為非物件(如 `['abc']`)且 `autoGenPk` 為 true 時,`procPk` 之 `v.id = …` 拋原生 `TypeError`(訊息含該值,既有行為,本輪未動,非主鍵規則範圍).

## R-PKOWN-01 主鍵只認自有可列舉之資料屬性(w-orm 系列全族規則,第 569 項)

- 狀態: 已套(2026-11-20,olv569,排程第 569 項;依據主控 `rules-569.md`、w-serv-orm 規則帳本 R-OBJ-01 規則 7 ①、共同規則一;參考實作 w-orm-lowdb 之 `isOwnPk`/`setPk`/`procPk`/`delCore` 與 w-orm-postgresql 之 `ownPk`).
- 成因: `cloneDeep` 複本保留原型,`procPk` 以 `get(v, 'id')` 讀得原型上之值(類別 getter、`Object.create({ id })`、凍結之原型)而判「已帶」;level 以 `valueEncoding: 'json'` 存值,只存自有可列舉屬性,故**以繼承值為鍵、值不含 `id` 欄**寫入(主鍵遺失)；庫內有同值列時 `insert` 跳過(`nInserted: 0`)、`insertBulk` 整批 reject(`can not insertBulk by existed id[...]`)、`save` 覆寫該列(`nModified: 1`)、`del` 刪除該列(`nDeleted: 1`).繼承值為數字、物件者(修前 `insert`/`insertBulk` reject、`save`/`del` 該筆 `ok: 0` 為 `not a string`)同形(把繼承值當主鍵).修前實測(`tmp/olv569/probe.mjs`,98 格: 入口 `insert`/`insertBulk`/`save`/`del` × 列形態 8 種〔繼承字串 3 種〕× 有無同值既有列 × `autoGenPk` + `selectByPk` 物件 + 單一物件鍵全在原型上),上述 1.0.69 行為逐格如列.
- 單一擁有者(`src/WOrmLevel.mjs`): `isOwnPk(v)`(`Object.prototype.propertyIsEnumerable.call(v, 'id')`,不呼叫 getter、不讀值)、`setPk(v, id)`(補值)、`procPk`(`insert`/`insertBulk`/`save` 共用)、`delCore` 之整批取鍵迴圈與逐筆判定(各一處,皆於既有 `guardRead` 內).
- 規則:
  1. **主鍵只認自有可列舉之資料屬性**: 列之 `id` 為繼承(原型鏈上,不論值之型別)或自有不可列舉者,視為**未帶**(與 `undefined`/`null`/`''` 同,R-PKGIVEN-01 規則 1): `autoGenPk` 為 `true` 補新主鍵,為 `false` 照既有未帶之整批 reject(`can not <入口> by data[<k>] without valid id when autoGenPk is false`,`save` 亦然).
  2. **補值不經賦值**: `setPk` 對物件列且 `id` 非自有可列舉者以 `Object.defineProperty(v, 'id', { value, writable: true, enumerable: true, configurable: true })` 定義(遮蔽原型),原型上之 setter 不被執行、凍結之原型/只有 getter 之原型不致拋 `TypeError`;自有可列舉者(值為未帶)與非物件之列(字串、數字,`null`/`undefined` 為輸入無效早退不進 `procPk`)維持賦值(原生 `TypeError` 訊息不變).
  3. **判定不得多讀有效輸入**: 先以既有路徑取值(`get(v, 'id')`,拋錯者 `mkInErr('data')`),值為未帶者短路;只有值為「給了」才查描述子(`noPk = id === undefined || id === null || id === '' || !isOwnPk(v)`,同一 `try` 內).繼承之存取器 `id` 之 getter 於 `insert`/`insertBulk`/`save` 讀 1 次、`del` 讀 2 次(整批取鍵與逐筆各 1,既有),其回傳值(含標籤不可讀者)**不探測、不使用**(R-PROBE-01 規則 5、S12 同步改).自有可列舉而給了之值不可讀者仍依 R-PROBE-01(`chkReadable` 之 `else if` 分支).**2026-12-28 起(R-OWNDATA-01): 繼承之存取器 `id` 讀 0 次.**
  4. **`del`**: 繼承之主鍵視為未給主鍵,該筆 `ok: 0` 附 `invalid id: not a string at [data[<k>].id]`(同 `chkPk(undefined)`),**不得刪除庫內同值之列**,繼承之有效字串不送進後端 `getMany`;已為無效者(繼承之空字串、數字)沿用原訊息(`string is empty`、`not a string`,不多查描述子).`save` 不得以繼承值覆寫/更新同值之列;`insert`/`insertBulk` 不得因繼承值跳過、撞鍵或寫入缺主鍵之列(補新主鍵後各入口之寫入站讀的 `v.id` 皆為自有屬性).
  5. **`selectByPk`** 收純量 `pk`,不適用(以測試釘住傳列物件回 `null` 且不發事件).非主鍵欄之繼承可列舉欄位之處置不變(不入規則;`unit-pk-own` 對照案釘住其不被存入).
  6. **函數等不是物件之元素不進入 `procPk`**: 於入口整批拒絕(`del` 為該筆 `ok: 0`),不讀其 `id` 與描述子(R-ROWSHAPE-01,2026-12-28 起).
- 盤點指令: Grep `src/WOrmLevel.mjs` 搜 `\bisOwnPk\(|\bsetPk\(`,預期(非註解): `isOwnPk` 定義 1、`procPk` 內 1、`delCore` 內 2(整批取鍵、逐筆);`setPk(` 定義 1 + `procPk` 呼叫 1;搜 `\.id = ` 預期 0 處(只於註解).`v.id` 於 `insertCore`/`insertBulkCore`/`saveCore` 之讀取皆在 `procPk` 之後(複本之 `id` 恆為自有屬性).
- 站點全集與判準(入口 × 列形態 × 有無同值列 × `autoGenPk`;列形態: 繼承字串〔普通原型、類別 getter、凍結之原型、自有不可列舉遮蔽繼承〕、自有不可列舉無繼承、繼承數字、繼承物件、自有可列舉〔對照〕):

| 入口 | 繼承/自有不可列舉(`autoGenPk` true) | 同(`autoGenPk` false) | del | 判準 | 測試 |
|---|---|---|---|---|---|
| `insert`(陣列、單一物件) | 補新主鍵(UUIDv7,自有可列舉)寫入;同值既有列原樣 | 整批 reject(without valid id),error 事件恰一次 | — | 已套 | `unit-pk-own` |
| `insertBulk` | 同上 | 同上 | — | 已套 | 同上 |
| `save`(陣列、單一物件) | 補新主鍵並插入(`nInserted: 1`);不覆寫同值列 | 整批 reject | — | 已套 | 同上 |
| `del` | — | — | 該筆 `ok: 0`(not a string);同值列在 | 已套 | 同上 |
| `selectByPk` | `null`、不發事件 | 同 | — | 不適用(釘住) | 同上 |

- 軸(測試輸入空間 `unit-pk-own`,257 案): 入口 {`insert`、`insertBulk`、`save`}(×陣列/單一物件)與 `del` × 列形態 7 種(上列,繼承字串 4 種與「自有不可列舉無繼承」各含「有同值既有列」,自有不可列舉者另種其自有值之既有列)× `autoGenPk` {true,false};批次混合(自有/繼承交錯,同批相同繼承值各得新主鍵,`autoGenPk` false 索引為首筆未帶者);`del` 混合批次(索引 0~4:繼承同值列、自有存在、自有不存在、繼承數字、重複);對照: 自有字串、自有遮蔽繼承、自有存取器(複製為資料屬性)、自有可列舉遇庫內同值既有列(insert 跳過、insertBulk reject、save 合併、del 刪除,× `autoGenPk`)、`del` 自有遮蔽繼承、繼承空字串/數字之 `del` 原訊息、繼承之可列舉非 `id` 欄不存入、單一物件鍵全在原型上(輸入無效早退)、陣列內鍵全在原型上(視為未帶)、`selectByPk` 傳物件;`del` 繼承字串不送進 `getMany`(spy,並驗回傳與庫內);讀取次數(自有存取器 1、繼承存取器 insert 類 1/del 2,× `autoGenPk` × 4 入口,並驗通道);補主鍵不執行 setter(3 入口);非物件之列(字串、數字)之原生 `TypeError` 與未帶拒絕(3 入口 × `autoGenPk`);Proxy 函數列之陷阱拋錯(4 入口 × `autoGenPk`)與短路(`autoGenPk` false 未帶、`del` 之無效值不查描述子);函數列之自有不可列舉 `id`(`cloneDeep` 不剝除者,唯一能鑑別「可列舉」判準之載體).驗證一律於案末關閉實例後直讀 `Level`(每筆之鍵等於其 `id` 欄且資料庫非空,抓得到「鍵對而值無 `id`」之形狀).
- 測試與既有測試之改釘(2026-11-20): 新增 `test/unit-pk-own.test.mjs`(257 案);改釘之既有測試(原把原型存取器 `id` 當主鍵來源者): `unit-pk-given`〈id read through a prototype accessor〉(386 案: 回傳字串/數字/包裝物件/不可讀者一律為繼承之未帶,`autoGenPk` true 補新主鍵、false 整批 reject)、`unit-probe-readable`〈id read through a prototype accessor〉(171 案: 標籤不可讀之回傳值不探測)、`unit-align-readable`〈A2〉(218 案: 移出「id getter 回已撤銷 Proxy」與「id setter 拋錯」二案,各改由 `unit-probe-readable`、`unit-pk-own` O9 釘住)、`api-diagwire`〈逐筆處理中拋出含憑證之外來錯誤〉(51 案: 改釘讀取次數與通道).單檔指令: `npx mocha --no-parallel test/unit-pk-own.test.mjs --timeout 180000`.
- 修前紅(對 HEAD 之 `src` 搭最終測試,5 檔 1083 案中紅 217): `unit-pk-own` 257 案紅 170(綠 87 為對照: 自有 id、`del` 繼承數字/物件/空字串、自有不可列舉無繼承、非物件之列等修前即正確者)、`unit-pk-given` 紅 24、`unit-probe-readable` 紅 19、`api-diagwire` 紅 4、`unit-align-readable` 0.
- 變異(第 569 項,`tmp/olv569/mutate.mjs`,副本單項變異,跑 `unit-pk-own`、`unit-probe-readable` 2 檔,基準 M00 428/428 綠): **16/16 全數轉紅**——`procPk` 不查自有(紅 166)、取值與查描述子之順序〔先查描述子且繼承者不取值,紅 9;失去短路,紅 3〕、`setPk` 補值改賦值(紅 40)/補為不可列舉(紅 90)/去掉非物件守門(紅 6)、`del` 逐筆不查自有(同值列被刪,紅 18)/整批取鍵不查自有(紅 3,`getMany` spy)/對已無效者亦查自有(改訊息,紅 2)/整批取鍵與逐筆各自失去短路(各紅 1)、`isOwnPk` 改 `in`(=修前行為,紅 189)、改 `hasOwnProperty`(E01,紅 3,以函數列之自有不可列舉 `id` 鑑別;資料列因 `cloneDeep` 不複製不可列舉屬性而無差)、先查可讀性再查自有(紅 18)、`procPk` 之查描述子移出 `try`(紅 6)、`del` 整批取鍵之查描述子移出 `guardRead`(紅 2).
- 已知限制:
  ① **非主鍵欄之繼承可列舉欄位**: 各入口既有處置不變(不在本規則;`insert`/`insertBulk`/`save` 皆不存入繼承欄位,`save` 更新既有列者自 2026-12-26 起,R-MERGETYPE-01 規則 3).
  ② **逐筆遮罩通道之刺激消失**: `save` 逐筆路徑原只有「原型存取器 `id` 於複本之後第 N 次讀取拋出外來值」能觸發 `outMsg` 遮罩(`unit-save` 本即註明逐筆失敗路徑於本庫不可達);`id` 成自有屬性後該刺激不存在,`outMsg` 站僅餘原始碼鎖定(`unit-diaglog` 之 `err: outMsg(err)` 計數),`api-diagwire` 該案改釘讀取次數與固定詞彙/`not a string` 通道.
  ③ **`del` 逐筆之 `guardRead` 內描述子查詢**: 與整批取鍵讀同一描述子,整批取鍵先拋;逐筆之保護僅對「第 N 次才拋」之有狀態陷阱有意義(同 R-ALIGN-01 已知邊界①),未另造測試.
  ④ **繼承存取器 `id` 之 getter 仍被執行 1 次**(既有路徑取值,且為判定「給了與否」所必需;拋錯者轉固定詞彙),其回傳值不使用.
- 變更紀錄: 2026-11-20 新增(olv569).

## R-PKMAP-01 主鍵存在性之對照表: 以 Map 判定,不得以一般物件加 `in`(含 wsemi `haskey`)

- 狀態: 已套(2026-10-21,第 66 項批 1c run02〔任務⑦〕;來源: 批 1b 報告 §6 之範圍外觀察與主控複審;比照 w-orm-lmdb 2026-10-12 之 R-DELALL-01 規則 2「不得以一般物件加 `in`(含 wsemi `haskey`)判定」;報告 `批1-level-lowdb-run02-修正報告.md`(主控任務 20261020172106)).與 w-orm-lowdb 同一規則.
- 成因: 修前 `getKpValues` 回傳一般物件 `kp = {}`([主鍵 → 現值]),`insertCore`/`insertBulkCore`/`saveCore`/`delCore` 以 `haskey(kp, id)`(即 `id in kp`)判定主鍵是否已存在、以 `get(kp, id)`、`kp[id] = v`、`delete kp[id]` 存取.`in` 走原型鏈,主鍵為 `Object.prototype` 之成員名(`constructor`、`toString`、`valueOf`、`hasOwnProperty`、`isPrototypeOf`、`propertyIsEnumerable`、`toLocaleString`、`__proto__`、`__defineGetter__`、`__defineSetter__`、`__lookupGetter__`、`__lookupSetter__`,共 12 個)時恆為真,資料庫實無該主鍵: `insert` 回 `{n:1,nInserted:0,ok:1}` 而**靜默不寫入**(`returnList` 之該筆亦 `nInserted:0`)、`insertBulk` 誤報 `can not insertBulk by existed id[…]`、`save` 回 `nModified:1` 而非 `nInserted:1`(且不發 `insert` 事件)、`del` 回 `{n:1,nDeleted:1}` 而實未刪任何列.另 `kp['__proto__'] = v` 不建立自有屬性而是**改寫 `kp` 之原型**,使該筆之欄位名被誤認為他筆之主鍵: 同批 `[{id:'__proto__',name:'x'},{id:'name'}]` 之第二筆被判已存在而不寫入;`save` 時 `get(kp,'name')` 取到第一筆之 `name` 字串,`merge({}, 'x', …)` 將字串展開為 `{"0":"x"}` 寫入,**資料損毀**(修前探針 `tmp/probe-proto-id.mjs` 重現: 讀回 `{"0":"y","id":"name","q":1}`).
- 重現用工具腳本(修前探針 `tmp/probe-proto-id.mjs`、lowdb 版產生器 `tmp/gen-lowdb-protokey.mjs`、變異 `tmp/mutate-protokey.mjs`)本機 `./tmp/` 已於結案時清除,備份於主控任務 20261020172106 之 `批1-evidence/run02/tools/`(探針全文輸出於 `…\logs\`).
- 單一擁有者: `getKpValues`(建構對照表之唯一處,回傳 `Map`).
- 規則:
  1. **對照表為 `Map`**: `getKpValues` 回傳 `new Map()`,鍵為主鍵字串(`insert`/`insertBulk`/`save`/`del` 之 `id` 恆已通過 `chkPk`,為字串),存取一律 `has`/`get`/`set`/`delete`;使用端字串為鍵之容器**不得**用一般物件加 `in`、`haskey`、`kp[id]`、`get(kp, id)`、`delete kp[id]`.
  2. 同批同主鍵之後筆須得見前筆之結果(`insert`/`insertBulk` 之 `set`、`save` 之 `set`、`del` 之 `delete`)之既有語意不變.
  3. 12 個原型成員名(及一般名稱)之 `insert`/`insertBulk`/`save`/`del`/`selectByPk` 往返結果與一般字串主鍵相同;以 `__proto__` 為主鍵之紀錄其欄位名不影響他筆.
- 盤點指令: Grep `src/WOrmLevel.mjs` 搜 `haskey\(|import haskey|kp\[|get\(kp|delete kp|\bkp = \{\}`.預期 0 處(`haskey` 之 import 已移除,僅註解行含該字);再搜 `getKpValues\(|kp\.(has|get|set|delete)\(`.預期: `getKpValues(` 定義 1 + 呼叫 4(`insertCore`、`insertBulkCore`、`saveCore`、`delCore`)、`kp.has(` 4(各入口 1)、`kp.get(` 1(`saveCore`)、`kp.set(` 5(`getKpValues` 1、`insertCore` 1、`insertBulkCore` 1、`saveCore` 2)、`kp.delete(` 1(`delCore`).
- 站點全集與判準: ① `getKpValues`(`new Map()`,已套);② `insertCore` 之 `kp.has`/`kp.set`(已套);③ `insertBulkCore` 之 `kp.has`/`kp.set`(已套);④ `saveCore` 之 `kp.has`/`kp.get`/`kp.set`×2(已套);⑤ `delCore` 之 `kp.has`/`kp.delete`(已套);⑥ `selectByPkCore`: 直接 `client.get(pk)`,無對照表(不適用);⑦ `select`/`delAll`: 不接受主鍵對照(不適用).level 無模組層以使用端字串為鍵之容器(對照 lowdb 之 `kpGqueue`、`readData`).
- 軸(測試輸入空間): id 12 個原型成員名 + 7 個對照組(`prototype`、`length`、`toJSON`、`then`、`__proto`、`proto__`、`id`)= 19 × 12 個 `it`(`insert` 新增與重複、`insert` returnList、`insertBulk` 新增/重複/同批重複、`insertBulk` 與一般主鍵同批、`save` 新增(含 `insert` 事件)、`save` 合併與等值(`nModified`)、`save` `autoInsert:false` 未命中與命中、`save` 同批同主鍵、`del` 存在/重複、`del` 不存在(他列不受影響)、`del` 同批重複、`selectByPk` 未命中與命中)+ 12 名同批 × {`insert`、`insertBulk`、`save`、`del`} + `__proto__` 列之欄位名交叉污染 {`insert`、`insertBulk`、`save`、`del`(2 組)、`selectByPk`/`save`/`del` 對欄位名 `name`、`k`、`v`(`k`、`v` 為 lowdb 對照表值之欄位名,於 level 為一般欄位名,兩套件共用同一測試主體)} + 位址名稱(`db`/`cl`/資料夾名為原型成員名)對照 2 + 成員名全集 1.
- 測試: `test/unit-protokey.test.mjs`(242 案 = 228〔19 id × 12〕+ 12 名同批 4 + 交叉污染 7 + 位址名稱 2 + 成員名全集 1;level 約 57 秒,因每案開關 LevelDB 約 200 ms).單檔指令: `npx mocha --no-parallel test/unit-protokey.test.mjs --timeout 180000`.與 w-orm-lowdb 之同名檔共用同一測試主體(差異僅 `mk`、`closeWo`、`before`/`after`;lowdb 版由 level 版經 `tmp/gen-lowdb-protokey.mjs` 產生,腳本結案備份).
- 修前紅(對 `tmp/pre/src/WOrmLevel.mjs`,即本次動工前之工作樹 src 副本,搭最終測試,`mocha` 自 `tmp/pre` 執行): 242 案中**紅 143、綠 99**(綠者 = 對照組 7 id × 12 = 84 + 成員名全集 1 + 位址名稱 2 + 12 名各 1 案之「`save` 合併與等值」〔該案先以 `save` 建列而不斷言其回傳,其後兩次 `save` 之斷言修前恰與修後相同〕= 99;12 名同批 4 案與交叉污染 7 案全紅);對照組 0 案紅.修前探針 `tmp/probe-proto-id.mjs`(12 名 × 各入口,印實際回傳)重現: 全部 12 名 `insert` 回 `nInserted:0` 且 `selectByPk` 為 `null`、`insertBulk` 報 `existed id[X]`、`save` 回 `nModified:1`、`del` 回 `nDeleted:1`;交叉污染: `insert([{id:'__proto__',name:'x'},{id:'name'}])` 只寫入 `name` 一筆(`__proto__` 被吞)、`save` 後讀回 `{"0":"y","id":"name","q":1}`(資料損毀).
- 變異(`tmp/mutate-protokey.mjs <repo根> WOrmLevel.mjs`,8 項 + 基準 M00,皆於副本 `tmp/mut-pk/<名>/{src,test}`,以賦值語意重建一般物件〔含 `__proto__` 改寫原型〕之輔助 `inKp`/`ObjKp` 還原修前語意,`--bail`): L01 `insertCore` 改 `in`、L02 `insertBulkCore` 改 `in`、L03 `saveCore` 改 `in`、L04 `delCore` 改 `in`、L05 `getKpValues` 改回一般物件(整體還原)、L06 `delCore` 不 `delete`、L07 `insertBulkCore` 不 `set`、L08 `saveCore` 新增路徑不 `set`,**8/8 全數轉紅**(基準全綠 242).`saveCore` 之 `kp.get` 改回物件取值為**等價變異**(僅於 `kp.has` 為真後讀取,同一鍵之自有值相同),未列入.
- 已知限制: ① 只處理以使用端字串為鍵之對照表;資料欄位名為 `__proto__` 者(數據內容,非主鍵)不在本規則,見 R-MERGETYPE-01 規則 3;② 既有資料庫內以原型成員名為主鍵者(修前 `insert` 不寫入,故不會有;`save` 修前可寫入)照常讀取,不需遷移.
- 變更紀錄: 2026-10-21 新增;修前 `haskey(kp, id)` 等,見〈破壞性變更紀錄〉.
