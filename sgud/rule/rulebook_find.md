# 規則帳本:條件(find)

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## R-FIND-01 條件(find)之入口檢核

- 狀態: 已套(2026-10-17,第 33 項批 1;外審處置見 `run02-實作報告.md`(主控任務 20261017093849)).
- 單一擁有者: `procFind`(`:307`,`select` `:475`、`delAll` `:1296` 於 `serialize` 佇列之外呼叫)、轉譯層 `isoFind`(`:256`,Date 範圍檢核見 R-FIND-02)與 select/delAll 共用之逐筆判定 `mkMatch`(`:296`,含 `hasProtoName` `:278`).(行號為 2026-10-19 第 2 次執行〔R-DATE-01〕後現況.)共用規則與契約案例表之單一擁有者為 wsemi(`src/cvOrmFind.mjs`、`src/_cvOrmFindCases.mjs`,wsemi ≥ 1.9.19,其帳本 R-FIND-01);本套件**不得**自行放寬運算子或欄名,亦不得把後端專屬限制搬入共用函數,不傳 `opt`(`$in` 上限即共用預設 10000).
- 規則:
  1. 入口順序: closed(`isClosed` → `procClosed`)→ find 檢核(`procFind`)→ `serialize` 佇列 → 讀取.檢核置於佇列**之外**,失敗者發出 `error` 事件(reject 之前恰一次)後直接 reject(`Promise.reject`),訊息原樣(`invalid find: <原因> at [<路徑>]`),不發 `change`,不占用佇列、不等候先前排入之操作,不讀取、不刪除.
  2. 檢核所回傳之全新 null 原型複本為其後**唯一**使用之條件: `selectCore(fc)`、`delAllCore(fc)` 內之 `mkMatch(複本)` 與錯誤訊息皆用複本(Core 之參數名仍為 `find`,即檢核後之複本),不再讀呼叫端之 `find`;`select` 以 `ltdt.filter(mkMatch(複本))`,與原 `q.find(ltdt).all()` 等價(mingo 之 `find` 即以 `test` 過濾);複本無自有鍵(`Reflect.ownKeys(find).length === 0`,即未給、`undefined`、`{}`)走「全部」分支.已移除 `iseobj(find)` 之分支判斷.
  3. **Date 於轉譯層轉 ISO 字串**: 本套件以 JSON 存值(`valueEncoding: 'json'`),Date 存入後為 `toISOString()` 之字串,條件內之 Date 不轉則恆不命中(修正前 E05/C09/I17).`isoFind` 就地轉換複本內所有 Date(物件與陣列皆以 `Object.keys` 走訪;複本無共享參照、無環),只改複本,不改呼叫端之物件.
  4. `select` 與 `delAll` 經同一檢核、同一規則(系列最低要求①).
  5. `useCache` 已填入快取時,壞條件仍 reject,合法條件亦只用複本.
  6. 本套件屬 MongoDB 式族(`$ne: x`、`$nin` 含 null 與缺欄之列,`$ne: null` 排除之),命中集合取案例表 `ids.mongo`.
  7. **欄名同於 `Object.prototype` 成員**(`constructor`、`toString`、`hasOwnProperty`、`valueOf` 等,白名單內合法): mingo 7.2.4 以屬性存取取值,其原型成員過濾因 `new Set(….find(...))` 之筆誤(應為 `filter`)失效,數據無此自有欄位時取到繼承之函數而非缺欄,使 `{constructor:null}` 無命中、`{constructor:{$ne:null}}` 命中全部而 delAll 刪光(修前即如此).`hasProtoName` 判定複本之欄名(含 `$and/$or` 內子條件)是否屬 `Object.prototype` 成員,是者 `mkMatch` 改以 null 原型淺複本判定(命中者仍回傳原數據),否者直接 `q.test(v)`.
