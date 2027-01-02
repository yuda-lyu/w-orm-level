# 規則帳本:診斷輸出與對外錯誤值之遮罩

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## R-DIAG-01 診斷輸出與遮罩:依跨套件規格,用 wsemi 共用實作(宣告與接線)

- 狀態: 已套(2026-10-29,第 161 項 mig-level;取代 2026-10-28 第 153 項自寫版〔level-run01〕,該版 `src/getDiag.mjs` 已刪).報告 `mig-level-修正報告.md`(主控任務 20261029002013).
- **依本檔**(本節只摘要,細則不在此重述,以免與上游分歧): 跨套件規格 dspec 之 `診斷輸出與遮罩.md`(原則 D1~D5、裁定 Q1~Q4/P1~P9);wsemi 規則帳本 R-DIAG-01(wsemi 之 `sgud/rule/rulebook_diag.md`,唯讀參考;`node_modules/wsemi/src/getDiag.mjs` 之 JSDoc 為用法之準);設計 `diag-run01-設計.md`(主控任務 20261029002013) §4.1(level 列)、§6、§6.10.
- 單一擁有者: 遮罩、摘要、出口一律 wsemi(`getDiag`、`getDiagSecrets`,實例帶 `.brief/.mask/.copy/.err`);本套件**不得另寫等價實作**(D1),只剩宣告與接線:
  - `src/getStoragePaths.mjs`: `paths` 宣告之來源——`url`、`${url}/${db}`、儲存位址 `${url}/${db}/${cl}` 三層,各取原樣、`path.normalize` 後與其絕對路徑(`toAbsPath` 後再正規化),及各去除尾端分隔字元者(2027-01-02 起;後端之訊息所載為正規化後之路徑,`url` 含 `..`、`.`、連續分隔字元者與所給之寫法不同);正反斜線、磁碟機代號大小寫、UNC 變體與過短/全為路徑符號者之剔除交 `getDiagSecrets`;沒有名稱之路徑(`.`、`../`、`C:` 等)不取絕對形式(否則工作目錄、其上層或磁碟根入列而吞掉無關文字);推導而得之形式只剩一段名稱者(`./data` 得 `data`)不列,使用端所給之寫法照列(否則 `invalid data` 等一般文字亦被遮).實際傳給 `Level` 之絕對路徑 `storage`(R-STOREOPT-01 規則 8)由 `WOrmLevel.mjs` 另列入 `paths`.
  - `src/WOrmLevel.mjs`: `diag = getDiag(opt, { secrets: getDiagSecrets({ paths: [...getStoragePaths(url, db, cl), storage] }), codes: ['level'], safeKeys: ['mode'] })`;不宣告 `types`(設計 §4.1 level 列未列).
- 規則(本套件之宣告與接線):
  1. **單一出口**: `src/` 內無 `console.*`、`process.stdout/stderr`、`emitWarning`、`require`、動態 import(`process` 0 處,工作目錄只由 `path.resolve` 取得;`globalThis` 僅於 `hasRows.mjs`、`hideAccessors.mjs` 取內建類別);診斷輸出只有 `diag('change handler threw' | 'error handler threw', { mode, ...diag.brief(err) }, () => err)` 兩站,level 省略(= `'log'`,stdout).
  2. **外來值 vs 固定詞彙**(D3、設計 §6.5 第 1 點): 後端(Level)、使用端存取器與回呼拋出之值為外來值,於 catch 站點交出前經 `outErr`(= `diag.err`)/`outMsg`(= `diag.mask`);套件自身以固定詞彙組成之錯誤經 `mkOwnErr` 登記於模組內 `WeakSet`,**不經遮罩**(固定字串挖空可反推秘密;其回顯之呼叫端輸入——id、欄名、鍵名——屬回傳契約).未登記者一律視為外來值(fail-closed 方向).
  3. **Q3**: 儲存路徑只在診斷輸出(`logDetail`/`funLog` 細節)遮,**對外錯誤值(reject、'error' 事件、逐筆 err)不遮路徑**(`err.path` 完整);`reject` 清單只含憑證——本套件無憑證來源,對外遮罩靠 wsemi 之通用規則(網址帳密、`password=`/`token=` 鍵值對、Bearer 等).
  4. **逐筆 err**(save、del)於建立時 `diag.mask`(change 事件、error 事件與回傳值同源);'error' 事件之錯誤與訊息引數與 reject 同源(catch 站點已處理,不重複遮).`data` 引數為呼叫端輸入,屬回傳契約,不在規則內.
  5. **fail-closed 之已知行為變化**: 外來值帶自有存取器、可偵測 Proxy 者 `diag.err` 交出遮罩副本(存取器 `[Getter/Setter]`、不執行),不再是「拋出者本身」(R-WRITE-ERR-01 規則 1 之唯一例外;`unit-write-pre-error` 該案期望已改).
  6. **回傳契約不變**: 無憑證之情形 resolve/reject 內容、事件參數與順序不變,對照 `test/tools/diagGolden.json`(HEAD 產生,本輪 0 改變、未重產).
  7. 選項型別錯誤採忽略(本套件慣例;`getDiag` 自讀 `opt`,各鍵各自 try,永不拋錯).
