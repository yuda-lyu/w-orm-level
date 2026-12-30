# 累積經驗:條件、寫入入口與字串良構

本檔為 `experience.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## 條件(find)白名單接線(第 33 項批 1)(2026-10-17)

- 通用經驗(修前紅對帳法、翻轉讀值之 Proxy 測試法、mingo 原型成員欄名缺陷、方案文字進 README 前須對 HEAD 實跑、外審派工法)記於 w-orm-lmdb 之 `sgud/exp/experience_find.md` 同名一節,此處只記本套件特有者.
- **Date**: 數據以 JSON 存值(`valueEncoding:'json'`),Date 存入後為 `toISOString()` 字串;修正前條件內之 Date 對 `$eq/$gt/$gte/$lt/$lte/$in` 恆不命中、對 `$ne/$nin` 恆命中(`delAll({d:{$ne:Date}})` 對 HEAD 實測刪光 6 筆).現於轉譯層 `isoFind` 把複本內之 Date 轉為 ISO 字串;限制: 以字串字典序比較,與字串型欄位亦會比較,範圍外年份(`new Date(8.64e15)` 哨兵)字典序顛倒(外審 opus F1/F6),已載明於 README,是否 fail-closed 待主控裁示.
- **`close()` 排入 `serialize` 佇列**: 呼叫 `close()` 後 `status` 不會同步變為 closing,同步執行期間(如檢核途中)呼叫它不影響該次呼叫;測「關閉進行中」須先讓出一個 macrotask 再呼叫壞條件.
- **無法解碼紀錄之夾具**: `new Level(路徑, { valueEncoding: 'buffer' })` 對 `<url>/<db>/<cl>` 寫入 `Buffer.from('{ invalid JSON')` 後關閉,再以 WOrmLevel 開啟,任何讀取皆拋 `Iterator could not decode data`.
- **變異腳本**: `tmp/mutate2.mjs`(需環境變數 `WSRC=WOrmLevel.mjs HASCLOSE=1`),搭配 `tmp/runvariant.mjs`、`tmp/classify.mjs`、`tmp/reconcile.mjs`.

## 範圍外 Date 條件 fail-closed(第 67 項,R-FIND-02)(2026-10-19)

- **兩種「哨兵被誤刪」要分開**: 條件側(`delAll({t:{$gt:new Date(8.64e15)}})` 刪光帶日期資料、`$lt` 哨兵恆無命中)可由轉譯層 reject 修掉;**數據側**(資料裡存了 `new Date(8.64e15)`,範圍內條件 `$lt 現在` 命中它)條件檢核修不到,主控裁示不改寫入行為,只能文件載明.交付報告須同時給出兩者修前修後行為,不可讓人以為原始外審場景已消失.
- **路徑格式測試法**: 把待測結構中的 Date 換成 `undefined` 丟給 `cvOrmFind`,其訊息的 `at [路徑]` 即共用檢核對同一結構的路徑,拿來逐字比對本層路徑(含單鍵 > 30 字元截短、全路徑 > 120 截短、截斷處切開代理對).自己手寫期望值易與共用檢核分歧(代理對被 `clean` 換成 `?` 即是自查才發現).
- **年份 0000 的 Date**: `Date.UTC(0, …)` 會被當成 1900 年,年份 0–99 一律以 ISO 字串(`new Date('0000-01-01T00:00:00.000Z')`)建構.
- **拒收案例須傳同一個條件物件再比對**: 測試若每次呼叫都重建條件物件、只檢查另存的變數,看不到「reject 時改寫呼叫端物件」(外審 sol F03,變異 M25 重現).用 `leaves()` 取全節點(參照、毫秒、鍵序)前後比對.
- **接受側也要參數化**: 只測兩個精確端點會放過「只接受端點、誤拒端點內側」之變異(外審 sol F02,變異 M24/M26);以真實時間序(`getTime()` 比較)為期望,而非字串比較.
- **變異腳本 `tmp/mutate-date.mjs`**(帶 `rep()` 錨點必須恰一處,否則拋錯避免變異未套用): 副本置於 `<repo>/tmp/mut/<名>/{src,test}`,靠上層 `node_modules` 解析套件,不用目錄連接點;`DUMP=1` 存各變異輸出.後面的測試若未自行 `resetDr`,會被前面紅掉的測試殘留資料牽連而假紅(M14 delAll 不檢核時多紅 1 案即此),每案自己重置資料.`tmp/run-head.mjs` 以 `git show HEAD:src/…` 取修前版跑最終測試,取得真實修前紅.
- (第 67 項第 2 次執行〔寫入側,R-DATE-01〕之經驗另見下一節.)
- **外審派工**: 兩位審查者各給一份副本(`tmp/review/<審查者>/{level,lowdb}-copy`),共用 `tmp/review/node_modules`(只放 lowdb、steno,其餘由上層 repo 之 `node_modules` 解析).sol(`gpt-6.1-sol`/max,`--json` 讓事件串流可觀察存活)約 10 分鐘完成;beam(`opencode/beam-free`/xhigh)開跑 1 分鐘後在新一步停住 15 分鐘無輸出,以 `taskkill /F /T /PID <node.pid>` 終止(連 opencode 子行程),回驗 PID 已消失.

## 寫入時拒收範圍外 Date(第 67 項第 2 次執行,R-DATE-01)(2026-10-19)

- **檢核對象 = 複本**: 不得對呼叫端之物件檢核,否則「檢查之值 ≠ 實際寫入之值」.複本原於 `serialize` 佇列輪到時才建立,2026-12-27(oa1681b)起於呼叫當下建立,測試亦由不變式(資料庫內不得出現範圍外字串)收緊為以呼叫當時之值判定.
- **以 `JSON.stringify(節點)` 判定**: 與 level/lowdb 實際寫入同一序列化,無效 Date 自然為 `null`(不拒收、處置不變)、自有 `toISOString`/`toJSON` 覆寫自然與存入值一致,不必另寫 Date 規則. lodash `cloneDeep` 以 `new Ctor(+date)` 重建 Date 並複製自有可列舉屬性: 自有 `valueOf` 會改變複本之時間值(故 `valueOf` 覆寫案例不納入測試),自有 `toISOString`/`toJSON`/`getTime` 會留在複本上.
- **辨認 Date 的低成本寫法**: 先看 `typeof v.toJSON === 'function'`(JSON.stringify 的觸發條件,不分 Date 與否),再以 `Date.prototype.getTime.call(v)` 證明內部槽; 對每個物件節點都 try/catch 會每次拋錯(約 3µs),大批寫入慢數倍.
- **循環參照不能由檢核報錯**: `save(autoInsert:false)` 命中不到主鍵時不序列化,原本對循環參照 resolve;檢核以祖先堆疊(`anc.includes`)遇回邊略過,維持「寫入時由 JSON 序列化報錯」之既有結果. 兄弟節點仍須檢查(測試: 回邊在前、範圍外 Date 在後).
- **資料之鍵不受條件白名單文法約束**: 路徑要用 JSON 字串括號法(`["a.b"]`)表示非識別字之鍵,孤立代理碼元由 `JSON.stringify` 轉義(Node ≥ 12),不能沿用條件側 `.鍵` 一律點記法.
- **效能**: 走訪約 +3~5µs/筆(每筆 12 節點),`insertBulk` 50000 筆約 +150~250ms(量測 `tmp/bench-write.mjs`,機器忙碌時抖動大); 陣列用索引迴圈、路徑只在拋出時才組(`ks` 鍵序列).
- **修前紅要連 `test/lib` 一起複製**(`tmp/run-head-write.mjs`);變異名稱不可含 `:`(Windows 目錄名).
- **兩套件共用 helper 放 `test/lib`**(`mkObserver.mjs`、`leaves.mjs`),本套件既有慣例(`test/lib/procConcurrency.mjs`),不是 `test/tools`.
- **lodash-es 在 ESM 下 `isBuffer` 恆為 false**(`isBuffer.js` 靠 `module.exports` 判定而 ESM 無): `cloneDeep` 把 Buffer 當 TypedArray 複製,**自有屬性隨之複製**;而 JSON 取 Buffer 的 `toJSON` 輸出、不含自有屬性. 故 `chkDataDate` 對「有 `toJSON` 的 ArrayBuffer 視圖」不走訪是正確性所需(否則 Buffer 上掛的 Date 會被誤拒,變異 M32 驗證),無 `toJSON` 的視圖(TypedArray、DataView)則其自有屬性會被序列化、須走訪(外審 F-01). 這類「複本與原物件不同」的事實必須實跑 `cloneDeep` 確認,不可憑 lodash 文件推論(外審 Argon 與我方對此各錯了一半).
- **走訪用「已走訪集合」不用「祖先堆疊」**: 祖先堆疊(進入加入、離開移除)遇共用參照之菱形圖為 O(2^D)(深度 24 約 1.9 秒、28 逾 30 秒),而 `cloneDeep` 保留共用結構、`JSON.stringify` 本身對菱形圖輸出也是指數大小,但 `save(autoInsert:false)` 等不序列化之路徑會只剩檢核在燒. `WeakSet`(只進不出)同時涵蓋回邊與共用參照,O(節點+邊).
- **外審(2026-10-19)**: sol(`gpt-6.1-sol`/max)啟動約 74 秒即以 exit 1 結束,輸出含 `You've hit your usage limit ... try again at 10:41 PM`(判為額度用盡,不重派),改派 Argon(`dispatchAntigravity`,`gemini-4-argon-high`,`skipPermissions: true`,`addDirs` 只給審查資料夾; 測試指令靠副本置於 repo 之 `tmp/` 下由上層 `node_modules` 解析,不需把真實 repo 加入工作區)約 22 分鐘完成. **agy print 模式 stdout 只在結束時輸出**,「10 分鐘內無輸出」不能用 `stdout.log` 判活,改看審查者 `out/` 內檔案數與 `agy.exe` 行程. Argon 報告 8 條,逐條實測: 6 條屬實(其中 F-02/F-03 是刻意構造之物件,列為範圍邊界),引文有誤處(`pathId` 不存在、F-06 引的程式碼與實際不同)但結論可重現. 審查者的變異清單(SM01–SM06)抓到我方測試 3 類真缺格: 檢核先於讀取、已存在主鍵/同批重複之紀錄、代理對恰在 30 碼元處.
- **「檢核先於讀取」的測試夾具**: level 於主鍵 p0 以 `new Level(…, { valueEncoding: 'buffer' })` 放無法解碼之紀錄(`getMany` 讀到即拋解碼錯誤),lowdb 以壞 JSON 檔;先以「合法數據應失敗」作對照證明夾具有效,再驗帶範圍外 Date 者得到本檢核之錯誤. 夾具建立函數 `mkCorrupt` 是 level/lowdb 兩版測試唯一不同之處(連同 `mk`、`close`),由 `tmp/gen-lowdb-test.mjs` 以恰一處取代產生.