- 盤點指令: Grep `src/WOrmLevel.mjs` 搜 `cvOrmFind\(|procFind\(|mkMatch\(|new Query\(|iseobj\(find\)|isoFind\(|hasProtoName\(`.預期: `cvOrmFind(` 1 處(procFind 內)、`procFind(` 2 處呼叫(select、delAll)+1 定義、`mkMatch(` 定義 1 + 呼叫 2(皆在 Core 內傳複本)、`new Query(` 1 處(mkMatch 內)、`iseobj(find)` 0 處.
- 站點全集與判準: `select` `:475`(檢核)、`:435`(判定)已套;`delAll` `:1296`(檢核)、`:1222`(判定)已套;`selectCore`/`delAllCore` 只收複本(`:419`、`:1205`);其餘函數不接受 find(不適用).
- 軸(測試輸入空間): 案例表 241 案 × {select, delAll} ×(REJ 案: 訊息**逐字等於** `cvOrmFind` 直接給出者、error 事件恰一次且先於 reject、不發 change(只計本函數之 change)、資料不變; OK/ALL 案: 命中集合、刪除集合 = select 命中集合、`n`/`nDeleted`)+ 複本(翻轉讀值之 Proxy ×{頂層, `$or` 內, 運算子物件內}×{select, delAll}; 熱快取×{select, delAll}; `ownKeys` 第 1 次回 `['g']` 其後回 `[]` 之 Proxy;呼叫端物件含 Date 不被改動)+ Date(`$eq $ne $gt $lt $lte $in $nin`、`$or`、`$and`、範圍,含完整 `{n,nDeleted,ok}`)+ 原型成員欄名(14 種條件 × {select, delAll} + 對照組)+ 時序(已關閉先於檢核;關閉進行中先於檢核;檢核途中被關閉仍為 invalid find;檢核先於讀取,以無法解碼之紀錄驗證;壞條件於先前排入之 `insertBulk` 完成前即 reject,證明檢核在佇列之外;`useCache`).
- 測試: `test/unit-find-whitelist.test.mjs`(286 案).單檔指令: `npx mocha --no-parallel test/unit-find-whitelist.test.mjs --timeout 180000`.
- 修前紅(對 HEAD 副本,腳本 `tmp/runvariant.mjs`、`tmp/classify.mjs`、`tmp/reconcile.mjs`): 案例表 239 案(H19、H20 未對修前版執行)中**判定紅 124 案** = 原 191 形狀內 96 案(= 審計矩陣 level 95 − 重判 3(F04、F05、F20 由應拒收改為應接受)+ 重判 1(H09 由應接受改為應拒收)+ Date 條件 3(E05、C09、I17,方案 §7.4 之「另加 3」))+ 新增案 28 = 124(此數只看案例表);**最終測試對 HEAD 之 mocha 層紅 200 案(共 284 案,未含 H19、H20)**.修後 286 全綠,全套 466(基準 180 + 286)全綠.
- 變異(`tmp/mutate2.mjs`,22 項 + 1 項等價變異 + 基準 M00,皆於副本): select/delAll 各自「改用原物件」「不檢核」「檢核移入佇列內」「在佇列外先讀再檢核」「熱快取時改用原物件」,「檢核移到已關閉之前」,「reject 時不發 error 事件」,`isoFind` 「不轉」「不走訪物件」「改為 toString」,空條件邊界與「空條件改為無命中」,及「原型成員欄名: 不啟用 null 原型檢視 / hasProtoName 恆假 / 不遞迴 `$and/$or`」,全數轉紅(最少僅 1 案抓到者: 檢核移入佇列內、熱快取改用原物件;在佇列外先讀再檢核被 1~2 案抓到).`isoFind` 之陣列分支與物件分支等價(`Object.keys` 涵蓋陣列),已刪除該冗餘分支(該變異為等價變異); 「procFind 於實例已關閉時改寫為 closed」亦為等價變異: level 之 `close()` 排入 serialize 佇列,不會在檢核之同步執行期間改變 status.
- 已知限制: ① 規則在 wsemi,其調整時本套件案例表測試即為偵測器;② H19、H20 兩案未對修前版執行;③ 非 Date 之 JSON 序列化差異(如 `undefined` 欄、`NaN`)不在白名單內,由檢核 reject;④ **Date 以 ISO 字串字典序比較(設計 D2)**: 與字串型欄位亦會比較;範圍比較僅在所有 Date 皆介於西元 0000–9999 年時正確(`toISOString()` 於範圍外輸出 `+yyyyyy-`/`-yyyyyy-` 前綴,如 `new Date(8.64e15)` 哨兵會被 `$lt 現在` 命中而被 delAll 刪除; 外審 opus F1/F6,sol 亦見於輸入空間覆核)——已於 README、JSDoc、規格 T11.4 載明;**條件側範圍外 Date 已於 2026-10-19 改為 fail-closed(見 R-FIND-02)**,數據側之範圍外 Date 已於 2026-10-19 改為寫入時 reject(R-DATE-01),資料庫內既有之範圍外 Date 字串仍會誤序(R-FIND-02 規則 5); ⑤ **shared 缺口(歸 wsemi)**: `cvOrmFind` 對「原型被改為 null/`Object.prototype` 且帶自有可列舉鍵之內建物件」與「被 Proxy 包住者」仍接受(後者被當空條件而 delAll 刪光全表),錯誤路徑於存取器/描述子 trap 出錯時缺該欄名,已回報主控; ⑥ 值非物件之紀錄(他方寫入): mingo 對純量文件回傳純量本身,任何欄名之等值條件皆命中值相等之純量紀錄(select 與 delAll 一致,修前即如此).
- 變更紀錄: 2026-10-17 新增;修正前 `iseobj(find)` 為假者一律走全部分支,`select` 回全表、`delAll` 刪光全表,且 Date 條件對 `$eq/$gt/$gte/$lt/$lte/$in` 恆不命中、對 `$ne/$nin` 恆命中(delAll 可刪光全表);見〈破壞性變更紀錄〉.同日外審後修正: 原型成員欄名(規則 7)、README 破壞性變更節之不實敘述(類別實例、`$in:[undefined]`、Date)與 `$ne:null`、陣列欄位、字串限制、Date 限制之說明、測試補強(訊息逐字、熱快取、ownKeys 翻轉、運算子物件翻轉、檢核先於讀取、關閉進行中).