- **站點全集 × 處置**(`src/WOrmLevel.mjs`;`test/unit-diaglog.test.mjs`〈站點盤點〉以原始碼鎖定,行為由 `test/api-diagwire.test.mjs` 驗證):

| 站點 | 值來源 | 處置 |
|---|---|---|
| select/selectByPk/insert/insertBulk/save/del/delAll 之整批 reject(`Promise.reject(res)`,各 catch 之 `res = outErr(err)`) | 後端 iterator/get/getMany/batch/keys/clear;使用端存取器於 cloneDeep 等前置處理;固定詞彙(`invalid id/data`、`can not insertBulk by existed id[..]`、`client is closed`、`can not .. without valid id..`) | 外來經 `diag.err`;固定詞彙(`mkOwnErr`)原樣 |
| `procClosed`(關閉後各操作) | 固定詞彙 | 不包 |
| `procFind` 之 `pf.err`(select、delAll 入口) | wsemi `cvOrmFind`/本檔 `isoFind` 之固定詞彙(含呼叫端欄名回顯);實測對存取器/Proxy 只拋固定詞彙,不傳播使用端拋出值 | 不包 |
| `close()` | 後端 close 之 reject | `diag.err` |
| `new Level(...)` 建構期 | 後端同步拋錯(儲存位址恆為非空字串,外部無法觸發) | `diag.err`(原始碼盤點鎖定) |
| 建構期良構檢核(`invalid opt.<名>: ..`) | 固定詞彙,不回顯值 | 不包 |
| 'error' 事件(`emitError`):7 個整批站、`procClosed`、`procFind`、save/del 逐筆 | 與 reject/逐筆 err 同源 | 同上(不重複遮) |
| 逐筆 `err`(save :catch、del :catch) | 外來(逐筆處理中使用端存取器)/固定詞彙(`msgs[k]`、`invalid data`) | 外來 `diag.mask`;固定詞彙原樣 |
| 逐筆 `err`(del 無效主鍵) | 固定詞彙 `invalid id: <原因> at [data[k].id]` | 不包 |
| 診斷出口 `diag(...)` 2 站(change/error handler threw) | 訂閱函數拋出值 | 摘要 `diag.brief`;細節 `getDetail` 惰性,經 wsemi 遮罩;level 省略(stdout) |
| 直接 console/stdout/stderr 出口 | — | 0(單一出口掃描鎖定) |