## 寫入入口前置處理移入 try(第 80 項,R-WRITE-ERR-01)(2026-10-20)

- **盤點「try 之外可因輸入而拋錯」不能只看建議書點名之 `cloneDeep`**: 實測 `iseobj(data)`(`for…in` 觸發 Proxy `ownKeys`、`isobj` 讀 `Symbol.toStringTag`)、`isearr(data)`(長度 1 時讀 `v[0]`)、`get(option, …)`(option 存取器)與 `del` 之同形 `cloneDeep` 皆會拋錯.以 `tmp/probe-claim.mjs`(4 入口 × 輸入表,印 reject / error 事件數 / change 數 / 資料庫是否不變)對 HEAD 先量,兩套件 34 格全為「reject 但 error 事件 0」.
- **早退 `return` 置於 try 內即可**: 無 `finally`,`return` 直接離開函數,不經 `catch` 之後之 `_cache = null` 與事件,故早退行為(不發事件、不重設快取)不變;勿因移入 try 而把早退改成 `res = …` 流程.
- **移入 try 後 `emitError` 會被餵入任意拋出值**: `getErrMsg` 對 null 原型物件(`String()` 拋 TypeError)、`message` 存取器拋錯、`toString` 拋錯者自身會拋錯,而 `emitError` 原把 `getErrMsg` 放在 `ee.emit` 之 try 內,拋錯即「不發事件只 console.log」,使不變式「恰一次」破功(外審 agy-opus F-01,實測).修在單一發射點 `emitError`(先取訊息、失敗用固定訊息 `unknown error`),不改逐筆路徑之 `getErrMsg`.
- **以「拋出值型別」為獨立軸**: 測試之拋出者不能只用 `Error`;`Error`、字串、數字、`null`、`undefined`、null 原型物件、`message` 存取器拋錯物件、`toString` 拋錯物件逐一入 4 入口;reject 值以 `Object.is` 比對拋出者本身(`undefined`/`null` 亦然,成敗以 `out.ok` 判,不可用 `out.err` 真值).
- **快取是否被重設要設法觀測,「失敗前後 `select` 相等」區分不了**(兩外審皆指出): lowdb 於快取熱時自實例外改寫 JSON 檔(鍵 `<db>:<cl>`),看 `select` 讀到檔案或舊快取;level 持獨佔鎖無法外改,改暫時包裝 `Level.prototype.iterator` 計 `select` 實際走訪次數(快取命中不走訪;包裝以 `hasOwnProperty` 記原狀,`after` 還原或刪除).`insertBulk` 之前置不經 iterator(用 `getMany`),故計次乾淨.
- **斷言要釘住規則之兩半**: 事件之 `data` 為「原值(同一參照)」與「複本(非同一參照但深度相等)」須分開斷言(`insert` 先讀 option 再複製→原值;`save` 先複製再讀 option→複本),只用 `deepStrictEqual` 兩者皆過等於沒釘;訊息須斷言「為拋出者之原訊息」(引擎訊息以關鍵字 `/primitive/`、`/constructor/`、`/call stack/` 比對,避免綁死 lodash/V8 版本),否則「改寫為泛用訊息」之變異存活(外審 minimax F-02).
- **變異法 `tmp/mutate-pre.mjs`**: 以「自 `async function XCore(` 至 `async function X(`」切出各 Core 本體,`H-*` 變異把該本體換成 `git show HEAD:` 之同名本體(比自寫反向文字替換穩),其餘變異以 `rep()` 錨點恰一處施作;副本置於 `<repo>/tmp/mut-pre/<名>/{src,test}`,以 `node <repo>/node_modules/mocha/bin/mocha.js` 執行,結果 `tmp/mut-pre.txt`.派生 lowdb 時同一腳本以 `<lowdb 根> WOrmLowdb.mjs` 參數執行.
- **環境事故(任務開始時)**: C: 槽可用空間為 0(其他程序占滿,約 2 分鐘後自行回升),此時 `ls`/`cat` 即回 `No space left on device`、較大寫入失敗;Edit/Write 對既有檔整檔改寫在此狀態有截斷風險,故先以 `df -B1 /c` 輪詢至 ≥ 1GB 且穩定再動手,之後以 `git diff --stat` 與 `node --check` 驗檔案完整.
- **外審派工**: `getQuotaCodex()`(`w-dispatch-ai` 頂層匯出,取 5 小時窗 `usedPercent`)可於派前判定 sol 額度用盡而不必空跑;Argon 以主控之 `quota-agy.mjs` 查(`gemini-argon-wtu-weekly` 已用 98.47% 仍派,約 215 秒即 `RESOURCE_EXHAUSTED`、離開碼 3);agy-opus 約 8 分鐘完成且品質高(附可重現之變異與探針).**opencode 審查者之 bash 環境無 `rg`,且 `external_directory` 之自動拒絕會使整個行程提前結束**(minimax 第 1 次因 `cd` 至審查夾具外之真實 repo 而結束,無報告):提示詞須明寫「只存取 W/O、存取他處行程即結束」並要求先寫報告骨架;審查夾具置於 repo 之 `tmp/review80/<審查者>/{work,out}`,mocha 以絕對路徑指向 repo 之 `node_modules`(探測通過).