## R-FIND-02 轉譯層之 Date 範圍檢核(fail-closed)

- 狀態: 已套(2026-10-19,第 67 項;來源為第 33 項批 1 外審 opus F1/F6,主控裁示 fail-closed,見 `run02-複審.md`(主控任務 20261017093849);與 w-orm-lowdb 同一規則同一改法;報告 `run01-修正報告.md`(主控任務 20261019191931)).
- 單一擁有者: 轉譯層 `isoFind`(R-FIND-01 規則 3 之 Date→ISO 轉換處,由 `procFind` 呼叫).共用檢核 wsemi `cvOrmFind`(≥ 1.9.20)接受一切有效 `Date`(含範圍外),故本檢核**屬本套件轉譯層**,不改 wsemi,亦不得搬入共用函數.
- 成因: 數據以 JSON 存值,Date 為 `toISOString()` 字串,條件內之 Date 轉 ISO 字串後以**字典序**比較(設計 D2).年份介於 0000–9999 之 `toISOString()` 恆為 24 字元 `YYYY-MM-DDTHH:mm:ss.sssZ`,字典序 = 時間序;年份 < 0 或 > 9999 者帶 `-yyyyyy-`/`+yyyyyy-` 前綴(27 字元),且 `+`(0x2B) < `-`(0x2D) < 數字,字典序與時間序顛倒——例: `delAll({ t: { $gt: new Date(8.64e15) } })`(語意「晚於最大日期」,應無命中)會因 `'2026-…' > '+275760-…'` 而命中並刪除所有帶日期之數據;`{ $lt: new Date(8.64e15) }` 則恆無命中.
- 規則:
  1. `isoFind` 於每個 Date 轉換處,以**轉換所得之同一個字串**(檢查之值即使用之值)檢核形狀 `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`(即年份 0000–9999);不符者 `throw new Error('invalid find: Date year is out of range 0000-9999 at [<路徑>]')`,由 `procFind` 既有 `try/catch` 走 `emitError` 後 reject(訊息格式同 `cvOrmFind`: `invalid find: <原因> at [<路徑>]`,路徑為 `find`、`.欄名`、`[索引]`,**不回顯值**,過長截短規則同 wsemi: 單鍵 > 30 字元截為前 30 加 `...`,全路徑 > 120 取 `...` 加末 100 字元).
  2. 邊界: `0000-01-01T00:00:00.000Z`(-62167219200000)與 `9999-12-31T23:59:59.999Z`(253402300799999)**接受**;`-000001-12-31T23:59:59.999Z`(-62167219200001)、`+010000-01-01T00:00:00.000Z`(253402300800000)、`new Date(8.64e15)`、`new Date(-8.64e15)` **reject**.
  3. 位置全集: 檢核與 R-FIND-01 規則 3 共用同一走訪,凡複本內之 Date 皆經過——欄位直接等值、`$eq $ne $gt $gte $lt $lte`、`$in $nin` 之元素、`$and/$or` 內各位置(含巢狀);任一位置範圍外則整批 reject,同條件內其餘 Date 即使在範圍內亦然.
  4. `select` 與 `delAll` 同一道檢核(入口 `procFind`,於 `serialize` 佇列之外、任何讀取之前;已關閉先於本檢核,`cvOrmFind` 自身之 reject 先於本檢核);reject 時 `error` 事件於 reject 前恰一次、不發 `change`、不讀取、不刪除.
  5. **數據側(2026-10-19 第 2 次執行,使用者裁示採 A,改為寫入時 reject,見 R-DATE-01)**: 第 1 次執行時本條為「數據側不改」(寫入範圍外 Date 照存為 `+yyyyyy-…`/`-yyyyyy-…` 字串);現 `insert`/`insertBulk`/`save` 寫入時整批 reject 範圍外 Date.**資料庫內既有之範圍外 Date 字串仍無法以 Date 條件正確比較**(例: 舊版存入之 `+275760-09-13T…`,範圍內條件 `{ t: { $lt: new Date() } }` 仍因字典序命中它而被 `delAll` 刪除),既有資料不遷移、不改讀取,已載明於 README、`select`/`delAll` JSDoc.
