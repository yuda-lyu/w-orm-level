# w-orm-level
An operator for level in nodejs.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-orm-level.svg?style=flat)](https://npmjs.org/package/w-orm-level) 
[![license](https://img.shields.io/npm/l/w-orm-level.svg?style=flat)](https://npmjs.org/package/w-orm-level) 
[![npm download](https://img.shields.io/npm/dt/w-orm-level.svg)](https://npmjs.org/package/w-orm-level) 
[![npm download](https://img.shields.io/npm/dm/w-orm-level.svg)](https://npmjs.org/package/w-orm-level) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-orm-level.svg)](https://www.jsdelivr.com/package/npm/w-orm-level)

## 定位
以LevelDB為後端之w-orm系列資料庫操作套件

## 何時用 / 不適用
- 適用:單一 Node.js 程序要有內嵌於本機資料夾、免架設資料庫伺服器之資料庫
- 適用:想以 w-orm 系列共用之函數(增、查、改、刪)存取 JSON 文件,日後可換其他 w-orm 後端(主鍵欄位與各後端差異仍須自行處理)
- 不適用:多個程序同時開啟同一資料表(LevelDB 對該表之資料夾 `url/db/cl` 為獨佔鎖);須多程序讀取請用 w-orm-lmdb,須多程序寫入請用 w-orm-mongodb、w-orm-postgresql 或 w-orm-reladb
- 適用:以主鍵取列(`selectByPk`,或條件以字串限定 `id` 之 `select`、`delAll`),只讀取該些列,耗時不隨整表列數增加
- 不適用:大量數據之頻繁非主鍵條件查詢(條件未以字串限定 `id` 者逐筆讀出全表於記憶體過濾,無索引),請改用 w-orm-reladb、w-orm-postgresql 或 w-orm-mongodb

## API 一覽
<!-- wpt:api:start files=WOrmLevel.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WOrmLevel | [opt], [opt.url], [opt.db], [opt.cl], [opt.useCache], [opt.autoGenPk], [opt.logDetail], [opt.funLog] | 操作資料庫(Level) |

<!-- wpt:api:end -->

## Keypoint

level 無條件寫入、無比較並交換亦無交易，故 `insert` 的「檢查主鍵不存在與寫入」與 `save` 的「查找主鍵與更新或插入」，其原子性由本套件自行提供，且跨行程併發無法支援。

**LevelDB 對資料庫目錄持有 OS 層之獨佔鎖（`LOCK` 檔）**，一個目錄同時只能由一個實例開啟：本行程持有期間，其他行程（以及同一行程內指向同一目錄的第二個實例）一律於開啟時失敗，其後該實例之各操作皆 reject，`error.code` 為 `LEVEL_DATABASE_NOT_OPEN`。

故跨行程併發不是「保證失效」而是「無從發生」——不會有兩個寫入者同時操作同一目錄，也就不存在計數失準或資料損毀之風險，後開者是明確失敗而非靜默錯亂。

### 開啟與關閉 (Opening and closing)

建構時即開始開啟資料庫，各操作等待開啟完成後才執行。不能執行者皆為 `Error`，先發出一次 `error` 事件再 reject，不寫入任何資料：

| 情形 | 訊息與代碼 |
|---|---|
| 開啟失敗，如資料夾已由另一個實例開啟，或位置不能建立 | `client is closed, instance can not be used after close() or failed to open`，`error.code` 為 `LEVEL_DATABASE_NOT_OPEN`。該實例不會重新開啟，排除原因後另建實例 |
| 等待開啟逾約 10 秒 | `client is not opened within 10 seconds`，沒有 `code`。該次操作不執行；其後開啟完成者可再呼叫 |
| 已呼叫 `close()` | `can not <函數> by closed client, instance can not be used after close()`，沒有 `code` |

`close()` 一經呼叫即視為已關閉，不待其完成：其後之操作一律 reject，在此之前送出之操作照常完成後才關閉。

條件、選項或資料不合規定者，於等待開啟之前即以該項之錯誤 reject；已呼叫 `close()` 者則先回報已關閉。

### 條件(find)白名單 (Condition whitelist)

`select` 與 `delAll` 共用同一個 `find` 條件與同一道檢核，於呼叫入口執行(已關閉判斷之後、任何讀取之前，不占用序列化佇列)。檢核為 `wsemi` 之 `cvOrmFind`(w-orm 系列共用)，其後查詢與刪除只使用檢核所回傳之複本，不再讀取呼叫端傳入之物件。條件不在白名單內者整批 reject，訊息為 `invalid find: <原因> at [<路徑>]`，於 reject 之前發出一次 `error` 事件，不讀取、不刪除任何數據，亦不發出 `change` 事件。

接受：

- 未給、`undefined`、`{}`：全部數據。`delAll()` 不給條件即刪除全部，須審慎使用、非必要不用；可先以 `select(find)` 確認 `delAll(find)` 之命中範圍。
- 欄位等值 `{ 欄: 純量 }`，多欄為 AND。純量為字串(不含 NUL 字元與孤立代理字元)、有限數字、布林、有效 `Date`(年份須介於 0000–9999，範圍外 reject，見下方 Date 節)；`null` 僅可用於欄位等值、`$eq`、`$ne`。
- 欄位運算子 `$eq $ne $gt $gte $lt $lte`(值為純量)與 `$in $nin`(值為純量陣列；`$in: []` 恆假、不命中任何數據，`$nin: []` reject)。同欄多個運算子為 AND。
- 文件層 `$and`、`$or`：值為條件物件之非空陣列，可巢狀。
- 欄名須符合 `^[\p{L}_][\p{L}\p{M}\p{N}_]*$`，長度不超過 128，且不為 `__proto__`；`'o.k'` 之點路徑不是欄名。
- 上限：巢狀深度 32、`$and`/`$or` 項數 1000、`$in`/`$nin` 項數 10000、節點總數 100000。

整批 reject：非條件物件之值(`null`、陣列、字串、數值、布林、函數、`Date`、`RegExp`、`Map`、`Set`、類別實例等)；白名單外之運算子(`$not $nor $regex $options $exists $where $expr $type $mod $elemMatch $size $all` 等)；欄位層 `$and/$or`；`undefined`、`NaN`、`Infinity`、無效 `Date`、年份小於 0 或大於 9999 之 `Date`(如 `new Date(8.64e15)`)、`BigInt`、函數、`Symbol`、`RegExp` 之值；陣列值或巢狀物件之等值；`$nin: []`、`$and: []`、`$or: []`、`$and`/`$or` 內之 `{}`、`{ 欄: {} }`；`$gt $gte $lt $lte $in $nin` 內之 `null`；Symbol 鍵、存取器、不可列舉鍵、稀疏陣列。

Date：本套件以 JSON 存值，Date 存入後為 ISO 字串(`toISOString()`)；條件內之 Date 於入口檢核之後、查詢之前轉為同一格式之 ISO 字串(只轉換檢核所回傳之複本，不改動呼叫端之物件)，故 `{ d: new Date(...) }`、`$gte`、`$in` 等皆可命中。注意 Date 條件等同於其 ISO 字串條件，以字串字典序比較：① 與字串型欄位亦會比較(`{ d: { $lt: new Date(...) } }` 可能命中 `d` 為字典序較小之字串的數據)，欄位混放 Date 與字串時請勿用 Date 條件刪除；② 字典序僅在 Date 介於西元 0000–9999 年時等於時間序(此範圍內 `toISOString()` 恆為 24 字元 `YYYY-MM-DDTHH:mm:ss.sssZ`；範圍外輸出 `+yyyyyy-`、`-yyyyyy-` 前綴，字典序與時間序顛倒)。

- **條件側 fail-closed**：條件內任何位置(欄位等值、`$eq $ne $gt $gte $lt $lte`、`$in $nin` 之元素、`$and`/`$or` 內)之 `Date` 年份小於 0 或大於 9999(如 `new Date(8.64e15)`、`new Date(-8.64e15)`、`-000001` 年、`+010000` 年)，`select` 與 `delAll` 皆整批 reject，訊息為 `invalid find: Date year is out of range 0000-9999 at [<路徑>]`(不回顯值)，於讀取之前 reject，不讀取、不刪除、不發出 `change` 事件。邊界 `0000-01-01T00:00:00.000Z` 與 `9999-12-31T23:59:59.999Z` 接受。此檢核屬本套件轉譯層(共用檢核 `cvOrmFind` 接受一切有效 `Date`)。例如修正前 `delAll({ t: { $gt: new Date(8.64e15) } })`(意為「晚於最大日期」，應無命中)會因字典序顛倒而刪除所有帶日期之數據，現改為 reject。
- **數據側**：寫入(`insert`、`insertBulk`、`save`)範圍外 `Date` 自 1.0.34 起整批 reject，見下節「寫入數據之 Date」。**資料庫內既有之範圍外 `Date` 字串(舊版存入者)仍無法以 `Date` 條件正確比較**：例如舊版以 `new Date(8.64e15)` 作「永不過期」哨兵存入之 `'+275760-…'`，範圍內之條件 `{ expireAt: { $lt: 現在 } }` 仍會因字典序命中哨兵(`'+275760-…' < '2026-…'`)，`delAll` 會將其刪除。此限制是雙向的：既可能誤命中(上例)，亦可能漏命中(例如 `{ t: { $gt: new Date('9999-12-31T23:59:59.999Z') } }` 不會命中 `'+275760-…'` 之資料)，範圍外資料彼此間的順序亦不可靠。請自行清理或改寫既有資料，清理方式見下節。

### 寫入數據之 Date (Date in written data)

自 1.0.34 起，`insert`、`insertBulk`、`save`(含自動插入與更新既有)於寫入前檢核數據內**任何深度**(頂層欄位、巢狀物件、陣列內)之 `Date`：年份須介於 0000–9999(此範圍內序列化後恆為 24 字元 `YYYY-MM-DDTHH:mm:ss.sssZ`，字典序等於時間序)。年份小於 0 或大於 9999 者(如 `new Date(8.64e15)`、`new Date(-8.64e15)`、`-000001` 年、`+010000` 年)整批 reject(fail-closed，與條件側一致)：

- 訊息為 `invalid data: Date year is out of range 0000-9999 at [<路徑>]`，路徑形如 `data[0].expireAt`、`data[2].list[1].t`(輸入為單一物件時視為長度 1 之陣列；物件之鍵非一般識別字者以 `["a.b"]` 表示)，不回顯值。於 reject 之前發出一次 `error` 事件，不發出 `change` 事件。
- 整批中任一筆含範圍外 `Date` 即整批 reject，不寫入任何一筆，資料庫不變。`save` 即使因 `autoInsert: false` 而主鍵不存在(不會寫入)亦先經同一檢核。已關閉之實例仍先以已關閉訊息 reject；`autoGenPk: false` 而缺主鍵者仍先以缺主鍵訊息 reject。
- 邊界 `0000-01-01T00:00:00.000Z` 與 `9999-12-31T23:59:59.999Z` 接受。無效 `Date`(`Invalid Date`)處置不變，序列化為 `null` 存入。
- 只檢核 `Date` 物件，以 `JSON.stringify`(即實際寫入之序列化)之結果判定：已是字串者(如讀出後再存回之 `'+275760-09-13T00:00:00.000Z'`)、`Map`/`Set` 內之 `Date`(序列化為 `{}`)、非 `Date` 之 `toJSON` 物件(含 `Buffer`)之輸出皆不檢核；`TypedArray`、`DataView` 上另掛之屬性不存入，亦不檢核。刻意構造之物件(自訂 `toJSON` 回傳含 `Date` 之物件、依屬性鍵或狀態回傳不同值之 `toJSON`、`Proxy` 包裝之 `Date`、`cloneDeep` 不複製之物件)不在檢核範圍。
- 原因：範圍外 `Date` 存為 `+yyyyyy-…`、`-yyyyyy-…` 字串後，字典序與時間序顛倒。例如以 `new Date(8.64e15)` 作「永不過期」哨兵，`delAll({ t: { $lt: new Date() } })` 會因字典序把它當成過去而刪除。「永不過期」請改用 `null`，或範圍內之 `new Date('9999-12-31T23:59:59.999Z')`(此二者不會被 `{ t: { $lt: 現在 } }` 命中，但仍會被 `$ne`、`$nin` 命中，依條件自行斟酌)。

**既有資料不遷移、不改讀取**：1.0.34 起寫入拒收，但資料庫內已存在之範圍外 `Date` 字串仍有字典序風險，請自行清理或改寫。例如 `let rows = (await wo.select()).filter((v) => /^[+-]\d{6}-/.test(v.t))` 找出欄位 `t` 為範圍外字串者(巢狀欄位同理自行走訪)，再 `for (let v of rows) { await wo.save({ id: v.id, t: null }) }` 或以範圍內之值覆寫。

語意為 MongoDB 式：`{ f: null }` 命中 `f` 為 `null` 或缺欄之數據，`$ne: x`(x 非 `null`)與 `$nin` 亦命中欄位為 `null` 或缺欄之數據，`$ne: null` 則排除之。欄名同於 `Object.prototype` 成員者(`constructor`、`toString`、`hasOwnProperty` 等)，數據無此自有欄位時視為缺欄。欄位值為陣列時，純量與 `$in` 條件仍以元素比對(`{ tags: 'x' }` 命中 `tags: ['x', 'y']`)。欲在 `w-orm-*` 各後端得到相同結果，請明確寫出：排除 null/缺欄用 `{ $and: [{ f: { $ne: null } }, { f: { $ne: x } }] }`，含 null/缺欄用 `{ $or: [{ f: null }, { f: { $ne: x } }] }`。

### 儲存位置之設定 (Options that decide where the rows are stored)

`opt.url`、`opt.db`、`opt.cl` 決定資料表之資料夾 `<url>/<db>/<cl>`。給了而無效者一律拒絕，不改用預設，資料不會寫進沒有指定之位置。建構時同步 throw，不建立任何資料夾，訊息不含所給之值：

| 所給 | 結果 |
|---|---|
| `opt` 為 `undefined`、`null` | 全部用預設 |
| `opt` 不是物件(字串、數字、函數、陣列，及 `Map`、`Date`、`Blob` 等內建型別之值) | throw `invalid opt: must be an object` |
| `url`、`db`、`cl` 為 `undefined`、`null` | 用預設 `./_db`、`worm`、`test` |
| `url`、`db`、`cl` 不是字串，或為空字串 | throw `invalid opt.<名>: must be a non-empty string` |
| `url`、`db`、`cl` 含孤立代理字元 | throw `invalid opt.<名>: string contains lone surrogate` |
| `url`、`db`、`cl` 之任一段(以 `/` 與 `\` 分段)以點結尾，如 `k.`、`a./b` | throw `invalid opt.<名>: must not end with a dot` |

只有空白之字串，以及段落為 `.`、`..` 者照收。每個設定只讀一次。

`url` 為相對路徑者(含預設)以建構當時之工作目錄為準，其後以 `process.chdir` 切換工作目錄不影響該實例。

以點結尾之名稱於各平台皆拒絕：Windows 去除結尾之點，`k` 與 `k.` 為同一個資料夾，兩個資料表會寫在一起。只有大小寫不同之名稱(`k`、`K`)不在檢查之列：在 Windows 等不分大小寫之檔案系統，兩者為同一個資料夾。

### 以字串限定主鍵之條件 (Conditions that name the `id` read only those rows)

`select` 與 `delAll` 之條件，於最上層或最上層 `$and` 之任一項以字串限定 `id` 者(`{ id: 'a' }`、`{ id: { $eq: 'a' } }`、`{ id: { $in: ['a', 'b'] } }`)，只讀取該些主鍵之列再判定其餘條件；其餘條件，以及 `opt.useCache` 開啟時之 `select`，走訪整表。

- 回傳之列與次序和走訪整表相同：次序為主鍵之位元組序，不是 `$in` 內之次序；`$in` 內重複之主鍵只回傳一列。
- 他列之內容無法解碼時不受影響；走訪整表者則整批 reject。
- 以列之鍵查找。鍵與列內 `id` 不同之列(他方直接寫入 LevelDB，或 1.0.117 及以前之版本以 `toJSON` 回傳另一 `id` 之物件存入者)不能以其列內 `id` 查得，須以其他欄位為條件。

20,000 列、每列約 200 位元組時之耗時中位數(Windows 11、Node.js 26.15，31 次呼叫)：

| 條件 | 走訪整表 | 只讀取該些列 |
|---|---|---|
| `select({ id: 'a' })` | 216 毫秒 | 0.6 毫秒 |
| `select({ id: { $in: [100 個主鍵] } })` | 358 毫秒 | 2.5 毫秒 |
| `delAll({ id: 'a' })` | 280 毫秒 | 1.5 毫秒 |

### 輸入之複製時點 (When the input is copied)

`insert`、`insertBulk`、`save`、`del` 之資料與選項，以及 `select`、`delAll` 之條件，皆於呼叫當下(回傳 Promise 之前)讀取並複製，`w-orm-*` 系列一致。呼叫返回後即可改動或重複使用所給之物件(含 `Buffer`)，不必等寫入完成。

- 尚未完成之每次呼叫各持有一份複本：同時送出 100 次、每次 1 MB 之 `Buffer`，約多用 100 MB 記憶體。大量寫入請逐次 `await`。字串之內容不複製。
- 欄位值為 `Error`、`URL` 或帶自訂 `Symbol.toStringTag` 之物件者不複製，寫入時才讀取其內容；含此類值之列請於寫入完成後才改動。列本身帶自訂 `Symbol.toStringTag` 者照常複製其自有欄位。
- 位元組值(`Buffer`、型別陣列、`ArrayBuffer` 等)只複製其位元組，另掛於其上之屬性不存入；內容不能讀取者(緩衝區已分離，或縮小至容不下該值)整批 reject(`invalid data: must be a readable value`)。
- 檢核與寫入皆用該複本，且只讀取自有可列舉之欄位；原型上之存取器不會被呼叫，其值不存入。
- 資料與選項不可讀者，仍於輪到該次操作時才 reject 並發 `error` 事件，次序在先前各次呼叫之後；`select`、`delAll` 之條件不合者，於呼叫當下即 reject 並發 `error` 事件。

### 主鍵之未帶與給了 (Primary key given or not)

w-orm 系列共同規則：主鍵 `id` 只有三種**值**視為**未帶**：`undefined`、`null`、空字串(含鍵不存在)；另外 `id` 非「自有可列舉之資料屬性」(繼承或自有不可列舉)者亦視為未帶(見下方「主鍵只認自有可列舉之資料屬性」)。其餘一律視為**給了**。

- **未帶**：`autoGenPk` 為 `true`(預設)時自動產生主鍵；為 `false` 時整批 reject(`insert`、`insertBulk`、`save` 皆然，`save` 不降為逐筆)，訊息 `can not <入口> by data[<k>] without valid id when autoGenPk is false`。
- **給了而非字串**(數字、布林、物件、陣列、`String` 包裝物件、`Symbol`、`BigInt` 等)：一律拒絕，**不補值、不替換為新產生之主鍵**(主鍵為資料之身分，給了錯值卻換成新主鍵寫入，事後無從對應)，訊息為固定詞彙 `invalid id: not a string at [data[<k>].id]`(不回顯值)。失敗通道依各入口既有者且**不隨 `autoGenPk` 改變**：

| 入口 | 給了而非字串之處置 |
|---|---|
| `insert`、`insertBulk` | 整批 reject(`error` 事件於 reject 之前恰一次、不發 `change`、資料庫不變) |
| `save` | 該筆 `ok: 0` 並附 `err`，同批其他筆照常 |
| `del` | 該筆 `ok: 0` 並附 `err` |
| `selectByPk` | 回傳 `null`(主鍵值無效視為查無數據) |

- **主鍵只認自有可列舉之資料屬性**(w-orm 系列共同規則)：列之 `id` 為**繼承**(原型鏈上，如 `Object.create({ id: 'a9' })`，或類別實例原型上之 getter〔不會被呼叫〕／資料屬性，不論值為字串、數字或物件)或**自有不可列舉**者，視為**未帶**(同 `undefined`、`null`、空字串)。複製後之列保留原型，若把繼承值當主鍵，資料庫(以 JSON 存值)只存自有屬性，會以繼承值為鍵寫入**無 `id` 欄之列**，或與庫內同值之既有列衝突(`insert` 靜默跳過、`insertBulk` 整批 reject、`save` 覆寫該列、`del` 刪除該列)。處置：
  - `insert`、`insertBulk`、`save`：`autoGenPk` 為 `true` 時補新主鍵(以 `Object.defineProperty` 定義為自有可列舉之資料屬性，不經賦值，故原型上之 setter 不被執行、凍結之原型亦不致拋錯)；為 `false` 時依上述「未帶」之既有訊息整批 reject。
  - `del`：視為未給主鍵，該筆 `ok: 0` 並附 `invalid id: not a string at [data[<k>].id]`，**不刪除庫內同值之列**；繼承之空字串、數字等本即無效者沿用原訊息(`string is empty`、`not a string`)。繼承之字串亦不送進後端查詢。
  - `selectByPk` 收純量 `pk`，不適用；非主鍵欄之繼承欄位之處置不變。

- **讀取即拋錯**(已撤銷之 `Proxy`、`Symbol.toStringTag` 或陷阱拋錯者、拋錯之存取器等)之輸入：走各入口既有之失敗通道(寫入入口與 `selectByPk` 為 `error` 事件恰一次後 reject、資料庫不變；建構為同步 throw)，訊息一律為本套件之固定詞彙 `invalid <名稱>: must be a readable value`——不含拋出者之原訊息與值，亦不轉出呼叫端物件(存取器、`Proxy` 陷阱、巢狀值)拋出之文字。可讀而型別不符者行為不變(輸入無效早退、查無數據、選項採忽略並用預設)，惟 `opt` 與 `opt.url`、`opt.db`、`opt.cl` 給了而無效者拒絕，見〈儲存位置之設定〉。名稱依拒絕之處：

| 情形 | 名稱 | 通道 |
|---|---|---|
| 選項容器本身不可讀(`opt`／`option` 為已撤銷之 `Proxy`、`get` 陷阱或 `Symbol.toStringTag` 拋錯者，讀其成員即拋錯) | `opt`(建構)、`option`(`insert`、`save`) | 建構同步 throw；`insert`／`save` 為 `error` 事件恰一次後 reject |
| 容器可讀而其成員之讀取拋錯(拋錯之存取器，或僅對該鍵拋錯之 `get` 陷阱)，或成員之值本身不可讀 | `opt.url`／`opt.db`／`opt.cl`／`opt.useCache`／`opt.autoGenPk`、`option.returnList`、`option.autoInsert` | 同上 |
| 資料不可讀，含複製階段遇到之巢狀不可讀值(資料內之 `id`、列之成員、陣列其後之元素、各欄為已撤銷之 `Proxy` 或拋錯之存取器、原型為 `null` 之 `Date`、內容不能讀取之位元組值、過深之巢狀)、單元素陣列之 `[0]` 存取器拋錯；複製處不分辨頂層與巢狀 | `data` | `insert`、`insertBulk`、`save`、`del` 皆為 `error` 事件恰一次後整批 reject、資料庫不變 |
| `selectByPk` 之 `pk` 不可讀(可讀而非字串者回 `null`) | `pk` | `error` 事件恰一次後 reject |

  入口階段之拒絕(上表前三列)之 `error` 事件，其 `data` 引數為 `null`(不把不可讀之值或含其之複本交給訂閱函數)；已關閉之實例於入口先拒絕，`data` 為呼叫端傳入之原值，惟其型別標籤不可讀者為 `null`；入口階段之後之拒絕(主鍵衝突、`Date` 範圍外、主鍵檢核不合格等)之 `data` 仍為本次操作之數據複本。`opt.logDetail`、`opt.funLog` 由 `wsemi` 之 `getDiag` 處置(診斷出口永不失敗)，不經上述。

### 輸入之列與未給之欄 (Rows and fields that are not given)

適用於 `insert`、`insertBulk`、`save`、`del`，`w-orm-*` 系列一致：

| 輸入 | 處置 |
|---|---|
| 同一物件於一批內出現多次而未帶 `id`，如 `insert([row, row])` | 各自為一列，各自補 `id`；呼叫端之物件不被改寫。帶 `id` 者為同批同主鍵：`insert` 跳過後者，`insertBulk` 整批 reject，`save` 依序套用 |
| 值為 `undefined` 之欄 | 視為未給：新增之列不存入該鍵；`save` 既有之列保留庫內之值，且不計為變更。要清空欄位者給 `null` |
| 巢狀物件內值為 `undefined` 之鍵 | 不存入該鍵，不論深度。`save` 以給了之物件整個取代庫內之欄，故庫內同名之巢狀鍵不保留 |
| 陣列內之 `undefined` 與空位 | 保留位置，存為 `null`；`save` 更新既有陣列時亦同，該位置原有之元素不保留 |
| 陣列內有元素不是物件，如 `[{ id: 'a' }, null]`、`[5]`(數字、字串、陣列、函數、`Date`、`Map`、`Blob`、`URL` 等皆是；內建型別之值與其子類別之實例，不論有無欄位) | `insert`、`insertBulk`、`save` 整批 reject(`invalid data[<k>]: must be an object`)，`error` 事件恰一次，不寫入任何一筆，與 `autoGenPk` 無關；`del` 該筆 `ok: 0` |
| 帶自訂 `Symbol.toStringTag` 之物件 | 有自有可列舉欄位者為一列，存入其自有欄位；是否為陣列只看 `Array.isArray` |
| 帶 `toJSON` 函數之列 | 存入其輸出，該輸出須保有同一 `id`；否則 `insert`、`insertBulk` 整批 reject 而不寫入任何一筆，`save` 該筆 `ok: 0`，訊息為 `can not <入口> by data[<k>] whose toJSON does not keep the id`。`save` 更新既有之列時只取自有欄位，不使用類別原型上之 `toJSON` |
| `[{}]`(唯一之元素為沒有可列舉欄位之物件) | 一列沒有主鍵之資料：`insert`、`insertBulk`、`save` 補 `id` 後寫入(`autoGenPk` 為 `false` 者整批 reject)，`del` 該筆 `ok: 0` |
| 無數據：`[]`、`{}`、`[null]`、`['']`、`[NaN]`、`[[]]`，及不是物件亦不是陣列者，含單獨給予之內建型別之值(`Date`、`Map`、`Blob` 等) | 不寫入亦不發事件：`insert`、`insertBulk` 回 `{ n: 0, nInserted: 0, ok: 1 }`(`insert` 之 `returnList` 為 `true` 者回 `[]`)，`save`、`del` 回 `[]`；惟 `insert`、`save` 之 `option` 不可讀者仍整批 reject |
| `save` 同批內 `id` 相同者 | 依輸入次序套用，以最後一筆為準；較後者未給之欄保留較前者所寫之值 |

`change` 事件於操作整批成功後發出，含 0 筆異動者(實際筆數看 `res`)；其 `data` 為輸入之複本，值為 `undefined` 之鍵仍在其內；`res` 為回傳值之複本，監聽者改寫之不影響回傳值。

`change` 與 `error` 之每個監聽者皆會收到事件。監聽者拋錯，或 `async` 監聽者之 Promise 被拒絕，皆不影響操作之結果與其他監聽者，亦不會成為未處理之拒絕，只各輸出一次診斷(見下文)；操作不等待 `async` 監聽者完成。

### `save` 之更新與比對 (How `save` updates and compares)

- 更新既有之列時，有給之欄以新值整個取代，不分純量、陣列、物件，不往內合併；未給之欄(含值為 `undefined` 者)保留庫內之值。
- 只改物件欄之一個鍵者，先讀出再整欄寫回：

  ```alias
  let u = (await wo.select({ id: 'u1' }))[0]
  await wo.save({ id: 'u1', conf: { ...u.conf, size: 14 } })
  ```

- 只存入列之自有可列舉欄位，原型上之欄位(如類別原型之 getter)不存入。
- 存入後之內容與庫內相同者不寫入而回 `nModified: 0`，含 `Date`、`NaN`、`Map`、`Buffer` 等經 JSON 存入後會改變之值者亦同。
- 列自有 `toJSON` 函數者，以其輸出與庫內比對，相同者同樣不寫入；`toJSON` 每列只執行一次。
- `option.autoInsert` 僅嚴格之 `false` 才不插入；未給或給了而不是布林者(`null`、`0`、`''` 等)取預設 `true`；值不可讀者整批 reject。

### 讀回之型別與所給者不同之值 (Values that read back as another type)

本套件以 JSON 存檔，下列之值於任何深度皆同；內容不存入者不報錯：

| 給了之值 | 讀回 |
|---|---|
| `Date` | ISO 字串 |
| `NaN`、`Infinity`、`-Infinity` | `null` |
| `Buffer` | `{ type: 'Buffer', data: [1, 2] }`，`data` 為各位元組 |
| `Uint8Array`、`Float64Array` 等型別陣列 | 以索引為鍵之物件，如 `{ '0': 1, '1': 2 }` |
| `Map`、`Set`、`RegExp`、`Error`、`Blob`(含 `File`) | 只存入其自有可列舉屬性，沒有者為 `{}`；內容(`Map` 之項目、`Error` 之 `message` 等)不存入。系統錯誤之 `code`、`path` 即為此種屬性，會存入，並與一般欄位同樣檢核 `Date`、字串與 `BigInt` |
| `ArrayBuffer`、`SharedArrayBuffer`、`DataView` | `{}`，內容與另掛於其上之屬性皆不存入 |
| `BigInt`，與元素為 `BigInt` 之型別陣列 | 不能存入，`insert`、`insertBulk`、`save` 皆整批 reject，不論其後是否需要寫入；`save` 中已判為該筆失敗者(主鍵或字串不合格)不寫入，不計；`Map`、`Set` 之內容不存入，其內者不計。帶 `toJSON` 之列依實際存入者判定：新增時為其輸出，`save` 更新既有之列時為其自有欄位 |

要保存二進位內容者，先自行轉為字串(如 Base64)。

### 字串良構 (Well-formed strings)

JavaScript 字串可含孤立代理字元(lone surrogate，即成對代理被拆開後只剩一半，如 `'a\uD800'`，`isWellFormed()` 為 `false`)。level 之鍵經 UTF-8 編碼，孤立代理字元被改寫為 U+FFFD，使 `'a\uD800'`、`'a\uDC00'` 與 `'a�'` 落到**同一個鍵**：`insert` 誤判主鍵已存在、`save` 覆蓋他筆、`del` 誤刪他筆、`selectByPk` 取到他筆。本套件因此於任何讀取與寫入之前拒收，檢核為 `wsemi` 之 `chkOrmStr`、`chkOrmData`(w-orm 系列共用，各後端規則一致)：

- **主鍵 `id`**：不得含孤立代理字元，亦不得含 NUL 字元(U+0000)，與 `find` 同標準；不隨 `autoGenPk` 改變。
- **寫入資料**(`insert`、`insertBulk`、`save`)：任何字串值與鍵名(含巢狀物件、陣列元素、`Map`/`Set` 項目、`Error`/`RegExp` 之文字)不得含孤立代理字元；值與鍵名內之 NUL 不在此規則拒收範圍。level 以 JSON 存值，孤立代理字元本可保真，但全系列一律拒收，使同一應用更換後端時資料行為一致。
- **`opt.url`、`opt.db`、`opt.cl`**：含孤立代理字元者建構時 throw `invalid opt.<名>: string contains lone surrogate`(路徑經檔案系統改寫後，不同名稱會共用同一個資料夾)，不建立任何資料夾。
- U+FFFD 本身與成對代理(emoji、CJK 擴充 B 區以後之罕用字)為良構，照常接受。

拒收之處置與既有「無效主鍵」同形，訊息為固定詞彙、不回顯值：

| 呼叫 | 結果 |
|---|---|
| `insert`、`insertBulk` | 整批 reject，不寫入任何一筆；於 reject 之前發出一次 `error` 事件 |
| `save`、`del` | 該筆 `ok: 0` 附 `err`，同批其他筆照常處理 |
| `selectByPk` | 回傳 `null`(不 reject、不發事件) |
| `select`、`delAll` | 不變：`invalid find: <原因> at [<路徑>]` |

訊息為 `invalid id: <原因> at [data[<k>].id]` 與 `invalid data: <原因> at [data[<k>].<路徑>]`(`<k>` 為批次索引，單一物件呼叫為 `data[0]`；不合格之鍵名以 `<invalid key>` 表示)，`<原因>` 為 `string contains lone surrogate`、`string contains NUL`(僅主鍵)、`not a string` 或 `string is empty`(`del` 之 `id` 未給、非字串或空字串；取代原本回顯值之 `can not delete by invalid id[...]`)。同批以索引最小之不合格筆為準，同一筆內主鍵先於資料；與 Date 範圍檢核並存時，Date 範圍檢核先於良構檢核。

**既有資料不遷移、不改讀取**：本規則實施前以孤立代理字元為主鍵寫入者，其鍵已被改寫為 U+FFFD(與同形之 U+FFFD 主鍵為同一鍵)，值內之 `id` 欄仍保有孤立代理字元，`select` 仍讀得到。檢出：`(await wo.select()).filter((r) => typeof r.id === 'string' && !r.id.isWellFormed())`。清除：該列之真實鍵為 U+FFFD 同形字串，以 `await wo.del({ id: 同形字串 })`(把孤立代理字元換成 `'�'`)刪除，或依該列之其他欄位 `delAll({ 欄: 值 })`，或 `delAll()` 清空整表；以孤立 `id` 本身呼叫 `del`、`selectByPk` 已被拒，不會再誤中他筆。已存入之值內孤立代理字元仍保真，對該列未含該欄之 `save` 更新照常成功(只檢核本次寫入之內容，不連坐檢核既有內容)。**主鍵含 NUL 之舊列**(原可保真存入)亦不再可由主鍵定址(`selectByPk` 回 `null`、`del` 該筆 `ok: 0`)；其 `id` 為良構故上述 `isWellFormed` 檢出法不涵蓋，可改以 `r.id.includes('\u0000')` 檢出；因 `find` 亦拒 NUL，`delAll({ id })` 無法清除，須依該列之其他欄位 `delAll({ 欄: 值 })` 或 `delAll()`。

已知限制：`String` 包裝物件(`new String('...')`)僅檢核其字串值、不解包；`toJSON` 或自訂序列化之輸出不檢核。

### 診斷輸出 (Diagnostic output)

本套件唯一會自行輸出的情形，是 `change` 或 `error` 事件的訂閱函數拋錯，或其回傳的 Promise 被拒絕時：錯誤被攔下(不影響該次操作的回傳，也不影響其他訂閱函數)並各輸出一筆診斷。除此之外本套件不輸出任何東西(LevelDB 自身的 `LOG` 檔寫在資料庫資料夾內，不是 console，且不含資料值)。

遮罩、摘要與診斷出口皆用 `wsemi` 的共用實作 [`getDiag`](https://yuda-lyu.github.io/wsemi/global.html#getDiag)(及 `getDiagSecrets`、`maskDiagErr` 等；本套件不自帶遮罩程式)，選項與細節規則以 `wsemi` 的說明為準；選項名稱與 `w-serv-orm`、`w-orm-reladb` 相同，語意相同處為預設只輸出標籤與摘要、`logDetail` 輸出細節、`funLog(label, safe, detail)` 取代 console 並收完整細節(遮罩拷貝)；差異處為選項型別錯誤的處置：本套件依自身慣例(同 `useCache`、`autoGenPk`)忽略並用預設，`w-serv-orm` 則 throw。本套件對 `getDiag` 的宣告：秘密＝儲存位址(`paths`)、`codes: ['level']`(後端錯誤代碼 `LEVEL_xxx`)、`safeKeys: ['mode']`。

| 選項 | 說明 |
|---|---|
| `opt.logDetail` | 布林，預設 `false`。`true` 時改輸出 `console.log(標籤, 細節)`(含錯誤訊息與堆疊)，供除錯。細節是拋出值的遮罩拷貝(見下) |
| `opt.funLog` | 函數 `(label, safe, detail)`，預設無。給予時診斷輸出只交給它、不寫 console；`detail` 為訂閱函數拋出值的遮罩拷貝(含錯誤訊息；不是原參照，原地修改它不影響原物件，也不影響操作的回傳與事件參數)，供自行遮罩或轉送。與 `logDetail` 並給時以 `funLog` 為準。`funLog` 拋錯被吞下，回傳被 reject 的原生 promise 標記為已處理(一般 thenable 的 `then` 不被呼叫)，皆不影響操作 |

兩個選項於建構時取固定快照；型別錯誤(`logDetail` 非布林 `true`、`funLog` 非函數)或讀取該選項時拋錯者，忽略並用預設、不 throw(同 `useCache`、`autoGenPk` 型別錯誤即用預設)。

預設輸出只含固定標籤與摘要：

```js
// 訂閱函數 wo.on('change', () => { throw new Error('... u-secret-001 ...') }) 拋錯時
// 預設:
change handler threw { mode: 'insert', errType: 'Error' }
// error 事件之訂閱函數拋錯時: error handler threw { mode: 'insert', errType: 'Error' }
```

- `mode`：操作別。`errType`：拋出值的型別(`string`、`number`、`undefined`、`null`、`object`、`function`…)；拋出值為原生 `Error` 時為其類別名稱，僅內建錯誤類別名(`Error`、`TypeError`、`RangeError`…)照列，使用端自訂的子類別一律列為 `Error`；偵測得到 `Proxy` 者(Node 的 `util.types`)列為 `Proxy` 且不讀取其任何屬性。`errCode`：僅當拋出值的**自有資料屬性** `code` 為 `wsemi` 明列的機器代碼(系統錯誤名稱如 `ENOENT`、`E2BIG`，Node 常見代碼，及本套件宣告的後端代碼 `LEVEL_DATABASE_NOT_OPEN` 等 `LEVEL_xxx`)時列出；整數與未明列者不列。
- 不含資料值、主鍵、使用者識別、錯誤訊息、堆疊與路徑；摘要與拷貝皆不執行拋出值上的存取器。
- **資料庫位置視同連線字串**：`opt.url`、`opt.db`、`opt.cl` 組成的儲存位址、`<url>/<db>` 與 `opt.url`(及各自正規化後之形式、絕對路徑、正反斜線形式)，不進預設輸出(預設不含細節)；`logDetail` 與 `funLog` 的細節中若出現(例如後端 I/O 錯誤訊息 `IO error: <位址>/000005.ldb` 經訂閱函數轉拋)，屬性值、屬性鍵、Symbol 描述與堆疊內的該段皆以 `***` 取代。`db`、`cl` 單獨(如 `worm`、`test`)與短於 3 字元或全為路徑符號的 `url`(如 `.`)不單獨遮罩。本套件沒有帳密選項。建構函式拋出的訊息(`invalid opt.url: string contains lone surrogate` 等)為固定詞彙，不回顯值。
- 遮罩拷貝(`wsemi` 的 `maskDiagCopy`)：純物件、類別實例、陣列、`Error`(含 `message`、`stack`、`cause`、`name`)、`Date`、`Map`、`Set` 複製為內建原型的副本(`Map`、`Set`、`Error` 保持型別，供 console 閱讀)；函數、`Proxy`、二進位資料、`RegExp`、存取器等以標記字串代替，深度超過 8 或節點超過 5000 者以 `[Truncated]` 代替；名為 `password`、`token`、`authorization`、`api-key` 等憑證鍵名的值整體以 `***` 取代。
- 診斷輸出自身拋錯被吞下，不使操作拋錯：取細節拋錯時細節改為 `(unprintable)`(`logDetail` 即輸出 `console.log(標籤, '(unprintable)')`)；`console.log` 每次診斷恰呼叫一次，其本身拋錯即放棄該次輸出，不再補寫。
- `resolve`／`reject` 的內容、事件參數與發出時機不受任何診斷選項影響(外來錯誤含憑證時的遮罩見下節)。

#### 對外錯誤值不含憑證 (Credentials in rejected errors)

整批 `reject` 的值、`error` 事件的錯誤與訊息引數、`save`／`del` 逐筆結果的 `err` 欄位，凡是**外來值**——後端 LevelDB 拋出的錯誤，或使用端的存取器、回呼在寫入前處理中拋出的值——若含憑證(連線網址的帳密如 `postgres://user:pw@host`、`password=…`／`token=…` 這類鍵值對、`Bearer` 權杖等)，一律以 `***` 取代(`wsemi` 的 `maskDiagErr`)：

- 不含憑證者：`reject` 的值就是原本拋出的物件(身分不變、自有屬性保留)；含憑證者：為同類別的副本(`instanceof` 與 `code` 等自有屬性保留，`message`、`stack` 內的憑證以 `***` 取代)，字串則為遮罩後的字串。`error` 事件的訊息字串與逐筆 `err` 與 `reject` 同源。
- 無法在不執行使用端程式下檢查的外來值(帶自有存取器屬性的物件、可偵測的 `Proxy` 等)視為需處理(fail-closed)：交出遮罩副本，存取器以 `[Getter/Setter]` 標記且不被執行，`Proxy` 為 `Error('***')`；例如使用端存取器拋出 `{ get message() { throw … } }` 時，`reject` 的值為 `{ message: '[Getter/Setter]' }`，`error` 事件的訊息為 `[Getter/Setter]`(原為拋出者本身與 `unknown error`)。
- **只遮憑證**：不遮儲存路徑(`err.path` 與訊息內的位址維持原樣，儲存路徑只在診斷輸出遮罩，見上)與單獨的帳號。短於 4 字元的密碼片段不遮。
- 本套件自身以固定詞彙組成的訊息(`can not insertBulk by existed id[<id>]`、`invalid id: …`、`invalid data: …`、`invalid find: …`、`can not … by closed client …` 等，其中回顯的 id、欄名、鍵名為呼叫端輸入)**原樣**交出、不經遮罩。

要取得含細節的輸出：

```js
let wo = WOrm({ url: './_db', db: 'worm', cl: 'users', logDetail: true })
// 或交給自己的紀錄函式
let wo2 = WOrm({ url: './_db', db: 'worm', cl: 'users', funLog: (label, safe, detail) => { /* 自行遮罩後寫入 */ } })
```

### 破壞性變更 (Breaking changes)

原本被接受或被靜默放行之條件，現改為 reject，不設過渡期。

- 變更(錯誤訊息，晚於 1.0.120，不提供相容選項)：
  1. `error` 事件之訊息與逐筆 `err`：拋出之值取不到訊息者(如你的 `toJSON` 拋出 `new Error('')`、空字串、`null`、`undefined`)，原本為 `Error`、空字串、`null` 或 `undefined`；現為 `unknown error`。拋出物件而沒有 `message` 者，原本為 `[object Object]`；現為其 JSON 文字，如 `{"code":"X"}`。`reject` 之值不變。以訊息文字判斷者，改依 `reject` 之值判斷。
  2. `Date` 範圍外之拒絕訊息，所指之鍵含不可見或會改變顯示次序之字元者(U+0085、U+200B、U+202E、U+2028 等)：原本原樣列出；現以 `?` 代之。
  3. 診斷輸出之細節(`logDetail`、`funLog`)：`opt.url` 含 `..`、`.` 或連續之分隔字元者，原本後端訊息內正規化後之位置未遮；現以 `***` 取代，`<url>/<db>` 一層亦同。
- 變更(帶 `toJSON` 之列與工作目錄，晚於 1.0.119，不提供相容選項；現行規則見上文〈`save` 之更新與比對〉、〈儲存位置之設定〉)：
  1. `save` 更新既有之列而該列自有 `toJSON` 函數者：原本輸出與庫內相同時仍寫入並回 `nModified: 1`，且 `toJSON` 執行 2 次；現不寫入而回 `nModified: 0`，且只執行 1 次。以 `nModified` 計數者留意。
  2. `opt.url` 為相對路徑者(含預設)，建構後、開庫完成前切換工作目錄：原本資料庫建在切換後之工作目錄；現一律以建構當時之工作目錄為準。須以切換後之工作目錄為準者，改為切換後才建構，或給絕對路徑。
- 變更(內建型別之值與不可讀之位元組值，晚於 1.0.118，`w-orm-*` 系列一致，不提供相容選項；現行規則見上文〈輸入之列與未給之欄〉、〈輸入之複製時點〉、〈儲存位置之設定〉)：
  1. 內建型別之值，即使掛有欄位亦不是一列：`Blob`、`File`、`URL`、`Headers`、`AbortSignal` 等與其子類別之實例，以及以內建類別之原型為原型之物件，如 `Object.create(Map.prototype)`、以函數寫成而原型為 `Object.create(Error.prototype)` 之類別。原本存入其自有欄位；現陣列內有此種元素者 `insert`、`insertBulk`、`save` 整批 reject `invalid data[<k>]: must be an object`，單獨給予者視為無數據，`del` 不刪除。`arguments` 於陣列內者亦同。改法為先取出欄位，如 `insert({ ...v })`。以 `class` 繼承 `EventTarget` 或自訂類別者不受影響。
  2. 位元組值所用之 `ArrayBuffer` 已縮小(`resize`)而容不下該值者：原本存為空值；現整批 reject `invalid data: must be a readable value`。改法為縮小前先取得複本。
  3. `opt` 為 `Blob`、`File`、`DOMException` 等內建型別之值者：原本照讀其上之 `url`；現建構時 throw `invalid opt: must be an object`。改法為給一般物件。
- 變更(批次之元素、輸入之檢核、事件、以主鍵為條件之查詢、開啟與關閉，晚於 1.0.117，不提供相容選項；現行規則見上文〈輸入之列與未給之欄〉、〈輸入之複製時點〉、〈以字串限定主鍵之條件〉、〈開啟與關閉〉)：
  1. `insert`、`insertBulk`、`save` 之陣列內有元素不是物件者，如 `[{ id: 'a' }, null]`、`[5]`、`[new Date()]`：原本依元素之種類而異，可能存入一筆不完整之列，或以其他訊息 reject；現一律整批 reject `invalid data[<k>]: must be an object`，不寫入任何一筆。改法為呼叫前先濾除，如 `rows.filter((v) => v)`。以錯誤訊息判斷此情形者須改用新訊息。
  2. 帶自訂 `Symbol.toStringTag` 之物件：原本單獨給予者視為無數據而不寫入；現有自有欄位者為一列而寫入，`del` 則刪除該主鍵之列。不要寫入者先行濾除。
  3. 緩衝區已分離之 `Buffer`(例如其 `ArrayBuffer` 已以 `postMessage` 轉移)：原本存為空值；現與其他緩衝區已分離之位元組值相同，整批 reject `invalid data: must be a readable value`。改法為轉移前先取得複本，或寫入完成後才轉移。
  4. 型別陣列與 `DataView` 上另掛之屬性，如 `Object.assign(new Uint8Array(2), { note: 'x' })`：原本隨索引鍵一併存入；現只存入其內容。改法為把該值放在列之另一欄。
  5. 類別原型上之 `id` 存取器(getter)：現不呼叫，該列視為未帶主鍵；`del` 該筆 `ok: 0`。改法為先轉為一般物件，如 `{ id: row.id, ...row }`。
  6. 一個訂閱函數拋錯時，同一事件之其餘訂閱函數照常收到該事件。以拋錯阻止其後之訂閱函數執行者，須改在各訂閱函數內自行判斷。
  7. 條件以字串限定 `id` 之 `select` 與 `delAll`：原本走訪整表；現只讀取該些主鍵之列，回傳之列與次序相同，惟有兩點。其一，他列之內容無法解碼時，原本整批 reject，現照常完成；以此檢查整表是否毀損者，改用 `select()`。其二，鍵與列內 `id` 不同之列，原本可以其列內 `id` 查得與刪除，現不能；改以其他欄位為條件。
  8. 帶 `toJSON` 函數之列，其輸出沒有同一 `id` 者(例如類別之 `toJSON` 未列出 `id`)：原本照存；現 `insert`、`insertBulk` 整批 reject，`save` 該筆 `ok: 0`，訊息為 `can not <入口> by data[<k>] whose toJSON does not keep the id`。改法為令 `toJSON` 之輸出含 `id`，或先轉為一般物件。
  9. 含 `BigInt` 之寫入：原本不需要寫入者(`insert` 之主鍵已存在或於同批內重複，`save` 之 `autoInsert` 為 `false` 而主鍵不存在)照常回傳；現一律整批 reject(`save` 中已判為該筆失敗者不計)。改法為先轉為字串或數字。
  10. 開啟失敗之實例，各操作所得錯誤之 `code` 為 `LEVEL_DATABASE_NOT_OPEN`，不論第幾次呼叫；原本沒有 `code`，且其後之呼叫改為已關閉之訊息。以訊息分辨者改看 `code`。
  11. `close()` 呼叫後、完成前之操作：原本以開啟失敗之訊息 reject，條件、選項或資料不合者則先回報該項錯誤；現一律以 `can not <函數> by closed client, instance can not be used after close()` reject。以訊息判斷者須改用新訊息。
  12. 等待開啟逾時者：原本以字串 reject；現為 `Error`，訊息為 `client is not opened within 10 seconds`。
- 變更(儲存位置之設定與事件，晚於 1.0.114，`w-orm-*` 系列一致，不提供相容選項；現行規則見上文〈儲存位置之設定〉)：
  1. `opt.url`、`opt.db`、`opt.cl` 給了而不是有內容之字串者(數字、`URL` 物件、空字串，例如設成空字串之環境變數)：原本忽略而用預設，資料寫進 `./_db` 之下而沒有任何提示；現建構時 throw `invalid opt.<名>: must be a non-empty string`。改法為給字串，或不給而用預設。先前以無效之值寫入者，資料在預設位置。
  2. `opt` 給了而不是物件者，如 `WOrmLevel('./_db')`：原本全部用預設；現建構時 throw `invalid opt: must be an object`。類別實例與無原型物件照收。
  3. `save` 之 `option.autoInsert` 之值不可讀者(已撤銷之 `Proxy` 等)：原本視同未給；現整批 reject(`invalid option.autoInsert: must be a readable value`)，`error` 事件恰一次。
  4. `change` 事件之第三個引數 `res` 改為複本：原本與回傳值為同一物件，監聽者改寫會改到呼叫端取得之回傳值；現不影響。以監聽者改寫回傳值者須改在呼叫端處理。
  5. 呼叫 `insert`、`insertBulk`、`save`、`del` 後、完成前改動所給之列或選項者(例如重複使用同一個物件或 `Buffer`)：原本於輪到該次操作時才讀取，呼叫之下一行所做之改動會存入，使用 `dist` 時 `Buffer` 於其後之改動亦會存入；現一律以呼叫當下之內容為準，見上文〈輸入之複製時點〉。先呼叫再補欄位之程式，須改為補完才呼叫。
  6. `opt.url`、`opt.db`、`opt.cl` 之任一段以點結尾者(`k.`、`a./b`)：原本照收，於 Windows 與去除該點之名稱共用同一個資料夾；現建構時 throw `invalid opt.<名>: must not end with a dot`。改法為改用不以點結尾之名稱。Windows 上原以 `k.` 寫入之資料在資料夾 `k`，以 `k` 開啟即可讀到；其他平台須先將資料夾改名。
- 變更(`save` 更新既有之列，晚於 1.0.113，不提供相容選項；現行規則見上文〈`save` 之更新與比對〉)：
  1. **有給之欄以新值整個取代，不再往內合併**，`w-orm-*` 系列一致。受影響之寫法：以 `save` 只給物件欄之部分鍵，如 `save({ id, conf: { size: 14 } })`。原本 `conf` 之其餘鍵保留；現 `conf` 只剩 `size`，且不報錯。改法為先讀出再整欄寫回：`let u = (await w.select({ id }))[0]; await w.save({ id, conf: { ...u.conf, size: 14 } })`。
  2. 陣列欄同：庫內為 `['a', 'b', 'c']` 而 `save({ id, tags: ['a'] })` 或 `tags: []` 者，原本依索引合併，不寫入而回 `nModified: 0`；現整個取代而回 `nModified: 1`。
  3. 給了之物件或陣列內值為 `undefined` 者：原本保留庫內同名之巢狀鍵或同位置之元素；現不存入該鍵，陣列之元素存為 `null`。
  4. 列之原型上之可列舉欄位：原本更新既有之列時存入；現不存入，與新增之列相同。
  5. 名為 `__proto__` 之自有鍵，其值為物件或陣列者：原本更新既有之列時不存入；現存入，與新增之列相同。
  6. 欄值內有名為 `__wrapped__` 之自有鍵者：原本更新既有之列時該筆 `ok: 0`；現照常更新。
- 變更(輸入之列與未給之欄，晚於 1.0.112，`w-orm-*` 系列一致，不提供相容選項；現行規則見上文〈輸入之列與未給之欄〉)：
  1. `save` 之值為 `undefined` 之欄：原本庫內沒有該欄者(含巢狀物件內之鍵)每次皆寫入並回 `nModified: 1`；現視為未給，其餘內容相同者不寫入而回 `nModified: 0`。儲存內容不變(JSON 本不存該鍵)。以 `nModified` 計數者留意。
  2. 同一物件於一批內出現多次而未帶 `id`，如 `insert([row, row])`：原本 `insert` 只寫入一筆，`insertBulk` 整批 reject(`can not insertBulk by existed id[...]`)，`save` 只存成一筆；現各自補 `id`，寫入多筆。只要一筆者先行去除重複。
  3. 同一物件既為某一列，又為另一列之欄值：原本該欄值被補上 `id`；現欄值不變。
  4. `data` 為 `[{}]`：原本視為無數據，回 `{ n: 0, nInserted: 0, ok: 1 }` 或 `[]`；現為一列沒有主鍵之資料，`insert`、`insertBulk`、`save` 補 `id` 後寫入(`autoGenPk` 為 `false` 者整批 reject)，`del` 該筆 `ok: 0`。不要寫入空列者先行濾除；不在陣列內之 `{}` 仍為無數據。
  5. `save` 無數據(如 `[]`)，而 `option` 或 `option.autoInsert` 讀取即拋錯：原本回 `[]`；現整批 reject，訊息與事件同有數據時。
  6. `save` 更新既有之列，某欄之庫內值為陣列而新值為一般物件、`Buffer` 或型別陣列者：原本依序為保留舊陣列、整批 reject、逐元素混入舊陣列；現以新值整個取代。兩者皆為一般物件或皆為陣列者，晚於 1.0.113 起亦以新值整個取代，見上一條。
  7. `save` 之列含 `Date`、`NaN`、`Map`、`Buffer` 等經 JSON 存入後會改變之值者：原本同值再存每次皆寫入並回 `nModified: 1`；現內容相同者不寫入而回 `nModified: 0`。以 `nModified` 計數者留意。
  8. `save` 之 `option.autoInsert` 為 `null`、`0`、`''`、`NaN`：原本視為 `false`，主鍵不存在者不插入；現取預設 `true` 而插入。不插入者須給 `false`。
  9. `save` 同批內同一 `id` 出現多次，且同一欄先後皆給 `Buffer` 或型別陣列者：原本 `Buffer` 令整批 reject，型別陣列存成陣列；現與分次呼叫之結果相同。
- 移除：白名單以外之全部 `mingo` 運算子(`$not $nor $regex $options $exists $type $mod $elemMatch $size $all $expr $where $bitsAllSet` 等)；`RegExp` 值(`{ name: /x/i }`、`$in: [/x/]`)；陣列字面值之等值、巢狀物件等值(`{ tags: ['x', 'y'] }`、`{ o: { k: 1 } }`)與 `$elemMatch`、`$all`、`$size`(欄位值為陣列時，純量與 `$in` 條件之元素比對語意仍保留)；點路徑(`{ 'o.k': 1 }`)。需要時請 `select()` 後於記憶體過濾。
- 改為 reject(原本靜默放行)：不是條件物件之 `find`(`null`、`[]`、`'x'`、`123`、`true`、函數、`Date`、`Map`、`Set`、僅含 Symbol 鍵之物件、條件在原型上之物件)，原本 `select(find)` 回傳全部數據、`delAll(find)` 刪除全部數據(帶自有鍵之類別實例原本即由 `mingo` 拒收，訊息為 `query criteria must be an object`，現統一為 `invalid find`)；`undefined` 值(`{ age: undefined }`、`$eq: undefined` 原本命中欄位為 null 或缺欄之數據，`$in: [undefined]` 原本無命中，稀疏陣列之洞原被當缺欄)；`NaN`、`Infinity`、函數、`Symbol` 之值；`$nin: []`、`$and: []`、`$or: []`、`$and: [{}]`、`$or: [{}]`、`{ age: {} }`；不合文法之欄名、存取器與不可列舉鍵；巢狀深度超過 32、`$in` 超過 10000 項。
- 新行為：條件內之 Date 可命中(原本因數據為 ISO 字串而條件為 Date，`$eq`、`$gt`、`$gte`、`$lt`、`$lte`、`$in` 恆不命中，`$ne`、`$nin` 恆命中，`delAll` 因而可能刪除全部)；Date 範圍比較之限制見上。
- 改為 reject(Date 範圍)：條件內任何位置之 `Date` 年份小於 0 或大於 9999(如 `new Date(8.64e15)`)，原本轉為帶正負號之 ISO 字串後以字典序比較，結果與時間序顛倒(`$gt` 哨兵命中所有帶日期之數據、`$lt` 哨兵恆無命中)，現整批 reject；數據側見下一條。
- 改為 reject(寫入 Date 範圍，1.0.34 起)：`insert`、`insertBulk`、`save` 寫入之數據內任何深度之 `Date` 年份小於 0 或大於 9999(如以 `new Date(8.64e15)` 作「永不過期」哨兵)，原本照存為 `+yyyyyy-…`、`-yyyyyy-…` 字串(其後會被 `{ t: { $lt: 現在 } }` 因字典序命中而遭 `delAll` 刪除)，現整批 reject，訊息為 `invalid data: Date year is out of range 0000-9999 at [<路徑>]`；請改用 `null` 或 `new Date('9999-12-31T23:59:59.999Z')`。既有資料不遷移，仍有字典序風險，請自行清理或改寫(見上方「寫入數據之 Date」)。
- 錯誤訊息為 `invalid find: <原因> at [<路徑>]`；原本由 `mingo` 拋出錯誤者，現統一為此訊息。
- 改為 reject(字串良構)：主鍵含孤立代理字元或 NUL；寫入資料之字串值或鍵名含孤立代理字元；`opt.url`、`opt.db`、`opt.cl` 含孤立代理字元(建構時 throw)。原本主鍵之孤立代理字元被 UTF-8 改寫為 U+FFFD 而與他筆相撞(覆蓋、誤刪、誤命中)，值內孤立代理字元原照存，現皆拒收，見上節「字串良構」。`del` 未給有效 `id` 之 `err` 由 `can not delete by invalid id[<值>]` 改為 `invalid id: <原因> at [data[<k>].id]`(不回顯值)。
- 診斷輸出預設變動：`change`／`error` 事件的訂閱函數拋錯時，原本 `console.log(拋出值)`(含錯誤訊息與堆疊，訊息可能夾帶資料值或主鍵)，現預設只輸出 `change handler threw { mode, errType }` 或 `error handler threw { mode, errType }`(`errType` 為拋出值的型別或錯誤類別名稱，另有機器代碼時列 `errCode`)；`logDetail`／`funLog` 的細節為遮罩拷貝(資料庫位置以 `***` 取代)。要取得含細節的輸出請於建構時加 `logDetail: true`，或以 `funLog(label, safe, detail)` 接收完整細節；回傳(`resolve`／`reject` 內容)、事件參數與發出時機不變。見上節「診斷輸出」。
- 診斷輸出改用 `wsemi` 共用實作(本套件刪除自寫的 `src/getDiag.mjs`，不保留舊介面)，對外行為變化：① `logDetail: true` 的輸出由 `console.log(拋出值)`(單一引數、無標籤)改為 `console.log(標籤, 細節)`(兩個引數)，細節為遮罩拷貝；② `errType` 只列內建錯誤類別名，使用端自訂子類別(如 `class MyError extends Error {}`)改列為 `Error`(原列其建構子名稱)；③ `errCode` 只列 `wsemi` 明列的機器代碼(系統錯誤名稱、Node 常見代碼、`LEVEL_xxx`)，整數代碼(如 `4060`)與未明列的 `ERR_xxx`、純大寫字母字串(如 `ERIC`)不再列出(原以樣式放行)；④ 遮罩拷貝的 `Map`、`Set` 改為保持型別並遮罩其內容(原為 `[Object]` 標記)；`funLog` 回傳的一般 thenable 不再被呼叫 `then`(僅原生 promise 標記為已處理)。
- 對外錯誤值遮罩憑證：外來錯誤(後端、使用端存取器或回呼拋出者)含連線網址帳密、`password=`／`token=` 鍵值對、`Bearer` 權杖等憑證時，`reject` 的值、`error` 事件的錯誤與訊息、逐筆 `err` 改為 `***` 取代後的內容(同類別副本；不含憑證者原物件不變)；不遮儲存路徑；本套件自身固定詞彙訊息不遮。見上節「對外錯誤值不含憑證」。受影響的下游：依賴上述外來錯誤原文含憑證的使用端(正常情形下不應有)。
- 改為 reject(主鍵給了而非字串)：`insert`、`insertBulk`、`save` 收到 `id` 為數字、布林、物件、陣列、`String`／`Number`／`Boolean` 包裝物件、`Symbol`、`BigInt`、函數、`Date` 等**非字串**時，原本於 `autoGenPk: true`(預設)下被**靜默換成新產生之主鍵並寫入**(`wsemi` 1.9.69 起 `String` 包裝物件亦然)，現改為拒絕，訊息 `invalid id: not a string at [data[<k>].id]`：`insert`、`insertBulk` 整批 reject，`save` 該筆 `ok: 0` 並附 `err`；`autoGenPk: false` 下原本一律以 `can not <入口> by data[<k>] without valid id when autoGenPk is false` 整批 reject(含 `save`)，現給了而非字串者改為同上訊息與通道(`save` 改為逐筆 `ok: 0`)，未帶(`undefined`、`null`、空字串、鍵不存在)者訊息與整批通道不變。依賴「給了數字主鍵而由套件改配新主鍵」者須改為自行轉成字串，或不給 `id`。見上節「主鍵之未帶與給了」。
- 改為固定詞彙(讀取即拋錯之輸入)：`data`、`option.returnList`、`opt.url`／`db`／`cl`／`useCache`／`autoGenPk`、`selectByPk` 之 `pk` 及經原型存取器讀出之 `id` 為讀取即拋錯之值(已撤銷之 `Proxy` 等)時，原本拋出或 reject 為該值之**原例外訊息**(如 `Cannot perform 'Object.prototype.toString' on a proxy that has been revoked`)，現改為固定詞彙 `invalid <名稱>: must be a readable value`(不含原例外文字)；失敗通道不變。單元素陣列之 `[0]` 存取器拋錯者仍視為不可讀，同改為固定詞彙。依賴原例外訊息文字者須改比對固定詞彙。
- 改為固定詞彙(w-orm 系列全族對齊)：① 選項容器本身不可讀(`opt`／`option` 為已撤銷之 `Proxy`、`get` 陷阱拋錯者)，原本拋出或 reject 為**原例外訊息**，現為 `invalid opt: must be a readable value`(建構同步 throw)、`invalid option: must be a readable value`(`insert`、`save`)；② 存取器拋錯(`opt.<鍵>`、`option.returnList`、`option.autoInsert` 為拋錯之存取器，或複本內繼承之存取器、補主鍵時之 setter 拋錯)，原本轉出存取器**拋出之文字**，現為 `invalid opt.<名>`／`invalid option.<名>`／`invalid data: must be a readable value`；③ 複製階段之巢狀不可讀值(資料內之 `id`、列之成員、陣列其後之元素、各欄為已撤銷之 `Proxy` 或拋錯之存取器、原型為 `null` 之 `Date`、過深之巢狀)，原本 reject 之值為**拋出者本身**(其文字、型別皆隨使用端)，現為本套件之 `Error`，訊息 `invalid data: must be a readable value`；④ 上述入口階段拒絕之 `error` 事件，`data` 引數原為呼叫端傳入之原值或其複本，現為 `null`；已關閉之實例其型別標籤不可讀之 `data` 同為 `null`；⑤ 經原型存取器讀出之 `id` 不可讀者，名稱由 `data[<k>].id` 改為 `data`。失敗通道不變(寫入入口 `error` 事件恰一次後 reject、資料庫不變；建構同步 throw)；`del` 之 `id` 讀取拋錯原為整批 reject 並轉出原文字，現為整批 reject 之固定詞彙。依賴原例外文字、拋出者本身或 `error` 事件 `data` 為原值者須改。
- 改為「未帶」(主鍵只認自有可列舉之資料屬性，w-orm 系列全族規則)：`insert`、`insertBulk`、`save`、`del` 收到列之 `id` 為**繼承**(原型鏈上；類別 getter、`Object.create({ id })`、凍結之原型等)或自有不可列舉者，原本把繼承值當主鍵——以繼承值為鍵寫入**無 `id` 欄之列**(主鍵遺失)，或與庫內同值之既有列衝突：`insert` 靜默跳過(`nInserted: 0`)、`insertBulk` 整批 reject(`can not insertBulk by existed id[...]`)、`save` 覆寫該既有列(`nModified: 1`)、`del` **刪除**該既有列(`nDeleted: 1`)——現視為未帶：`autoGenPk` 為 `true`(預設)時補新主鍵(自有可列舉之屬性)、為 `false` 時以 `can not <入口> by data[<k>] without valid id when autoGenPk is false` 整批 reject，`del` 該筆 `ok: 0` 並附 `invalid id: not a string at [data[<k>].id]`、不刪任何列。繼承值為數字、物件(原本 `insert`／`insertBulk` reject、`save` 該筆 `ok: 0` 為 `not a string`)者同改為未帶；經原型存取器讀出之 `id`，其回傳值(含原本拒收之不可讀值)不再被探測或使用，補主鍵不再執行原型上之 setter。依賴「繼承之 `id` 當主鍵」者須改為自有可列舉之 `id`(如 `Object.assign({}, row)`、以 `{ ...row, id }` 展開)。見上節「主鍵之未帶與給了」。
- 修正(主鍵為 `Object.prototype` 成員名)：主鍵為 `constructor`、`toString`、`valueOf`、`hasOwnProperty`、`__proto__` 等時，原本 `insert` 回 `{ n: 1, nInserted: 0, ok: 1 }` 而靜默不寫入，`insertBulk` 誤報 `can not insertBulk by existed id[...]`，`save` 回 `nModified: 1`(實為新增)，`del` 回 `nDeleted: 1`(實未刪除任何一列)；以 `__proto__` 為主鍵之紀錄其欄位名還會被誤認為其他主鍵(同批之後筆被判已存在，`save` 時以該欄位值為現值合併而寫入損毀之紀錄)；現主鍵存在與否以 `Map` 判定，與一般字串主鍵行為相同。

## Installation

### Using npm(ES6 module):
```alias
npm i w-orm-level
```

## 用法

以下於本機建立 `./_db` 資料夾,免任何前置服務。`url`、`db`、`cl` 未給時用預設 `./_db`、`worm`、`test`;給了而不是有內容之字串者,建構時拋錯。實例之方法為 `select(find)`、`selectByPk(pk)`、`insert(data, option)`、`insertBulk(data)`、`save(data, option)`、`del(data)`、`delAll(find)`、`close()`,並發出 `change`、`error` 事件。

```js
import WOrm from 'w-orm-level'

let wo = WOrm({ url: './_db', db: 'worm', cl: 'users' })

console.log(await wo.insert([{ id: 'peter', value: 123 }, { id: 'rosemary', value: 456 }]))
// => { n: 2, nInserted: 2, ok: 1 }
console.log(await wo.selectByPk('peter'))
// => { id: 'peter', value: 123 }
console.log(await wo.select({ value: { $gt: 200 } }))
// => [ { id: 'rosemary', value: 456 } ]
console.log(await wo.save({ id: 'peter', value: 321 }))
// => [ { n: 1, nInserted: 0, nModified: 1, ok: 1 } ]
console.log(await wo.del([{ id: 'peter' }, { id: 'rosemary' }]))
// => [ { n: 1, nDeleted: 1, ok: 1 }, { n: 1, nDeleted: 1, ok: 1 } ]

await wo.close() //用畢關閉, 方能令該資料夾再被開啟
```

#### Example for collection
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-level/blob/master/g-basic.mjs)]
```alias
import WOrm from './src/WOrmLevel.mjs'
//import WOrm from './dist/w-orm-level.umd.js'
// import w from 'wsemi'

// w.fsDeleteFolder('./_db')

let opt = {
    url: './_db',
    db: 'worm',
    cl: 'users',
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

let rsa = [
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 654.321,
    },
]

async function test() {

    //wo
    let wo = WOrm(opt)

    //on
    wo.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    wo.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })

    //delAll
    await wo.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })

    //insert
    await wo.insert(rs)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })

    //insert by returnList, 回傳與輸入等長保序之逐筆結果, nInserted為1即該筆為新增
    await wo.insert([{ id: 'id-peter' }, { id: 'id-new' }], { returnList: true })
        .then(function(msg) {
            console.log('insert(returnList) then', msg)
        })
        .catch(function(msg) {
            console.log('insert(returnList) catch', msg)
        })

    //insertBulk, 全有全無, 任一筆主鍵已存在即整批reject且不寫入任何一筆
    await wo.insertBulk([{ id: 'id-bulk1' }, { id: 'id-bulk2' }])
        .then(function(msg) {
            console.log('insertBulk then', msg)
        })
        .catch(function(msg) {
            console.log('insertBulk catch', msg.toString())
        })

    //insertBulk by existed id
    await wo.insertBulk([{ id: 'id-bulk3' }, { id: 'id-peter' }])
        .then(function(msg) {
            console.log('insertBulk(existed) then', msg)
        })
        .catch(function(msg) {
            console.log('insertBulk(existed) catch', msg.toString())
        })

    //save
    await wo.save(rsm, { autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })

    //selectByPk
    let sp = await wo.selectByPk('id-rosemary')
    console.log('selectByPk', sp)

    //selectByPk by non-existed id
    let spn = await wo.selectByPk('id-non-existed')
    console.log('selectByPk(non-existed)', spn)

    //del by id-new, id-bulk1, id-bulk2
    await wo.del([{ id: 'id-new' }, { id: 'id-bulk1' }, { id: 'id-bulk2' }])
        .then(function(msg) {
            console.log('del(clean) then', msg)
        })
        .catch(function(msg) {
            console.log('del(clean) catch', msg)
        })

    //select all
    let ss = await wo.select()
    console.log('select all', ss)

    //select
    let so = await wo.select({ id: 'id-rosemary' })
    console.log('select', so)

    //select by $and, $gt, $lt
    let spa = await wo.select({ '$and': [{ value: { '$gt': 123 } }, { value: { '$lt': 200 } }] })
    console.log('select by $and, $gt, $lt', spa)

    //select by $or, $gte, $lte
    let spb = await wo.select({ '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 200 } }] })
    console.log('select by $or, $gte, $lte', spb)

    //select by $or, $and, $ne, $in, $nin
    let spc = await wo.select({ '$or': [{ '$and': [{ value: { '$ne': 123 } }, { value: { '$in': [123, 321, 123.456, 456] } }, { value: { '$nin': [456, 654] } }] }, { '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 400 } }] }] })
    console.log('select by $or, $and, $ne, $in, $nin', spc)

    // //select by regex //系列條件白名單不支援$regex(含$options), 會整批reject(invalid find: unsupported operator), 須改為select後自行過濾
    // let sr = await wo.select({ name: { $regex: 'PeT', $options: '$i' } })
    // console.log('selectReg', sr)

    //save
    await wo.save(rsa, { autoInsert: true })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })

    //del
    let d = ss.filter(function(v) {
        return v.name === 'kettle'
    })
    await wo.del(d)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })

    //del by invalid id, 未帶有效主鍵者為該筆ok為0並附err, 整批仍resolve
    await wo.del([{ name: 'no-id' }])
        .then(function(msg) {
            console.log('del(invalid id) then', msg)
        })
        .catch(function(msg) {
            console.log('del(invalid id) catch', msg)
        })

    //delAll by find
    await wo.delAll({ value: { '$gte': 600 } })
        .then(function(msg) {
            console.log('delAll(find) then', msg)
        })
        .catch(function(msg) {
            console.log('delAll(find) catch', msg)
        })

    //close, level對資料庫目錄為獨佔鎖, 用畢須關閉方能令該目錄再被開啟
    await wo.close()

}
test()
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change insert
// insert(returnList) then [ { n: 1, nInserted: 0, ok: 1 }, { n: 1, nInserted: 1, ok: 1 } ]
// change insertBulk
// insertBulk then { n: 2, nInserted: 2, ok: 1 }
// error insertBulk can not insertBulk by existed id[id-peter]
// insertBulk(existed) catch Error: can not insertBulk by existed id[id-peter]
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 }
// ]
// selectByPk { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// selectByPk(non-existed) null
// change del
// del(clean) then [
//   { n: 1, nDeleted: 1, ok: 1 },
//   { n: 1, nDeleted: 1, ok: 1 },
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
// select all [
//   {
//     id: {random id},
//     name: 'kettle',
//     value: 456
//   },
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select [ { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 } ]
// select by $and, $gt, $lt [ { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 } ]
// select by $or, $gte, $lte [
//   {
//     id: {random id},
//     name: 'kettle',
//     value: 456
//   }
// ]
// select by $or, $and, $ne, $in, $nin [
//   {
//     id: {random id},
//     name: 'kettle',
//     value: 456
//   },
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// change save
// save then [ { n: 1, nInserted: 0, nModified: 1, ok: 1 } ]
// change del
// del then [ { n: 1, nDeleted: 1, ok: 1 } ]
// error del invalid id: not a string at [data[0].id]
// change del
// del(invalid id) then [ { n: 0, nDeleted: 0, ok: 0, err: 'invalid id: not a string at [data[0].id]' } ]
// change delAll
// delAll(find) then { n: 1, nDeleted: 1, ok: 1 }
```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-orm-level/WOrm.html).
