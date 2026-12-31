# 規則帳本:儲存位置

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

## R-STOREOPT-01 決定儲存位置之設定給了而無效者,建構時拒絕,不改用預設(統一規格 T14)

- 狀態: 已套(2026-12-27,oa1681、oa1681b,排程第 1681 項;晚於 1.0.114).
- 成因: `opt.url`、`opt.db`、`opt.cl` 給了而不是有內容之字串(數字、`URL` 物件、設成空字串之環境變數),或 `opt` 本身不是物件時,原忽略而用預設,資料寫進 `./_db` 而沒有任何提示.
- 單一擁有者: `src/chkStoreOpt.mjs` 之 `chkOpt`、`getLoc`,於 w-orm 系列各套件逐位元組相同(統一規格 T15),改其一須各套件同步.建構函數不得另寫三鍵之判定或預設.
- 規則:
  1. **未給**: `opt` 與三鍵為 `undefined`、`null` 者取預設(`./_db`、`worm`、`test`).
  2. **無效**: `opt` 不是物件者拋 `invalid opt: must be an object`;三鍵不是字串或為空字串者拋 `invalid opt.<鍵>: must be a non-empty string`.不可讀者(R-PROBE-01)、含孤立代理者(R-ORMSTR-01)之訊息不變.只有空白之字串照收.
  3. **時機與訊息**: 建構時同步拋 `Error`,先於開啟 LevelDB 與建立任何資料夾;固定詞彙,不回顯輸入值.
  4. **物件之判定**: 類別實例、無原型物件、模組命名空間、自訂標籤之物件皆收,繼承之鍵照讀;內建型別(陣列、`Map`、`Date`、包裝物件、`Blob`、`File`、`DOMException` 等)不收.以 `src/hasRows.mjs` 之 `isBuiltin` 判定,不看標籤:標籤為 `Object` 之 `Map` 不收,標籤為 `Array` 之一般物件照收;不用 wsemi 之 `isobj`(只收標籤為 `[object Object]` 者).
  5. **一次建構內每鍵只讀一次**: 檢核之值即使用之值(`getLoc` 收已讀得之值,不自行讀 `opt`).
  6. **不適用**: `useCache`、`autoGenPk`、`logDetail`、`funLog` 等不決定儲存位置之鍵,可讀而型別不符者仍忽略並用預設.
  7. **以點結尾之名稱**(2026-12-27,oa1681b): 三鍵之任一段(以 `/` 與 `\` 分段,開頭之磁碟代號不計)以點結尾者拋 `invalid opt.<鍵>: must not end with a dot`,段落為 `.`、`..` 者照收.Windows 之檔案系統去除段落結尾之一個點,`k` 與 `k.`、`a/b` 與 `a./b` 落到同一資料夾;全平台一律拒絕,結尾有多個點者(`k..`)同,使規則只有一句.結尾為空白者不拒:實測 `k` 與 `k `、只有空白之名稱皆各為不同之位置(探針 17 種名稱對).
  8. **於建構當時定案**(2027-01-01,so2061;跨套件規格〈輸入參數之檢測機制〉V25): 檢核之後即以 `src/toAbsPath.mjs` 把 `<url>/<db>/<cl>` 轉為絕對路徑,開庫與診斷遮罩皆用該值,其後切換工作目錄者不影響.後端於建構返回之後才建立資料夾與開庫,開庫後新增之檔亦依該路徑.訊息與診斷之宣告另含使用端所給之原字串.
     - `toAbsPath` 對已為完整路徑者原樣交回(給絕對路徑者之行為與訊息不變);其餘於 Windows 為 `path.resolve`,其他平台只接上工作目錄而不消去 `..`: 其前為目錄連結者,系統由連結之目標往上,以字面消去會使給絕對路徑者改指他處;取不到工作目錄者交回原字串而不拋錯,由其後之檔案操作回報.w-orm-lowdb、w-orm-level 逐字相同.
     - 站點全集(收路徑之對外入口): 建構函數之 `opt.url`、`opt.db`、`opt.cl`(合組為一個路徑)1 處,已套;其餘操作函數皆不收路徑.
     - 盤點指令: Grep `src/` 搜 `toAbsPath\(`,預期 `WOrmLevel.mjs` 1 處且先於 `new Level\(`;搜 `new Level\(` 1 處,其引數為 `storage`.
     - 測試: `test/unit-abspath.test.mjs`.
- 盤點指令: ① Grep `src/WOrmLevel.mjs` 搜 `chkOpt\(|getLoc\(`,預期 `chkOpt(` 1 處且先於各鍵之讀取,`getLoc(` 3 處(url、db、cl);② `src/chkStoreOpt.mjs`、`test/tools/storeOptCases.mjs` 之比對見統一規格 T15.1.
- 站點全集與判準: `opt`、`opt.url`、`opt.db`、`opt.cl` 四站,皆已套.
- 軸(測試輸入空間): 站點 4 × 值 {未給 2 種、無效 15 種(三鍵)與 35 種(`opt`)、不可讀、孤立代理、只有空白、正常}、名稱 24 種(拒 10、收 14) × 觀察 {訊息、不建立任何資料夾、每鍵讀取次數}.
- 測試: `test/unit-storeopt.test.mjs`(176 案;案例表 `test/tools/storeOptCases.mjs`,名稱見其 `locNames`,含須照收之對照);站點計數於 `unit-diaglog`、`unit-probe-readable`.
- 修前紅: 規則 1～6 對改前之 `src` 為 80 案;規則 7 對只有規則 1～6 之 `src` 為 30 案.
- 已知限制: 只有大小寫不同之名稱(`k`、`K`)於 Windows 等不分大小寫之檔案系統為同一資料夾;單看一個名稱無從判定,不檢,README 載明.