- 盤點指令: Grep `src/WOrmLevel.mjs` 搜 `isoFind\(|reIsoDate|toISOString`.預期(不計註解行): `toISOString` 1 處(`:258`,`isoFind` 內,條件側 Date→ISO 之唯一轉換處)、`reIsoDate` 定義 1(`:165`)+ 使用 2(`:259` 條件側,`:228` 寫入側 `chkDataDate`,見 R-DATE-01)、`isoFind(` 遞迴 1(`:269`)+ `procFind` 內呼叫 1(`:309`).條件側不得出現第二處 Date→字串轉換.
- 站點全集與判準: `isoFind` 之 Date 分支(已套);`procFind`(`select`、`delAll` 兩入口,已套);其餘函數不接受 find(不適用).
- 軸(測試輸入空間): 邊界值{接受: 0000 起點、9999 終點; reject: 年 -1 末刻、年 10000 起點、`8.64e15`、`-8.64e15`}× 位置{直接等值, `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`(首/中/末元素), `$nin`, `$and` 內, `$or` 內, `$and`+`$or` 巢狀, 與合法 Date 並列, 範圍外 Date 與範圍內 Date 同一欄之多運算子}× {select, delAll}(reject 者: 訊息逐字含路徑且不回顯值、error 事件恰一次且先於 reject、不發 change、資料不變;接受者: 命中集合正確且 delAll 刪除集合 = select 命中集合)+ 修前紅場景(`$gt 哨兵` 的 delAll 不得刪光帶日期之數據)+ 時序(已關閉先於本檢核、`cvOrmFind` 之 reject 先於本檢核、壞條件於先前排入之 `insertBulk` 完成前即 reject、`useCache`、檢核先於讀取)+ 呼叫端物件之 Date 不被改動 + 數據側(資料庫內既有之範圍外 Date 字串〔以字串直接寫入模擬舊版〕已載明之不可正確比較;寫入側之拒收改由 R-DATE-01 `unit-date-write.test.mjs` 承擔)。
- 測試: `test/unit-find-whitelist.test.mjs` 之 `describe('date-range')`(165 案: 接受 17 + 內側邊界值 8 值×9 運算子×{select,delAll}(8 案)、拒收 4 值×27 位置、字典序顛倒場景 8、cvOrmFind 訊息優先 2、Date 形態 5(子類別/自訂 `toISOString`/自訂 `getTime`/跨 realm/自訂 `Symbol.toStringTag`)、路徑格式 11(逐字等於 `cvOrmFind` 對同結構給出之路徑)、數據側 1〔第 2 次執行改為以字串模擬舊版既有資料〕、時序 4(已關閉先於檢核/佇列之外/`useCache`/檢核先於讀取)、邊界存值 1).單檔指令: `npx mocha --no-parallel test/unit-find-whitelist.test.mjs --grep "date-range" --timeout 180000`.全套 645(基準 480 + 165)全綠.
- 修前紅(對 git HEAD 之 src 搭最終測試,腳本 `tmp/run-head.mjs`): date-range 165 案中**紅 135、綠 30**(綠者為接受側與數據側之對照組).修前探針 `tmp/probe-sentinel.mjs` 重現: `delAll({ t: { $gt: new Date(8.64e15) } })` 刪除全部 4 筆帶日期之資料(`$lt` 哨兵則恆無命中);數據側 `delAll({ t: { $lt: 現在 } })` 刪除哨兵(n=2)——後者**修後仍然如此**(規則 5,數據側不改).
- 變異(`tmp/mutate-date.mjs`,26 項 + 基準 M00,皆於副本;結果 `tmp/mut-level.txt`): 拿掉檢核(M01)、只檢上界(M02)、只檢下界(M03)、誤拒 9999 年(M04)、誤拒 0000 年(M05)、誤拒端點內側年份(M24、M26)、略過陣列元素(M06)、略過 `$and/$or`(M07)、略過 `$in/$nin`(M08)、略過直接等值(M09)、略過 `$ne/$nin`(M10)、只檢 `+` 或只檢 `-` 前綴(M16、M17)、reject 時不發 error 事件(M11)、訊息回顯值(M12)、陣列索引路徑格式(M13)、delAll 不檢核(M14)、select 不檢核(M15)、路徑截短之 5 種變異(M18–M23)、reject 時改寫呼叫端物件(M25),**全數轉紅**(最少僅 1 案抓到者: M18、M21、M22、M26).檢核置於佇列外/讀取前之位置與 R-FIND-01 共用同一 `procFind`,其變異已由 R-FIND-01 之既有變異與本節時序測試覆蓋.
- 外審(2026-10-19,依 主控之 `review-score-format.md`): sol(`gpt-6.1-sol`/max)提出 3 條(皆「中」,皆屬實): F01 長 Unicode 欄名於 30 碼元處切開代理對時路徑與 `cvOrmFind` 不同(自查已先發現並修,`pathKey`)、F02 接受側內側邊界值與多位置之測試缺格(已補)、F03 拒收案例未檢查實際傳入之同一條件物件(已改為傳同一 `f` 並逐節點比對,對應變異 M25);beam(`opencode/beam-free`/xhigh)開跑約 1 分鐘後無輸出,15 分鐘後依規定終止,未產出報告.
- 已知限制補充(外審 sol 數據側觀察,屬規則 5 之延伸,不修): 資料含 `+275760-…` 時,`$gt: 9999 年底` 按時間序應命中卻無命中(漏命中);範圍外 Date 之資料彼此間亦反序;條件為「已序列化之字串」(如 `'-271821-…'`)時不經 Date 檢核.README 已載明雙向性.