## 第 66 項批 1b 字串良構接線之經驗(2026-10-20)

- **接線與驗證流程**同 w-orm-lmdb 帳本 R-ORMSTR-01 與其經驗節(wsemi ≥ 1.9.24;案例表逐案套用、每案全新資料表、修前紅以 `git show HEAD:src/…` 之副本於 `tmp/pre` 執行〔`tmp/run-pre.mjs <src檔> <repo根>`〕、變異以 `tmp/mutate-generic.mjs <repo根> level` 對副本執行)。
- **level 之測試很慢**: LevelDB 每案開關約 190 ms,`test/unit-wellformed.test.mjs` 全檔約 8–9 分鐘;變異改以 `--grep` 子集(排除 val、type、free、gfs 組)執行,各變異與其對照組 M00 之失敗數比較(M00 在子集下因「案例完整度」計數案而恆有 1 案紅,以失敗數 > M00 判轉紅)。
- **`toctou:*:mutate-after-call` 之偏離(已解)**: 原於 Core 內(輪到時)才複製而與案例表之預期不同,3 案以不變式斷言;2026-12-27(oa1681b)改為呼叫當下複製後,依案例表之預期判定.
- **save 合併後連現值檢核之陷阱(自己踩到)**: 一度對合併後之 `vm = merge({}, vv, v)` 再檢核,結果值內保有孤立代理之舊列(JSON 保真)被連坐——對該列之無關更新永久 `ok:0`;正解為 `vIn = merge({}, v)` 只檢核輸入側再以 `vIn` 合併(回歸測試與變異 M29 釘住)。
- **Date 檢核與良構檢核之順序**: 先放良構檢核使既有 `test/unit-date-write.test.mjs` 之「孤立代理鍵之路徑渲染」2 案轉紅(該案之鍵含孤立代理與範圍外 Date,期望 Date 訊息);改為 Date 檢核先、良構檢核後(兩者並存先報 Date,測試釘住)。
- **範圍外觀察(未修)**: `haskey(kp, v.id)`(wsemi `haskey` 為 `in` 運算子)使 id 為 `constructor`、`toString`、`__proto__`、`hasOwnProperty` 時 `insert` 回 `nInserted:0`(被當成已存在而不寫入)、`save` 回 `nInserted:0,nModified:1`——探測 `tmp/probe-proto-id.mjs`;lmdb 已於 2026-10-12 改用 Set/Map(見其經驗「判斷成員勿用 in」)。已列入報告待主控處置。**已於 2026-10-21 第 66 項批 1c run02 修正**(見下節與帳本 R-PKMAP-01)。
- **作業失誤**: Bash 內曾用 `cd` 與 heredoc 寫檔(違反全域 §8.1),其後改用 Write 工具與 quiet-run 之 `--cwd`。