- 盤點指令: ① Grep `src/` 搜 `console\.|process\.|globalThis|stdout|stderr|emitWarning`,註解不計,預期只有 `hasRows.mjs`、`hideAccessors.mjs` 取內建類別之 `globalThis` 各 1 行(不讀 `process`,不輸出);② Grep `src/WOrmLevel.mjs` 搜 `Promise\.reject|throw |outErr\(|outMsg\(|diag\(|diag\.err|diag\.mask`,預期同〈站點全集〉(reject 11:`new Error(msg)`×1、`pf.err`×2、`res`×7、…;throw 11:`mkOwnErr`×7、`new Error`×2、`diag.err`×2);③ `node tmp/mig-level/mutate.mjs`(變異,見下).
- 測試: `test/unit-diaglog.test.mjs`(getStoragePaths 宣告〔三層 × 三形式、沒有名稱之路徑、取不到工作目錄〕、單一出口掃描、站點盤點鎖定)、`test/api-diagwire.test.mjs`〈儲存路徑〉(`url` 為相對、絕對、含 `..`、含 `.`、連續與尾端分隔字元者,以真實之鎖定錯誤驗細節不含資料夾名)、`test/api-diagwire.test.mjs`(接線: 後端接縫〔暫時換 `Level.prototype` 方法為拋錯〕× 7 個操作含憑證/不含憑證、使用端存取器、逐筆 err、close、固定詞彙原樣、Q3、`_diagCases` 之 wire 案 24 案(wsemi 1.9.116)中適用 11 案〔T01 T07 K01 K09 V02 E01 E07 P01 S07 C01 R01〕經真實呼叫點重跑與不適用 13 案之理由〔R02 R04 R07 R11 R12 O01 O15 A01 A07 A11 C14 U22 R28;R28(持有共用之連線資源之錯誤值,副本內取代為 `[Object]`)依「本套件之 reject 經 `maskDiagErr`〔`outErr`〕,惟下層 level(classic-level 原生 LevelDB,內嵌式、無網路連線)之錯誤只有訊息、`code` 與 `cause`,不持有 agent、socket、http2 之 Session、undici 分派器」判定;A11、C14、U22 依「`src` 只引入 `getDiag`、`getDiagSecrets`,兩者不引入 `genDiagFunLog`;宣告 `paths`、`codes:['level']`、`safeKeys:['mode']`,無 `types`、`conns`」判定;歸類全集由測試鎖定〕、stdout/stderr 子行程)、`test/api-diaglog.test.mjs`(既有接線測試,形態類案已刪或縮減,期望依 wsemi 更新)、`test/unit-write-pre-error.test.mjs`(存取器案期望改)、`test/tools/diagChild.mjs`(串流驗證子行程).單檔指令: `npx mocha --no-parallel test/unit-diaglog.test.mjs test/api-diagwire.test.mjs test/api-diaglog.test.mjs --timeout 180000`(105 案,約 35 秒).
- 修前紅(新測試 + 新 `getStoragePaths.mjs` 對 git HEAD 之 `src/WOrmLevel.mjs`+`getDiag.mjs`,副本 `tmp/mig-level/pre`): 4 檔 241 案中紅 46、綠 195(unit-diaglog 9、api-diagwire 26、api-diaglog 7、unit-write-pre-error 4).
- 變異(`tmp/mig-level/mutate.mjs`,副本內單一變異,跑三個診斷檔 `--bail`): 23 項 + 基準 M00(105/105 綠)→ **23/23 殺死**: 漏包 catch 站點 7(select、selectByPk、insert、insertBulk、save、del、delAll)、誤包固定詞彙 reject(outErr 一律 diag.err、mkOwnErr 不登記)、誤包固定詞彙逐筆 err、逐筆 err 未遮 3(outMsg 不遮、save、del)、close 未包、Level 建構未包、宣告缺漏 4(codes、safeKeys、paths、未傳 opt)、level 改 error 2、getStoragePaths 2.首輪 W-itemAll〔誤包固定詞彙逐筆 err〕存活,補「逐筆 err 回顯形似憑證之鍵名」案後殺死.
- 已知限制: 同 wsemi R-DIAG-01〔`maskDiagErr`:私有欄位無法複製;短密碼 < 4 不遮;無 util.types 時 Proxy 不可偵測〕;本套件無憑證來源,對外遮罩僅靠通用規則;`errType` 只列內建錯誤類別名(未宣告 `types`);Level 建構期站點無法由外部觸發,僅原始碼鎖定;LevelDB 原生層若直接寫 stderr 不在 JS 層可攔範圍.
- 變更紀錄: 2026-10-28 新增(自寫版);2026-10-29 mig-level 改為 wsemi 共用實作並加對外錯誤值遮罩;2026-12-10 ol1051(第 1051 項②,配合 wsemi 1.9.112 之 `getDiag`): console 出口改為「先組好引數再呼叫 console 恰一次,console 拋錯即放棄、不再補寫 `(標籤, '(unprintable)')`」(wsemi 既定行為,`src/` 只改 JSDoc 註),`(unprintable)` 只剩取細節拋錯一途;`test/api-diaglog.test.mjs`〈診斷輸出自身不使流程拋錯(規則⑥)〉之 change、error 兩站改釘新行為(操作結果照舊、`console.log` 恰呼叫 1 次且第 1 次為(標籤, 細節)、無第二次輸出),README〈診斷輸出〉同步.