## 〔條件(find)之支援範圍〕(主控 2026-10-16 依使用者交辦寫入;2026-10-17 白名單實作後更新)

- 系列盤點與處置原則:dspec 之 `w-orm系列條件語法支援盤點.md`.
- 轉譯路徑(2026-10-17 起):入口先經 wsemi `cvOrmFind` 檢核(R-FIND-01)並把複本內 Date 轉 ISO 字串,select 以 mingo 7.2.4 之 `new Query(複本).find(...)`、delAll 以同一複本之 `q.test(dt)` 逐筆判定(同一引擎、同一條件複本).
- 支援範圍(2026-10-17 起):**系列條件白名單**(〈系列條件白名單〉;細節與上限見 wsemi `cvOrmFind` 與規格 T11)——頂層未給/`undefined`/`{}` 為全部、欄位等值(純量)、`$eq $ne $gt $gte $lt $lte`、`$in $nin`、文件層 `$and $or`;mingo 運算子全集自此**不再支援**(原支援範圍見〈破壞性變更紀錄〉).
- 不支援之處置:白名單外者由 `cvOrmFind` 於入口整批 reject(`invalid find: <原因> at [<路徑>]`),不再仰賴 mingo 之 `unknown query operator`.
- 語意:NULL 為 MongoDB 式(`{f:null}` 含缺欄;`$ne`、`$nin` 亦含 null 與缺欄之列;`$ne:null` 排除缺欄與 null);可攜寫法見 README.原 README 註解「mingo 不支援 regex」與 mingo 7.2.4 不符之文件錯誤已於 2026-10-17 更正為「系列條件白名單不支援 `$regex`」(`README.md`、`g-basic.mjs`).
- 已查證之限制:`$where`、`$function` 只接受 Function 物件(mingo 無 `new Function`/`eval`),經 JSON 傳入之條件不能執行程式碼——非缺陷.
- ~~待辦/系列議題:非物件之 find 視為無條件~~ 已於 2026-10-17 依〈delAll 與 find 之頂層語意〉B 裁示修正(傳了值卻不是條件物件者 reject).
- **非缺陷聲明**:本套件之支援範圍(運算子集合、NULL、`$regex`、大小寫之語意)屬設計.**不得**僅因「MongoDB 或其他 w-orm 套件支援」而視為缺陷、撰寫建議書或自行擴充;擴充或改變語意須主控同意(有更好之解法,並有全盤矩陣與第三方審佐證時才同意).
- **系列最低要求(違反者才屬缺陷)**:①同一 find 於 select 命中之數據即 delAll 刪除之數據;②不支援之運算子與無法轉譯之值必須 reject,不得靜默忽略、改變語意或擴大刪除範圍;③不得因條件清單恰為空或值為 `undefined` 而刪全表.

## 〔delAll 與 find 之頂層語意〕(主控 2026-10-16 依使用者裁示寫入;全系列規格)

- **`delAll()` 不給條件就是全刪;給條件才是部分刪除.**「不給條件」指:未傳 find、傳 `undefined`、或傳空物件 `{}`——三者皆為全部(select 亦同).
- **傳了值但不是條件物件者一律 reject**(使用者裁示 B):`null`、陣列、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等,以整批性錯誤 reject,不得視同 `{}` 而全刪.適用於所有接受 find 之函數.
- 規格出處:dspec 之 `w-orm系列條件語法支援盤點.md` 〈一之一〉.本條已於 2026-10-17 實作(R-FIND-01).

## 〔系列條件白名單〕(使用者 2026-10-17 裁示;主控寫入)

- 全文與定案細節在 dspec 之 `w-orm系列條件語法支援盤點.md`〈一之三〉;本節為摘要,兩者不一致時以 dspec 為準.
- **只支援白名單,其他一律不支援(reject,整批性錯誤,不得靜默忽略)**:
  1. 頂層:未給、`undefined`、`{}` 為全部;其餘須為條件物件,否則 reject(〈delAll 與 find 之頂層語意〉).
  2. 欄位直接等值 `{欄: 純量}`,多欄隱含 AND.
  3. 欄位運算子 `$eq $ne $gt $gte $lt $lte`(純量)、`$in $nin`(純量陣列).
  4. 文件層 `$and`、`$or`(條件物件之陣列).
  5. 其餘(`$not $nor $regex $options $exists $where $expr $function $like $ilike $custom`、子查詢、欄位層 `$and/$or`、sequelize `Op` Symbol、函數值等)一律 reject.
- 純量型別、NULL 語意、空 `$in/$nin`、欄名文法、上限等細節由排程第 33 項審計提案、主控複審後定案,回寫 dspec 與本節.
- **delAll 之 JSDoc 須載明使用須知**(使用者 2026-10-17):不給條件(未給、`undefined`、`{}`)即刪除全部;傳非條件物件會 reject;白名單外運算子會 reject;delAll 須審慎使用、非必要不用.經 w-serv-webdata 資料通道呼叫者語意與本套件一致,不另加限制.
- 狀態:**已套(2026-10-17,第 33 項批 1;見 R-FIND-01)**.
