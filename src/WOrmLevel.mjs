import { isDeepStrictEqual } from 'util'
import { Level } from 'level'
import { Query } from 'mingo'
import size from 'lodash-es/size.js'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import map from 'lodash-es/map.js'
import filter from 'lodash-es/filter.js'
import cloneDeep from 'lodash-es/cloneDeep.js'
import isestr from 'wsemi/src/isestr.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import evem from 'wsemi/src/evem.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import genIDSeq from 'wsemi/src/genIDSeq.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import waitFun from 'wsemi/src/waitFun.mjs'
import cvOrmFind from 'wsemi/src/cvOrmFind.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import chkOrmData from 'wsemi/src/chkOrmData.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import getStoragePaths from './getStoragePaths.mjs'
import copyRows, { chkRows } from './copyRows.mjs'
import hasRows, { isRow } from './hasRows.mjs'
import dropUndefined from './dropUndefined.mjs'
import isSameJson from './isSameJson.mjs'
import chkBigInt from './chkBigInt.mjs'
import toJsonRow from './toJsonRow.mjs'
import toAbsPath from './toAbsPath.mjs'
import { chkOpt, getLoc } from './chkStoreOpt.mjs'


/**
 * 操作資料庫(Level)
 *
 * 回傳物件為EventEmitter，除各操作函數外另發出change與error兩事件，供呼叫端於單一處集中觀察資料異動與失敗。
 * 事件僅為附加通知，其所送出之資訊皆另有正規管道(操作結果經resolve、整批性錯誤經reject、逐筆失敗經該筆之err欄位)，
 * 故不監聽亦能取得完整資訊，且監聽與否不改變任何操作之回傳值。
 *
 * change事件，參數為(mode, data, res)，於操作整批成功後發出(含0筆異動，如主鍵全數已存在、未命中、內容相同；實際筆數看res)：
 * mode為操作別字串，可為'insert'、'insertBulk'、'save'、'del'、'delAll'；save內若逐筆走自動插入則該筆另發出mode為'insert'之事件。
 * data為本次操作之輸入數據，delAll固定為null。
 * res為本次操作之回傳結果之複本，改寫之不影響回傳值。
 * 逐筆函數以整批為單位發出一次而不逐筆發出，select與selectByPk不發出本事件；無數據(如[])而回空結果者亦不發出。
 *
 * error事件，參數為(mode, data, err)，於操作發生錯誤時發出：
 * mode為操作別字串，可為'select'、'selectByPk'、'insert'、'insertBulk'、'save'、'del'、'delAll'。
 * data為本次操作之輸入數據，無輸入數據者為null。
 * err為錯誤訊息字串，內容與正規管道所送出者一致。
 * 整批性錯誤於reject之前發出；逐筆失敗於該筆結果定案後發出，每筆一次。
 * insert、insertBulk、save與del因呼叫端給的值不可讀(讀取即拋錯，如已撤銷之Proxy、陷阱或存取器拋錯、複製階段之巢狀不可讀值、原型為null之Date使複製拋錯)導致之失敗亦屬整批性錯誤，同樣於reject之前恰發出一次、不發出change事件、資料庫不變；
 * 此類拒絕發生於入口階段(讀取option或data、複製data)，data固定為null(不把不可讀之值交給訂閱函數)，err為固定詞彙invalid <名稱>: must be a readable value(不含拋出者之原訊息與值，詳見下方呼叫端給的值之可讀性)；
 * 其餘整批性錯誤(如主鍵衝突、Date範圍外、主鍵檢核不合格)data為本次操作之數據複本，err中後端或使用端回呼拋出之外來值依下列診斷規則處置。
 *
 * 每個訂閱函數皆會被呼叫；訂閱函數同步拋錯，或其回傳之Promise被拒絕者，各輸出一則診斷(見下述診斷輸出與遮罩)，不影響本次操作之結果，亦不影響其餘訂閱函數。
 *
 * 註: 逐筆失敗時整批仍resolve，故收到本事件不表示該次呼叫失敗；正常結果(如查無數據、主鍵未命中、全數已存在)不發出本事件。
 *
 * 註: 本套件之主鍵欄位固定為id，尚未支援指定其他欄位為主鍵。
 * 註: level無條件寫入、無比較並交換亦無交易，故insert之[檢查主鍵不存在與寫入]與save之[查找主鍵與更新或插入]，
 * 其原子性由本套件之序列化佇列提供；而LevelDB對資料庫目錄為OS層之獨佔鎖，
 * 同一目錄無從由第二個實例或第二個行程開啟，故行程內序列化即等同全域互斥，詳見README之併發保證宣告。
 * 註: 因獨佔鎖之故，用畢須以close()釋放，否則同目錄無法再被開啟。
 * 註: 開啟失敗(如目錄已被佔用)之實例，各操作皆reject，其Error之code為LEVEL_DATABASE_NOT_OPEN；各操作等待開啟至多10秒，逾時者reject，訊息為client is not opened within 10 seconds，該次操作不執行，開啟完成後可再呼叫。
 * 註: 數據以JSON存值，Date存入後為ISO字串；insert、insertBulk與save寫入之Date年份須介於0000-9999，範圍外(如new Date(8.64e15))整批reject，詳見各函數與README。
 *
 * 字串良構(w-orm系列規則，wsemi之chkOrmStr與chkOrmData): level之鍵經UTF-8編碼，孤立代理字元(String.prototype.isWellFormed()為false)被改寫為U+FFFD，
 * 使不同主鍵落到同一個鍵而覆蓋、誤刪、誤命中他筆；值為JSON雖可保真，全系列仍一律拒收。於任何讀取與寫入之前拒收：
 * 1. 主鍵(id)不得含孤立代理字元與NUL，不隨autoGenPk改變；
 * 2. 寫入資料(insert、insertBulk、save)之字串值與鍵名(含巢狀物件、陣列元素、Map與Set之項目、Error與RegExp之文字)不得含孤立代理字元，值與鍵名之NUL不拒；
 * 3. opt.url、opt.db、opt.cl含孤立代理字元者於建構時throw，訊息為invalid opt.<名>: string contains lone surrogate。
 * 處置與無效主鍵同形：insert與insertBulk整批reject而不寫入任何一筆(error事件先於reject)，save與del該筆ok為0並附err(同批其他筆照常)，selectByPk回null；
 * 訊息為固定詞彙而不回顯值：invalid id: 原因 at [data[k].id]、invalid data: 原因 at [data[k].路徑](k為批次索引，單一物件為0；不合格之鍵名以<invalid key>標示)，
 * 原因為string contains lone surrogate、string contains NUL(僅主鍵)、not a string或string is empty(del之id未給、非字串或空字串)。
 * U+FFFD本身與成對代理(emoji等)為良構，照常接受。既有資料不遷移，檢出與清除法見README。
 *
 * 決定儲存位置之設定(w-orm系列規則): opt.url、opt.db、opt.cl給了而不是有內容之字串(數字、布林、物件、空字串等)者，建構時同步throw，訊息為invalid opt.<名>: must be a non-empty string；
 * opt本身給了而不是物件(字串、數字、函數、陣列、Map等)者為invalid opt: must be an object。皆先於建立任何檔案與資料夾，訊息不含輸入值，不改用預設(否則資料寫進沒有人指定之位置而沒有提示)。
 * undefined與null為未給，取預設；只有空白之字串照收；類別實例、無原型物件等照收，繼承而來之鍵亦讀取。
 * 三者之任一段(以/與\分段)以點結尾者(如'k.'、'a./b')為invalid opt.<名>: must not end with a dot，段落為.或..者照收：Windows去除結尾之點，'k'與'k.'落到同一資料夾而兩個資料表寫在一起，全平台一律拒絕。
 * opt.url為相對路徑者，以建構當時之工作目錄為準，其後切換工作目錄不影響本實例。
 *
 * 主鍵(id)之未帶與給了(w-orm系列規則，帳本R-PKGIVEN-01)：只有id為undefined、null、空字串(含鍵不存在)視為未帶，autoGenPk為true時自動產生，
 * 為false時整批reject(save亦然，不降為逐筆)，訊息為can not <入口> by data[k] without valid id when autoGenPk is false；其餘一律視為給了，
 * 給了而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值亦不替換為新產生之主鍵(主鍵為資料之身分，給了錯值卻換成新主鍵寫入，事後無從對應)，
 * 依各入口既有之失敗通道拒絕，通道不隨autoGenPk改變，訊息為固定詞彙invalid id: not a string at [data[k].id](不回顯值)：
 * insert與insertBulk整批reject(error事件於reject之前恰一次、不發change、資料庫不變)，save與del該筆ok為0並附err，selectByPk回null。
 *
 * 主鍵只認自有可列舉之資料屬性(w-orm系列規則，帳本R-PKOWN-01)：列之id為繼承(原型鏈上，如Object.create({ id })或類別實例原型上之getter與資料屬性，不論值為字串、數字或物件)
 * 或自有不可列舉者，視為未帶(同undefined、null、空字串)：autoGenPk為true時補新主鍵(以Object.defineProperty定義為自有可列舉之資料屬性，不經賦值，原型上之setter不被執行、凍結之原型不致拋錯)，
 * 為false時依上述未帶之整批reject；del視為未給主鍵(該筆ok為0，訊息invalid id: not a string at [data[k].id])。繼承值不被當成主鍵，故不再有「以繼承值為鍵寫入無id欄之列」，
 * 亦不再有與庫內同值之既有列衝突(insert跳過、insertBulk整批reject、save覆寫、del刪除)。先以既有路徑取值，值為未帶者短路，只有值為給了才查描述子(不呼叫getter、不多讀有效輸入)；
 * 繼承之存取器id不讀取，視為未帶。selectByPk收純量pk，不適用；非主鍵欄之繼承欄位之處置不變。
 *
 * 輸入之列與未給之欄(w-orm系列規則):
 * 1. 陣列之每個元素各為一列：同一物件於一批內出現多次而未帶id者([row, row])各自補id而為多列，呼叫端之物件不被改寫；
 * 2. insert、insertBulk、save之值為undefined之欄視為未給：不存入該鍵(含巢狀物件內之鍵)，陣列內之undefined元素存為null；save既有之列保留庫內之值且不計為變更，須清空者給null；
 * 3. [{}]為一列沒有主鍵之資料：insert、insertBulk、save補id後寫入(autoGenPk為false者整批reject)，del該筆ok為0；[]、{}、[null]等無數據者回空結果，惟insert與save之option不可讀者仍整批reject；
 * 4. save同批內id相同者依輸入次序套用，以最後一筆為準；
 * 5. save更新既有之列時，有給之欄以新值整個取代，不分純量、陣列、物件，不往內合併；只要改物件欄之部分鍵者，先讀出再整欄寫回；存入後之內容與庫內相同者不寫入，nModified為0；
 * 6. 是否為陣列只看Array.isArray；帶自訂型別標籤(Symbol.toStringTag)而有欄位之物件為一列，只存入其自有欄位；
 * 7. insert、insertBulk、save之整批中有不是物件之元素(null、數字、字串、陣列、函數，及Date、Map、Blob、URL等內建型別與其子類別之實例，不論有無欄位)者，先於任何讀取與寫入整批reject，訊息為invalid data[<索引>]: must be an object，不隨autoGenPk改變；del之此類元素為該筆ok為0；
 * 8. 只存入自有可列舉之欄位，繼承而來之存取器不讀取；複本(含error與change事件之data)上，繼承之可列舉存取器與名為id、toJSON之存取器讀得undefined或其上層之資料屬性；
 * 9. insert、insertBulk、save之資料含JSON不能存入之BigInt者，不論是否需要寫入，一律整批reject(save中已判為該筆失敗者不計；帶toJSON之列依實際存入者判定：新增時為其輸出，save更新既有之列時為其自有欄位；同批之後筆以同一主鍵取代者亦同)；內容不能讀取之位元組值(緩衝區已分離，或縮小至容不下該值)視為不可讀而整批reject；
 * 10. 帶toJSON函數之列存入其輸出，該輸出須保有同一id，否則拒絕，訊息為can not <入口> by data[k] whose toJSON does not keep the id；insert與insertBulk整批reject，save該筆ok為0並附err。
 *
 * 輸入之複製時點(w-orm系列規則，帳本R-ORMSTR-01規則5)：insert、insertBulk、save、del之data與option，以及select、delAll之find，皆於呼叫當下(回傳Promise之前)讀取並複製，
 * 呼叫返回後改動所給之物件(含Buffer之內容)不影響該次操作，排隊中之每次呼叫各持有一份複本；資料與選項不可讀者之拒絕仍於輪到時回報，條件不合者則於呼叫當下即拒絕。欄位值為Error、URL與帶自訂型別標籤(Symbol.toStringTag)之物件者不複製而沿用原物件，其內容於呼叫後改動者仍會寫入。
 *
 * 呼叫端給的值之可讀性(w-orm系列規則，帳本R-PROBE-01，用wsemi之chkReadable)：呼叫端給的資料(data)、選項(opt.url、opt.db、opt.cl、opt.useCache、opt.autoGenPk、option.returnList、option.autoInsert)、
 * 與selectByPk之pk，若為讀取即拋錯之值(已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯者、單元素陣列之[0]存取器拋錯者等)，
 * 走各入口既有之失敗通道(寫入入口與selectByPk為error事件恰一次後reject、資料庫不變，建構為同步throw)，訊息為固定詞彙invalid <名稱>: must be a readable value，
 * 不含拋出者之原訊息與值，亦不轉出呼叫端物件(存取器、Proxy陷阱、巢狀值)拋出之文字；可讀而型別不符者行為不變(輸入無效早退、查無數據、選項採忽略；opt本身與opt.url、opt.db、opt.cl則拒絕，見上述決定儲存位置之設定)。名稱依拒絕之處：
 * 1. 選項容器本身不可讀(opt或option為已撤銷之Proxy、get陷阱或Symbol.toStringTag拋錯者，讀其成員即拋錯)：invalid opt(建構)、invalid option(insert與save之option)；
 * 2. 容器可讀而其成員之讀取拋錯(拋錯之存取器，或僅對該鍵拋錯之get陷阱)：invalid opt.<名>(建構)、invalid option.returnList、invalid option.autoInsert；opt.<名>、option.returnList與option.autoInsert之值本身不可讀者名稱同；
 * 3. 資料不可讀(含複製階段之巢狀不可讀值：資料內之id、列之成員、陣列其後之元素、各欄為已撤銷之Proxy或拋錯之存取器、原型為null之Date、內容不能讀取之位元組值、過深之巢狀等；
 *    複製與良構檢核讀取複本時拋錯者不分頂層與巢狀一律同詞彙)：invalid data；
 * 4. selectByPk之pk不可讀：invalid pk(可讀而非字串者回null)。
 * 入口階段之拒絕(上列1~3)，error事件之data為null；opt.logDetail與opt.funLog由wsemi之getDiag處置(診斷出口永不失敗，不經上述)。
 * 已關閉(close後)之實例於入口先拒絕，error事件之data為呼叫端傳入之原值，惟其型別標籤不可讀者為null。
 *
 * 診斷輸出與遮罩(w-orm系列規則，選項名稱與語意同w-serv-orm；遮罩、摘要與出口皆用wsemi之共用實作getDiag，規則見wsemi之getDiag說明與規格〈診斷輸出與遮罩〉)：
 * 本套件唯一會自行輸出之情形，是change或error事件之訂閱函數拋錯，或其回傳之Promise被拒絕時(不影響本次操作之回傳與事件發出)，所有輸出皆經單一出口(wsemi之getDiag)，其餘情形不輸出：
 * 1. 預設只輸出固定標籤與不含個資之摘要，如console.log('change handler threw', { mode: 'insert', errType: 'Error' })與console.log('error handler threw', { mode, errType, errCode })，
 * 標籤為change handler threw或error handler threw，mode為操作別，errType為拋出值之型別(string、number、object等)或錯誤類別名稱，
 * errCode僅在拋出值之自有資料屬性code為wsemi明列之機器代碼(libuv系統錯誤名稱、Node常見代碼、abstract-level與classic-level之LEVEL_xxx)時列出；
 * 不含資料值、主鍵、使用者識別、錯誤訊息、堆疊與路徑，亦不執行拋出值上之存取器。
 * 2. opt.logDetail為true時，改輸出console.log(標籤, 細節)，細節為訂閱函數拋出值之遮罩拷貝(含錯誤訊息與堆疊)，供除錯。
 * 3. opt.funLog為函數時，診斷輸出只交給它而不寫console，呼叫為funLog(label, safe, detail)：label為上述標籤，safe為上述摘要，detail為訂閱函數拋出值之遮罩拷貝(含錯誤訊息，供使用端自行遮罩或轉送；拷貝不改動原物件，原地修改它不影響操作之回傳與事件參數)；
 * 與logDetail並給時以funLog為準。funLog拋錯被吞下，回傳之原生Promise被reject時標記為已處理(一般thenable之then不被呼叫)，皆不影響操作。
 * 4. opt.logDetail與opt.funLog於建構時取固定快照；型別錯誤(logDetail非布林true、funLog非函數)者忽略並用預設，不throw(同useCache、autoGenPk)；讀取該選項拋錯者亦同。
 * 5. 資料庫位置(opt.url、opt.db、opt.cl組成之儲存位址，及其絕對路徑與正反斜線形式)視同連線字串：預設輸出不含細節，logDetail與funLog之細節中出現者(如後端I/O錯誤訊息經訂閱函數轉拋)以***取代，屬性值、屬性鍵與Symbol描述皆然；本套件無帳密選項。
 * 遮罩拷貝複製純物件、類別實例、陣列、Error、Map與Set等為內建原型之副本(不呼叫存取器與建構子)，函數、Proxy、二進位資料等以標記字串代替，過深或過大者以[Truncated]代替，細節見wsemi之maskDiagCopy。
 * 6. 對外錯誤值不含憑證：整批reject之值、error事件之錯誤與訊息引數、逐筆結果之err欄位，凡為外來值(後端、使用端存取器或回呼拋出者)，含憑證(連線網址之帳密、password=或token=類鍵值對、Bearer權杖等)時以***取代，不含憑證者原物件交出(身分不變)，細節見wsemi之maskDiagErr；
 * 只遮憑證，不遮儲存路徑與單獨帳號(對外錯誤值之路徑屬回傳契約，如err.path)；本套件自身以固定詞彙組成之訊息(如can not insertBulk by existed id[...]、invalid data: ...)不經遮罩。
 * 註: 診斷輸出自身拋錯被吞下，不使操作拋錯(取細節拋錯時細節改為(unprintable)；console.log每次恰呼叫一次，其本身拋錯即放棄，不再補寫)；各操作之resolve與reject內容、事件參數與發出時機不受任何診斷選項影響。
 * 註: 各操作reject、逐筆err欄位與error事件內之固定詞彙訊息文字(如can not insertBulk by existed id[...])屬回傳契約，不在診斷輸出之範圍，訂閱函數自行轉拋時該文字會出現在其拋出值中(位址名稱於logDetail與funLog之細節遮罩)。
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，預設{}；給了而不是物件者建構時throw，讀取即拋錯者(opt本身不可讀，或成員為拋錯之存取器)建構時同步throw(invalid opt: must be a readable value、invalid opt.<名>: must be a readable value)
 * @param {String} [opt.url='./_db'] 輸入資料庫用資料夾字串，預設'./_db'；給了而不是有內容之字串，含孤立代理字元，或任一段以點結尾者，建構時throw，不改用預設
 * @param {String} [opt.db='worm'] 輸入使用資料庫名稱字串，預設'worm'；給了而不是有內容之字串，含孤立代理字元，或任一段以點結尾者，建構時throw
 * @param {String} [opt.cl='test'] 輸入使用資料表名稱字串，預設'test'；給了而不是有內容之字串，含孤立代理字元，或任一段以點結尾者，建構時throw
 * @param {Boolean} [opt.useCache=false] 輸入是否使用select快取，預設false；本實例之寫入使快取失效，而同一資料夾無從由另一實例或另一行程開啟(見上述獨佔鎖)，故快取恆為現行內容
 * @param {Boolean} [opt.autoGenPk=true] 輸入insert、insertBulk與save於數據未帶有效主鍵(本套件為id欄位)時是否自動產生主鍵值，預設true；給false代表主鍵改由呼叫端自備，套件不產生亦不檢查其唯一性，未帶主鍵(id為undefined、null、空字串、鍵不存在，或id為繼承而非自有可列舉之屬性)者將reject；給了而非字串者不論此選項皆拒絕(見上述主鍵之未帶與給了、主鍵只認自有可列舉之資料屬性)
 * @param {Boolean} [opt.logDetail=false] 輸入診斷輸出是否改為含錯誤原文之遮罩後細節，預設false(只輸出標籤與不含個資之摘要)，見上述診斷輸出
 * @param {Function} [opt.funLog] 輸入使用端提供之紀錄函式(label, safe, detail)，預設無；給予時診斷輸出只交給它而不寫console，見上述診斷輸出
 * @returns {Object} 回傳操作資料庫物件，各事件功能詳見說明
 */
function WOrmLevel(opt = {}) {

    //_cache
    let _cache = null

    //chkOptReadable, opt.useCache與opt.autoGenPk之值為呼叫端給的值: wsemi 1.9.69起判斷函數對讀取即拋錯之值不拋錯而回false, 故判斷為假(非預期型別)時以wsemi之chkReadable分辨
    //「不可讀」與「可讀而型別不符」(帳本R-PROBE-01): 不可讀者(已撤銷之Proxy、Symbol.toStringTag拋錯者)於建構時同步throw固定詞彙(不含原例外文字), 可讀而型別不符者仍採忽略(本套件慣例)
    let chkOptReadable = (name, v) => {
        if (chkReadable(v) !== '') {
            throw new Error(`invalid opt.${name}: must be a readable value`)
        }
    }

    //getOptVal, 取opt之成員值(帳本R-PROBE-01; w-orm系列對齊口徑A1、A2), 讀取拋錯者一律轉固定詞彙(不轉出拋出者之文字), 建構時同步throw:
    //opt本身不可讀(已撤銷之Proxy、get陷阱或Symbol.toStringTag拋錯者, 以chkReadable判定)為invalid opt: must be a readable value;
    //容器可讀而該成員為拋錯之存取器(或僅對該鍵拋錯之get陷阱, chkReadable不呼叫存取器)為invalid opt.<名>: must be a readable value
    //註: opt.logDetail與opt.funLog由wsemi之getDiag自行讀取處置(診斷出口永不失敗), 不經本函數
    let getOptVal = (name) => {
        try {
            return get(opt, name)
        }
        catch (err) {
            if (chkReadable(opt) !== '') {
                throw new Error('invalid opt: must be a readable value')
            }
            throw new Error(`invalid opt.${name}: must be a readable value`)
        }
    }

    //chkOpt, 先於讀取任何鍵(帳本R-STOREOPT-01)
    chkOpt(opt)

    //url
    let url = getLoc('url', getOptVal('url'), './_db')

    //db
    let db = getLoc('db', getOptVal('db'), 'worm')

    //cl
    let cl = getLoc('cl', getOptVal('cl'), 'test')

    //storage, 儲存位址之絕對路徑, 於檢核之後即定案(帳本R-STOREOPT-01規則8): 後端於建構返回之後才建立資料夾與開庫, 其間工作目錄可能改變
    let storage = toAbsPath(`${url}/${db}/${cl}`)

    //useCache
    let useCache = getOptVal('useCache')
    if (!isbol(useCache)) {
        chkOptReadable('useCache', useCache)
        useCache = false
    }

    //autoGenPk, 主鍵由誰產生為整個資料表之政策, 故為建構層設定, 不可於各寫入函數之option逐次覆寫,
    //否則同一資料表將混入兩種來源之主鍵而難以追溯
    let autoGenPk = getOptVal('autoGenPk')
    if (!isbol(autoGenPk)) {
        chkOptReadable('autoGenPk', autoGenPk)
        autoGenPk = true
    }

    //diag, 診斷輸出之單一出口(帳本R-DIAG-01, 規格〈診斷輸出與遮罩〉), 遮罩與摘要皆用wsemi之共用實作, src內不得直接呼叫console; 預設只輸出固定標籤與不含個資之摘要,
    //opt.logDetail為true還原細節(遮罩後), opt.funLog(label, safe, detail)給予時取代console收完整細節;
    //opt.logDetail與opt.funLog由getDiag自行讀取並於此取固定快照, 型別錯誤者忽略並用預設(同useCache、autoGenPk), 其後各路徑不再讀取使用端的opt;
    //本套件無連線憑證, 秘密只有儲存路徑(url、db、cl組成之儲存位址及其絕對路徑): 診斷輸出(logDetail與funLog之細節)中出現者以***遮罩, 對外錯誤值不遮(Q3, 見outErr);
    //codes: 後端(abstract-level、classic-level)之錯誤代碼集合; safeKeys: 本套件之safe只用mode
    let diag = getDiag(opt, {
        secrets: getDiagSecrets({ paths: [...getStoragePaths(url, db, cl), storage] }),
        codes: ['level'],
        safeKeys: ['mode'],
    })

    //own, 本套件自身以固定詞彙組成之錯誤(mkOwnErr建立): 不經diag.err/diag.mask(固定字串挖空可反推秘密, 規格D3);
    //其餘(後端、驅動、使用端存取器與回呼拋出者)一律視為外來值, 於catch站點交出前經outErr/outMsg
    let own = new WeakSet()
    let mkOwnErr = (msg) => {
        let e = new Error(msg)
        own.add(e)
        return e
    }

    //inErrs與mkInErr, 呼叫端給的值不可讀之拒絕(w-orm系列對齊口徑A1~A4, 帳本R-PROBE-01): 固定詞彙invalid <名稱>: must be a readable value(不含拋出者之原文字與值),
    //同為本套件自身之錯誤(own); 另記入inErrs, 令各寫入入口之catch辨識後將error事件之data改傳null(不把不可讀之值或含其之複本交給訂閱函數, A4)
    let inErrs = new WeakSet()
    let mkInErr = (name) => {
        let e = mkOwnErr(`invalid ${name}: must be a readable value`)
        inErrs.add(e)
        return e
    }

    //getOpt, 取呼叫端給的option之成員值(A1、A2): 讀取拋錯者一律轉固定詞彙, option本身不可讀(以chkReadable判定)為invalid option: must be a readable value,
    //容器可讀而該成員為拋錯之存取器為invalid option.<鍵>: must be a readable value; def為值為undefined時之預設(同lodash get)
    let getOpt = (option, key, def) => {
        try {
            return get(option, key, def)
        }
        catch (err) {
            if (chkReadable(option) !== '') {
                throw mkInErr('option')
            }
            throw mkInErr(`option.${key}`)
        }
    }

    //getOptBol, 取option之布林成員: 非布林(含未給)依def; 值不可讀者(已撤銷之Proxy等; wsemi 1.9.69起isbol對其回false)拋固定詞彙而不改用def(帳本R-PROBE-01)
    let getOptBol = (option, key, def) => {
        let v = getOpt(option, key)
        if (isbol(v)) {
            return v
        }
        if (chkReadable(v) !== '') {
            throw mkInErr(`option.${key}`)
        }
        return def
    }

    //copyData, 複製呼叫端給的data, 回傳各列之陣列(見copyRows, 帳本R-ROWUNIT-01、R-OWNDATA-01; A3): 複製階段拋錯者(巢狀不可讀值如已撤銷之Proxy或拋錯之存取器、陷阱拋錯、原型為null之Date、內容不能讀取之位元組值、過深之巢狀等)
    //一律轉固定詞彙invalid data: must be a readable value, 走與頂層不可讀相同之通道(複製處之catch不分辨頂層與巢狀、亦不轉出拋出者之文字)
    let copyData = (data) => {
        try {
            return copyRows(data)
        }
        catch (err) {
            throw mkInErr('data')
        }
    }

    //guardRead, 執行會讀取複本之處理(不複製之值如Error, 其原型上之存取器仍會執行呼叫端之程式): 本套件自身之錯誤(own)原樣拋出,
    //其餘(存取器、陷阱拋出者)轉固定詞彙invalid data: must be a readable value(A2、A3)
    let guardRead = (fn) => {
        try {
            return fn()
        }
        catch (err) {
            if (own.has(err)) {
                throw err
            }
            throw mkInErr('data')
        }
    }

    //outErr, 對外錯誤值(reject、error事件之錯誤引數): 外來值經diag.err(無憑證者原物件交出, 身分不變), 固定詞彙之錯誤原樣
    let outErr = (err) => {
        return own.has(err) ? err : diag.err(err)
    }

    //client, 建構期拋錯(後端)為外來值
    let client = null
    try {
        client = new Level(storage, { valueEncoding: 'json' })
    }
    catch (err) {
        throw diag.err(err)
    }

    //ee
    let ee = evem() //採eventemitter3, 其於'error'無監聽者時僅回傳false而不拋出, 故操作行為不因監聽者之有無而改變

    //gqueue, 本實例之序列化佇列, 詳見下方serialize說明
    let gqueue = Promise.resolve()

    /**
     * 序列化本實例之操作
     *
     * level無條件寫入、無比較並交換亦無交易，故insert之[檢查主鍵不存在與寫入]與save之[查找主鍵與更新或插入]，
     * 其原子性只能由序列化達成。採Promise鏈而非[布林旗標配合輪詢等待]，係因後者之[檢查旗標]與[設定旗標]之間隔有await，
     * 並非原子之test-and-set，多個等候者之輪詢若落在同一批timer觸發即會同時進入臨界區；
     * 且輪詢函數逾時後為resolve而非reject，等滿即照樣放行。Promise鏈為嚴格FIFO且無逾時放行，由結構保證互斥。
     * select亦納入序列化，令其不致與寫入之批次替換交錯。
     *
     * 註: 佇列掛於實例層即足夠。LevelDB對資料庫目錄為OS層之獨佔鎖，同一目錄無從由第二個實例或第二個行程開啟
     * (實測後開者一律以LEVEL_DATABASE_NOT_OPEN失敗)，故本佇列所涵蓋者即為該目錄之全部操作。
     */
    let serialize = (fn) => {

        //pmPrev, 恆為已攔截錯誤之Promise, 故前一次操作失敗不會中斷佇列
        let pmPrev = gqueue

        //pm
        let pm = pmPrev.then(() => {
            return fn()
        })

        //update, 存入已攔截錯誤者, 避免本次reject成為unhandled
        gqueue = pm.catch(() => {})

        return pm
    }

    //waitOpen, 等待client開啟, 因get、getMany、iterator、batch於client未開啟時會拋錯
    //closed為終態: 開啟失敗(如目錄被其他行程鎖住)之client不會自行回到open, 續等必然逾時,
    //故等待條件納入終態並於等待後複檢, 令開啟失敗者於數百毫秒內失敗而非空轉至逾時; 其code同後端對未開啟之資料庫所給者(帳本R-OPEN-01)
    //等待以10秒為限, 逾時者以固定訊息拒絕而不執行該次操作
    let waitOpen = async () => {
        try {
            await waitFun(() => {
                return client.status === 'open' || client.status === 'closed'
            }, { attemptNum: 50, timeInterval: 200 })
        }
        catch (err) {
            throw mkOwnErr('client is not opened within 10 seconds')
        }
        if (client.status !== 'open') {
            throw Object.assign(mkOwnErr('client is closed, instance can not be used after close() or failed to open'), { code: 'LEVEL_DATABASE_NOT_OPEN' })
        }
    }

    //procClosed, 各函數入口之終態守門: close()後再操作屬整批性錯誤, 立即reject令誤用當場可見
    //不可靜默回正常空值(如null或未命中), 否則[已關閉]與[查無資料]同形,
    //去重類呼叫端將把每筆判為未存在而fail-open, 整批重送下游昂貴動作
    //error事件之data: 呼叫端給的值不可讀(chkReadable不呼叫存取器, 只讀型別標籤, 不拋錯)者傳null, 不把不可讀之值交給訂閱函數(A4); 可讀者仍為呼叫端傳入之原值
    let procClosed = (mode, data) => {
        let msg = `can not ${mode} by closed client, instance can not be used after close()`
        emitError(mode, chkReadable(data) === '' ? data : null, msg)
        return Promise.reject(new Error(msg))
    }

    //isClosed, 是否已呼叫close(): 於呼叫當下即成立(帳本R-CLOSE-01), 不看client.status: 後端之關閉排於佇列中, 輪到前status仍為open;
    //開啟失敗者不屬之, 由waitOpen以帶code之錯誤拒絕(帳本R-OPEN-01)
    let closed = false
    let isClosed = () => {
        return closed
    }

    //reIsoDate, 西元0000-9999年之toISOString()恆為24字元YYYY-MM-DDTHH:mm:ss.sssZ, 字典序即時間序;
    //年份<0或>9999者帶-yyyyyy-/+yyyyyy-前綴(27字元), 且'+'<'-'<數字, 字典序與時間序顛倒, 故不符此形者視為範圍外
    let reIsoDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

    //pathKey, 路徑段(欄名或運算子名,皆已通過cvOrmFind之文法): 過長者截短, 規則同cvOrmFind之訊息(單鍵>30字元取前30加...,
    //截斷處切開代理對而成孤立之高代理碼元者, cvOrmFind以?取代)
    let pathKey = (k) => {
        if (k.length <= 30) {
            return k
        }
        let t = k.slice(0, 30)
        let c = t.charCodeAt(29)
        if (c >= 0xD800 && c <= 0xDBFF) {
            t = `${t.slice(0, 29)}?`
        }
        return `${t}...`
    }

    //pathStr, 路徑字串化: 全路徑>120字元取...加末100字元, 規則同cvOrmFind之訊息; 切點為成對代理之低位者往後移一碼元, 使訊息維持良構
    let pathStr = (s) => {
        if (s.length <= 120) {
            return s
        }
        let from = s.length - 100
        let c = s.charCodeAt(from)
        if (c >= 0xDC00 && c <= 0xDFFF) {
            from++
        }
        return `...${s.slice(from)}`
    }

    //reIdent, 數據之鍵為一般識別字者於路徑以.鍵表示, 其餘以括號法表示
    let reIdent = /^[\p{L}_$][\p{L}\p{M}\p{N}_$]*$/u

    //pathSeg, 數據之鍵於路徑之表示: 數據之鍵不受條件白名單之欄名文法約束(可含空白,點,括號,引號,換行,孤立代理碼元),
    //故非一般識別字者以JSON字串括號法表示, 過長者依pathKey截短
    let pathSeg = (k) => {
        let t = pathKey(k)
        return reIdent.test(k) ? `.${t}` : `[${JSON.stringify(t)}]`
    }

    //isDateNode, 是否為JSON序列化時會經toJSON轉為日期字串之Date: 須有可呼叫之toJSON(此判斷同時避免對每個物件節點都以拋錯探測內部槽),
    //且以Date.prototype.getTime證明內部槽為Date(不受Symbol.toStringTag、instanceof、被覆寫之getTime影響, 跨realm之Date亦可)
    let isDateNode = (v) => {
        if (typeof v.toJSON !== 'function') {
            return false
        }
        try {
            Date.prototype.getTime.call(v)
            return true
        }
        catch (err) {
            return false
        }
    }

    //chkDataDate, 寫入前之Date範圍檢核(帳本R-DATE-01), 供insert、insertBulk與save於cloneDeep之後(即檢核實際寫入之複本)、waitOpen之前呼叫:
    //走訪數據複本任何深度之Date, 以JSON.stringify(即寫入時之序列化, 檢查之值即使用之值)判定, 序列化為字串者須為reIsoDate之形(年份0000-9999),
    //範圍外(年份<0或>9999)者fail-closed: 拋出invalid data(由呼叫端既有catch走emitError後reject, 整批不寫入), 不回顯值;
    //無效Date序列化為null故不檢(既有處置不變); 已是字串者、非Date之toJSON物件(含Buffer)與Map/Set內之Date不檢, 其餘ArrayBuffer視圖(無toJSON者, 序列化時其自有屬性照常輸出)依一般物件走訪;
    //ks為由根起之鍵序列(陣列索引記number, 物件之鍵記string, 僅於拋出時才組成路徑), seen為已走訪物件集合(進入時加入、不移除):
    //循環參照遇回邊即略過(仍由寫入時之JSON序列化報錯), 共用參照(菱形圖)亦只走訪一次, 時間為O(節點+邊)
    let chkDataDate = (v, ks = [], seen = new WeakSet()) => {
        if (v === null || typeof v !== 'object' || seen.has(v)) {
            return
        }
        if (ArrayBuffer.isView(v) && typeof v.toJSON === 'function') {

            //Buffer: JSON序列化取其toJSON之輸出({type,data}), 不含自有屬性, 不走訪(避免逐位元組走訪)
            return
        }
        if (isDateNode(v)) {
            let s = JSON.stringify(v)
            if (typeof s === 'string' && s.charAt(0) === '"' && !reIsoDate.test(s.slice(1, -1))) {
                let p = `data${ks.map((k) => (typeof k === 'number' ? `[${k}]` : pathSeg(k))).join('')}`
                throw mkOwnErr(`invalid data: Date year is out of range 0000-9999 at [${pathStr(p)}]`)
            }
            return
        }
        seen.add(v)
        if (Array.isArray(v)) {

            //陣列以索引走訪(JSON序列化亦逐索引, 空洞為null)
            for (let i = 0; i < v.length; i++) {
                ks.push(i)
                chkDataDate(v[i], ks, seen)
                ks.pop()
            }
        }
        else {
            for (let k of Object.keys(v)) {
                ks.push(k)
                chkDataDate(v[k], ks, seen)
                ks.pop()
            }
        }
    }

    //isoFind, 把cvOrmFind所回傳複本內之Date就地轉為ISO字串(轉譯層): 數據以JSON存值, Date於寫入時已成toISOString()之字串,
    //條件內之Date不轉則恆不命中; 複本僅含null原型物件、密集陣列、純量與有效Date(無共享參照、無環), 就地轉換不影響呼叫端之find
    //轉換所得之字串須為reIsoDate之形(檢查之值即使用之值), 範圍外(年份<0或>9999)者fail-closed: 拋出invalid find(帳本R-FIND-02), 不回顯值, p為路徑
    let isoFind = (v, p = 'find') => {
        if (v instanceof Date) {
            let s = v.toISOString()
            if (!reIsoDate.test(s)) {
                throw new Error(`invalid find: Date year is out of range 0000-9999 at [${pathStr(p)}]`)
            }
            return s
        }
        if (v !== null && typeof v === 'object') {

            //物件與陣列皆以Object.keys走訪(陣列為密集, 鍵即索引)
            let isArr = Array.isArray(v)
            for (let k of Object.keys(v)) {
                v[k] = isoFind(v[k], isArr ? `${p}[${k}]` : `${p}.${pathKey(k)}`)
            }
        }
        return v
    }

    //hasProtoName, 檢核後複本之欄名是否同於Object.prototype之成員(constructor、toString、valueOf、hasOwnProperty等):
    //此類欄名屬白名單內之合法欄名, 但mingo以屬性存取取值, 數據無此自有欄位時會取到繼承之成員(函數)而非缺欄,
    //使{constructor:null}無命中、{constructor:{$ne:null}}命中全部(delAll因而刪光); 欄名只會出現於複本之鍵(含$and/$or內之子條件)
    let hasProtoName = (fc) => {
        for (let k of Object.keys(fc)) {
            if (k === '$and' || k === '$or') {
                for (let sub of fc[k]) {
                    if (hasProtoName(sub)) {
                        return true
                    }
                }
            }
            else if (k in Object.prototype) {
                return true
            }
        }
        return false
    }

    //mkMatch, 依檢核後複本建立逐筆命中判定, select與delAll共用同一判定(系列最低要求①: select命中之數據即delAll刪除之數據);
    //欄名同於Object.prototype成員者, 改以null原型之淺複本(只含自有可列舉欄位)判定, 令其與一般不存在之欄位同為缺欄語意, 命中者仍回傳原數據
    let mkMatch = (fc) => {
        let q = new Query(fc)
        if (!hasProtoName(fc)) {
            return (v) => q.test(v)
        }
        return (v) => q.test(v !== null && typeof v === 'object' ? Object.assign(Object.create(null), v) : v)
    }

    //procFind, 條件之入口檢核(帳本R-FIND-01), 供select與delAll於serialize佇列之外、讀取之前呼叫(入口順序為closed→find檢核→讀取):
    //不合白名單者發出error事件(於reject之前)並回{err}, 由呼叫端reject, 不占用佇列; 合法者回{fc}為全新複本(null原型, 與呼叫端之find脫勾),
    //其後一律只用此複本; 複本無自有鍵(未給、undefined、{})為全部
    let procFind = (mode, find) => {
        try {
            return { fc: isoFind(cvOrmFind(find)) }
        }
        catch (err) {
            emitError(mode, null, err)
            return { err }
        }
    }

    //emitChange, 操作整批成功後發出(含0筆異動), 事件僅為附加通知不承擔回傳義務
    //經wsemi之evEmit派發(統一規格T10.1第3條): 每個訂閱函數皆會被呼叫, 其同步拋錯與回傳之Promise被拒絕者各經diag輸出一次, 不影響本次操作之結果
    //有訂閱者時傳入res之複本: res即回傳予呼叫端之物件, 訂閱者若改寫之將改變回傳結果(統一規格T10.1第4條)
    let emitChange = (mode, data, res) => {
        if (ee.listenerCount('change') > 0) {
            evEmit(ee, 'change', [mode, data, cloneDeep(res)], {
                funError: (err) => {
                    diag('change handler threw', { mode, ...diag.brief(err) }, () => err)
                },
            })
        }
    }

    //emitError, 操作發生錯誤時發出, 錯誤訊息一律轉為字串; 派發方式同emitChange
    //拋出之值本身可能無法轉為字串(如呼叫端之存取器拋出null原型物件, 或其message存取器拋錯), 此時以固定訊息取代, 令error事件仍恰發出一次(帳本R-WRITE-ERR-01), reject之值不變
    let emitError = (mode, data, err) => {
        let msg = 'unknown error'
        try {
            msg = getErrMsg(err)
        }
        catch (errMsg) {
            //無法轉為字串者沿用固定訊息
        }
        evEmit(ee, 'error', [mode, data, msg], {
            funError: (errEmit) => {
                diag('error handler threw', { mode, ...diag.brief(errEmit) }, () => errEmit)
            },
        })
    }

    //getErrMsg, 取錯誤訊息字串, 供逐筆結果之err欄位與error事件使用
    let getErrMsg = (err) => {
        let m = get(err, 'message')
        if (isestr(m)) {
            return m
        }
        return String(err)
    }

    //outMsg, 逐筆結果之err欄位(建立時即遮, 使change事件、error事件與回傳值同源): 外來值之訊息經diag.mask, 固定詞彙之錯誤原樣
    let outMsg = (err) => {
        let msg = getErrMsg(err)
        return own.has(err) ? msg : diag.mask(msg)
    }

    //chkDataReadable, 呼叫端給的data(判斷函數iseobj、isearr回false之分支內呼叫, 判斷為真者不呼叫, 不增加有效輸入之讀取): 以wsemi之chkReadable分辨「不可讀」與「輸入無效」(帳本R-PROBE-01),
    //不可讀者(已撤銷之Proxy、ownKeys等陷阱拋錯、Symbol.toStringTag拋錯、陣列length或元素拋錯)走該入口之原失敗通道(置於各Core之try內: error事件恰一次後reject, 資料庫不變), 訊息為固定詞彙(不含原例外文字);
    //可讀者回傳後照原行為(輸入無效之早退).
    //ownKeys: 自有鍵與原型鏈(iseobj之for...in之超集), 僅標籤為[object Object]者(iseobj之for...in唯此情形讀鍵; 其餘標籤如Buffer、TypedArray、Map、Date、陣列不列鍵,
    //否則大型二進位之無效輸入會配置與長度同量之鍵, 且標籤非Object之Proxy其ownKeys陷阱拋錯者由早退變為reject), elements first: 陣列length與[0](isearr之讀取);
    //chkReadable不呼叫存取器, 而hasRows於長度為1時會讀唯一元素, 並讀自訂標籤之物件之鍵, 其拋錯者須於此自讀(同hasRows之範圍), 於try內攔下改報固定詞彙
    let chkDataReadable = (data) => {
        if (chkReadable(data, { ownKeys: isobj(data), elements: 'first' }) !== '') {
            throw mkInErr('data')
        }
        try {
            isRow(Array.isArray(data) && data.length === 1 ? data[0] : data)
        }
        catch (err) {
            throw mkInErr('data')
        }
    }

    //copyIn, 判定並複製呼叫端給的data, 供四個寫入入口共用: 有列者回傳複本(copyData), 無數據者回傳null, 不可讀者拋固定詞彙;
    //判定為無列時才以chkDataReadable分辨「不可讀」與「輸入無效」(帳本R-PROBE-01; wsemi 1.9.69起iseobj、isearr對不可讀之值回false), 判定為有列者不探針(不增加讀取)
    let copyIn = (data) => {
        if (!hasRows(data)) {
            chkDataReadable(data)
            return null
        }
        return copyData(data)
    }

    //takeIn, 於呼叫當下同步執行fn以讀取選項並複製資料(統一規格T12, 帳本R-ORMSTR-01規則5), 其後之檢核與寫入皆只用所得, 呼叫返回後改動輸入者不影響本次操作;
    //回傳取用函數, 由各Core於try內呼叫: fn拋錯者此時才重拋, 仍輪到時才以既有通道回報(error事件恰一次後reject), 與先前各次操作之事件先後不變
    let takeIn = (fn) => {
        try {
            let r = fn()
            return () => r
        }
        catch (err) {
            return () => {
                throw err
            }
        }
    }

    //insertIn、saveIn、rowsIn, 各寫入入口之讀取, 讀取次序為insert先選項後資料、save先資料後選項; 於入口函數之外為之, 令排隊中之操作不持有呼叫端之原物件
    //option本身不可讀為invalid option: must be a readable value, 成員為拋錯之存取器或其值不可讀為invalid option.<鍵>: must be a readable value(getOptBol, A1、A2)
    let insertIn = (data, option) => takeIn(() => {
        let returnList = getOptBol(option, 'returnList', false)
        return { returnList, data: copyIn(data) }
    })
    let saveIn = (data, option) => takeIn(() => {
        data = copyIn(data)

        //autoInsert, 僅嚴格等於false者不插入, 其餘(未給、true與可讀之非布林值)一律用預設(帳本R-AUTOINS-01)
        let autoInsert = getOptBol(option, 'autoInsert', true)
        return { data, autoInsert }
    })
    let rowsIn = (data) => takeIn(() => copyIn(data))

    //isOwnPk, 列(已複製之複本)之id是否為自有可列舉之屬性(帳本R-PKOWN-01): 主鍵只認自有可列舉之資料屬性,
    //繼承(原型鏈上, 如Object.create({ id })或類別實例原型上之getter/資料屬性, 不論值為何)者視為未帶: 複製保留原型, 故get(v, 'id')會讀得原型上之資料屬性而判為已帶(存取器已由copyRows遮蔽),
    //但序列化(JSON之valueEncoding)只存自有可列舉屬性, 結果為以繼承值為鍵寫入無id欄之列(主鍵遺失), 或與資料庫內同值之既有列衝突(insert跳過、insertBulk reject、save覆寫、del刪除);
    //自有不可列舉者於複製時已不被複製(cloneDeep只取自有可列舉鍵), 故於複本上不會出現, 此處以propertyIsEnumerable兼判之;
    //只在需要分辨時才呼叫(先以既有路徑取值, 值為未帶者免查), 且propertyIsEnumerable只查該列自身之描述子, 不呼叫getter、不讀值
    let isOwnPk = (v) => {
        return Object.prototype.propertyIsEnumerable.call(v, 'id')
    }

    //getRowId, 取列之id, 供del使用: 不是物件之元素(帳本R-ROWSHAPE-01)為未給
    let getRowId = (v) => {
        return isRow(v) ? get(v, 'id') : undefined
    }

    //setPk, 於列(已複製之複本)補上主鍵值: 非自有可列舉者(缺此屬性、繼承者)以defineProperty定義自有可列舉之資料屬性, 遮蔽原型上之值,
    //不得以賦值(v.id = id): 原型上之id為唯讀(frozen)或僅有getter者, 嚴格模式下賦值會拋TypeError, 賦值亦會觸發原型上之setter(執行呼叫端之程式)而不產生自有屬性;
    //自有可列舉者(值為undefined、null、空字串)其鍵序不變
    let setPk = (v, id) => {
        Object.defineProperty(v, 'id', { value: id, writable: true, enumerable: true, configurable: true })
    }

    //assertRows, 整批之各元素須為物件, 供insert、insertBulk與save共用, 不合者拋出為整批性錯誤(帳本R-ROWSHAPE-01)
    let assertRows = (data) => {
        let msg = chkRows(data)
        if (msg !== null) {
            throw mkOwnErr(msg)
        }
    }

    //procPk,依autoGenPk處理各數據之主鍵, 供insert、insertBulk與save共用(帳本R-PKGIVEN-01、R-PKOWN-01)
    //未帶主鍵有二類: ①id為undefined、null或''(含鍵不存在); ②id非自有可列舉之屬性(繼承, 不論繼承值為何, 帳本R-PKOWN-01);
    //其餘皆為給了(自有可列舉): 給了而非字串者(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)不補值亦不替換,
    //原樣留給後續之主鍵檢核(getWellFormedMsg, 訊息invalid id: not a string at [data[k].id]), 因主鍵為資料之身分, 呼叫端給了錯值卻換成新id寫入, 事後無從對應;
    //判定一律以===比對, 不得改用isestr等語意可隨wsemi版本改變之判斷函數(wsemi 1.9.69起isestr不收String包裝物件, 原寫法即因此把包裝物件靜默換成新id)
    //未帶主鍵: autoGenPk為true時補值(setPk, 自有可列舉之資料屬性); 為false時不補值, 屬呼叫端未履行契約, 拋出為整批性錯誤(save亦然, 不降為逐筆),
    //且檢查於任何寫入之前完成, 故不會有部份筆數已寫入而整批失敗之情形
    //給了之主鍵之失敗通道不隨autoGenPk改變: insert與insertBulk整批reject, save該筆ok為0(皆於其後之良構檢核)
    //先以既有路徑取值(get(v, 'id')), 值為未帶者短路不查描述子; 補值不經賦值, 故不執行原型上之setter, 凍結之原型亦不致拋錯
    let procPk = (data, fnName) => {
        return map(data, function(v, k) {
            let id = get(v, 'id')
            if (id === undefined || id === null || id === '' || !isOwnPk(v)) {
                if (!autoGenPk) {
                    throw mkOwnErr(`can not ${fnName} by data[${k}] without valid id when autoGenPk is false`)
                }
                setPk(v, genIDSeq())
            }
            return v
        })
    }

    //chkPk, 主鍵之檢核, 回傳null(合格)或固定原因字串(不回顯值), 供寫入前(procWellFormed)、selectByPk與del共用:
    //空字串非有效主鍵(同isestr); 其餘依wsemi之chkOrmStr: 非字串、含NUL(主鍵併入NUL, 與find同標準)、含孤立代理字元
    //(level之鍵經UTF-8編碼, 孤立代理字元被改寫為U+FFFD而與他筆之主鍵為同一鍵, 使insert、save、del、selectByPk命中他筆)
    let chkPk = (id) => {
        if (id === '') {
            return 'string is empty'
        }
        return chkOrmStr(id)
    }

    //getWellFormedMsg, 檢核第k筆之主鍵與資料, 回傳null(合格)或錯誤訊息; 訊息為固定詞彙而不回顯值, 路徑含批次索引(單一物件呼叫之索引為data[0]),
    //與wsemi之cvOrmFind及案例表同詞彙:
    //  invalid id: <原因> at [data[<k>].id]
    //  invalid data: <原因> at [data[<k>].<路徑>]
    //1.作用於procPk之後(已複製並補主鍵)之複本, 且其後之判定、寫入皆只用該複本, 檢查之值即使用之值: 自有存取器於複製時已轉為資料屬性, 繼承之存取器已遮蔽(帳本R-OWNDATA-01)
    //2.同一筆主鍵先於資料; 資料(chkOrmData)檢鍵名與字串值(含巢狀物件、陣列、Map、Set、Error與RegExp之文字)之孤立代理字元, 值與鍵名之NUL不拒
    //  (level以JSON存值, 孤立代理字元可保真, 但全系列一律拒收, 使同一應用更換後端時資料行為一致)
    //3.不隨autoGenPk改變: 如實存放性檢核, 非格式偏好
    let getWellFormedMsg = (v, k) => {
        let r = chkPk(v.id)
        if (r !== null) {
            return `invalid id: ${r} at [data[${k}].id]`
        }
        let e = chkOrmData(v, { root: `data[${k}]` })
        if (e !== null) {
            return `invalid data: ${e.reason} at [${e.path}]`
        }
        return null
    }

    //procWellFormed, 供insert與insertBulk於任何寫入之前檢核各筆: 任一筆不合格即拋出為整批性錯誤(以索引最小者為準)而不寫入任何一筆
    let procWellFormed = (data) => {
        each(data, function(v, k) {
            let msg = getWellFormedMsg(v, k)
            if (msg !== null) {
                throw mkOwnErr(msg)
            }
        })
    }

    //isSameStored, 兩列存入後之內容是否相同(帳本R-UNDEF-01、R-SAMEJSON-01): 值為undefined之欄不會存入(JSON), 故兩側皆先去除再比對;
    //仍不同者再以JSON存入後之內容比對(isSameJson): Date、NaN、Map等之值存入後會改變, 不如此則同值再存恆判為不同; 只於前者不同時才做, 內容相同者無額外成本;
    //不用lodash之isEqual: 其遇自有鍵__wrapped__拋錯;
    //讀取拋錯者(未被cloneDeep複製之物件上之存取器)視為不同, 由其後之寫入以既有通道回報
    let isSameStored = (vm, vv) => {
        try {
            if (isDeepStrictEqual(vm, vv)) {
                return true
            }
            vm = dropUndefined(vm)
            vv = dropUndefined(vv)
            return isDeepStrictEqual(vm, vv) || isSameJson(vm, vv)
        }
        catch (err) {
            return false
        }
    }

    //toRow, 第k筆實際存入之列(toJsonRow, 帳本R-ROWKEY-01), 供insert、insertBulk與save共用, 帶toJSON而其輸出沒有同一主鍵者拋錯
    let toRow = (v, fnName, k) => {
        let row = toJsonRow(v)
        if (row === null) {
            throw mkOwnErr(`can not ${fnName} by data[${k}] whose toJSON does not keep the id`)
        }
        return row
    }

    //toStored, 同批前筆剛寫入之列為記憶體內之物件而非讀自資料庫, 取其存入後之內容, 令同批與分批之結果相同;
    //無法序列化者原樣回傳, 由其後之寫入以既有通道回報
    let toStored = (v) => {
        try {
            return JSON.parse(JSON.stringify(v))
        }
        catch (err) {
            return v
        }
    }

    //getKpValues, 一次取回各主鍵之現值, 回傳[主鍵值 => 現值]之Map, 未命中者不收錄
    //供insert、insertBulk、save、del共用, 令[既有數據之認定]於各函數一致(皆以id為鍵直讀)
    //須用Map而非一般物件加in(haskey): 主鍵為constructor、toString、__proto__等Object.prototype成員名時, in走原型鏈恆為真(帳本R-PKMAP-01)
    let getKpValues = async(ids) => {
        let kp = new Map()
        if (size(ids) === 0) {
            return kp
        }
        let vs = await client.getMany(ids)
        each(ids, (id, k) => {
            let v = vs[k]
            if (v !== undefined) {
                kp.set(id, v)
            }
        })
        return kp
    }

    //getFindPks, 由檢核後複本取得條件所限定之主鍵清單(帳本R-PKFIND-01), 供只取該些主鍵之列而不走訪整表; 條件不能由主鍵限定者回傳null
    //最上層或最上層$and之任一項, 對id為字串等值、$eq字串、或$in全為字串者即可: 與其餘條件皆為AND, 命中之列必在清單內;
    //清單只用於限定讀取範圍, 取得之列仍須以原條件判定(mkMatch)
    let getFindPks = (fc) => {
        let lists = [fc, ...(fc.$and ?? [])].flatMap(({ id }) => {
            return id !== null && typeof id === 'object' ? [[id.$eq], id.$in ?? [undefined]] : [[id]]
        })
        return lists.find((ks) => ks.every((k) => typeof k === 'string')) ?? null
    }

    //readKvs, 讀取條件所及之列而不經快取, 供select與delAll共用, 回傳可走訪之[鍵, 值]: 條件由主鍵限定者只取該些主鍵之列, 其餘走訪整表;
    //以主鍵取列者之次序同整表之走訪(鍵之UTF-8位元組序, 非字串序), 重複之主鍵只取一次
    let readKvs = async(fc) => {
        let pks = getFindPks(fc)
        if (pks === null) {
            return client.iterator()
        }
        return getKpValues([...new Set(pks)].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))))
    }

    //getData, fc為檢核後之條件; 快取須為整表, 故開啟useCache者一律走訪整表
    let getData = async(fc) => {

        //check
        if (useCache && isarr(_cache)) {
            return cloneDeep(_cache) //與外部使用數據脫勾
        }

        //waitOpen
        await waitOpen()

        let ltdt = []
        for await (let [, dt] of await readKvs(useCache ? {} : fc)) {
            ltdt.push(dt)
        }

        if (useCache) {
            _cache = ltdt
            return cloneDeep(ltdt) //與外部使用數據脫勾
        }
        return ltdt
    }

    /**
     * 查詢數據
     *
     * 條件find僅支援系列白名單(規則同delAll之第1-3點，見delAll)，與delAll共用同一檢核，select(find)命中之數據即delAll(find)刪除之數據
     * 條件內之Date年份須介於0000-9999，範圍外整批reject；資料庫內既有之範圍外Date字串(1.0.34起寫入已拒收範圍外Date)無法以Date條件正確比較(規則同delAll之第6點，見README)
     * 條件以字串限定主鍵者(規則同delAll之第7點)只讀取該些主鍵之列，其餘走訪整表；開啟useCache者一律走訪整表
     *
     * @memberOf WOrmLevel
     * @param {Object} [find={}] 輸入查詢條件物件(系列白名單，規則同delAll之第1-3點); 未給、undefined或{}回傳全部數據; 非條件物件或白名單外運算子整批reject
     * @returns {Promise} 回傳Promise，resolve回傳數據陣列，無符合數據回傳空陣列，reject回傳Error物件
     */
    async function selectCore(find) {

        //find, 入口檢核後之複本(procFind), 不再讀取呼叫端之條件
        let isErr = false
        let res = null

        try {

            //ltdt
            let ltdt = await getData(find)
            // console.log('select ltdt',ltdt)

            //filter, 複本無自有鍵(未給、undefined、{})為全部
            if (Reflect.ownKeys(find).length > 0) {

                //find, 與delAll共用同一逐筆判定
                res = ltdt.filter(mkMatch(find))
                // console.log('select(find) ltdt',res)

            }
            else {
                res = ltdt
            }

            //check
            if (!isarr(res)) {
                isErr = true
                res = new Error(`can not select by find[${JSON.stringify(find)}]`)
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        // console.log('res', res)

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('select', null, res)

            return Promise.reject(res)
        }

        return res
    }
    async function select(find = {}) {

        //check client, closed為終態, 於任何檢查與讀取之前先行攔下(T4: 實例已關閉屬整批性錯誤)
        if (isClosed()) {
            return procClosed('select', null)
        }

        //check find, 入口順序為closed→find檢核→讀取; 置於serialize佇列之外, 錯誤不占佇列(R-FIND-01)
        let pf = procFind('select', find)
        if (pf.err) {
            return Promise.reject(pf.err)
        }

        return serialize(() => selectCore(pf.fc))
    }

    /**
     * 由主鍵查詢單筆數據，因直接由level取值，不需如select提取全表數據再過濾，故數據量大時效能較佳
     * 註: 本套件之主鍵欄位固定為id，尚未支援指定其他欄位為主鍵
     *
     * @memberOf WOrmLevel
     * @param {String} pk 輸入主鍵值字串，本套件之主鍵欄位為id；給了而非字串(數字、String包裝物件等)者視為主鍵值無效，回傳null；讀取即拋錯者(已撤銷之Proxy等)reject，訊息為invalid pk: must be a readable value
     * @returns {Promise} 回傳Promise，resolve回傳數據物件，若無此主鍵或主鍵值無效則回傳null，reject回傳Error物件
     */
    async function selectByPkCore(pk) {
        let isErr = false

        //res
        let res = null
        try {

            //check, pk非字串者(含給了而非字串之數字、String包裝物件等, 帳本R-PKGIVEN-01: 查詢入口之既有通道為回null, 不變): 呼叫端給的pk不可讀(已撤銷之Proxy、Symbol.toStringTag拋錯者)
            //走錯誤路徑(error事件恰一次後reject, 訊息為固定詞彙, 帳本R-PROBE-01), wsemi 1.9.69起isestr對其回false, 若不以chkReadable分辨則與「型別不符」同為查無數據; 可讀而型別不符者視為查無數據
            if (!isestr(pk)) {
                if (chkReadable(pk) !== '') {
                    throw mkInErr('pk')
                }
                return null
            }

            //check, 含NUL或孤立代理字元之主鍵亦屬無效(chkPk): 孤立代理字元經UTF-8編碼後被改寫為U+FFFD而會命中他筆, 此類主鍵不可能由本套件寫入(寫入側已拒收), 回null而不reject, 不發出error事件
            if (chkPk(pk) !== null) {
                //未給有效主鍵值視為查無數據
                return null
            }

            //waitOpen
            await waitOpen()

            //查找資料表內pk, 判定基準與insert、insertBulk、save、del內對既有數據之認定一致(皆以id為鍵直讀)
            let v = await client.get(pk)

            //check
            if (iseobj(v)) {
                res = v
            }
            else {
                //不存在此主鍵, 回傳null
                res = null
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('selectByPk', null, res)

            return Promise.reject(res)
        }

        return res
    }
    async function selectByPk(pk) {

        //check client, 守門須置於[主鍵值無效回null]之判定之前, 否則[已關閉]與[查無資料]同形
        if (isClosed()) {
            return procClosed('selectByPk', null)
        }

        return serialize(() => selectByPkCore(pk))
    }

    /**
     * 插入數據，僅於主鍵不存在時寫入，已存在者跳過且不覆寫
     *
     * 數據內任何深度(頂層欄位、巢狀物件、陣列內)之Date年份須介於0000-9999(序列化為固定24字元之ISO字串，字典序即時間序)，
     * 範圍外(年份小於0或大於9999，如以new Date(8.64e15)作永不過期哨兵)整批reject且不寫入任何一筆，訊息為invalid data: Date year is out of range 0000-9999 at [路徑]，
     * 不回顯值，於reject之前發出一次error事件、不發出change事件；無效Date維持序列化為null存入；永不過期請改用null或new Date('9999-12-31T23:59:59.999Z')；
     * 資料庫內既有之範圍外Date字串不遷移，仍無法以Date條件正確比較，詳見README
     *
     * @memberOf WOrmLevel
     * @param {Object|Array} data 輸入數據物件或陣列；各筆主鍵id未帶(含繼承而非自有可列舉者)依autoGenPk補值或整批reject，給了而非字串者整批reject(訊息invalid id: not a string at [data[k].id])，詳見類別說明
     * @param {Object} [option={}] 輸入設定物件，預設為{}；讀取即拋錯者(option本身不可讀，或成員為拋錯之存取器)整批reject(invalid option: must be a readable value、invalid option.returnList: must be a readable value)
     * @param {Boolean} [option.returnList=false] 輸入是否改回傳逐筆結果布林值，預設false。給true時回傳與輸入等長保序之陣列，各筆為{n,nInserted,ok}，nInserted為1即該筆為新增；聚合計數只回答有幾筆是新的，逐筆結果方能回答是哪幾筆，供下游僅對新資料執行昂貴動作。回傳形式由呼叫點靜態決定，共用之結果處理程式碼不可跨不同取值之呼叫點混用
     * @returns {Promise} 回傳Promise，resolve依returnList回傳插入結果：預設回傳聚合物件{n,nInserted,ok}，n為輸入筆數、nInserted為實際插入筆數；returnList為true時回傳逐筆陣列，各筆n恆為1(主鍵命中或經插入)、ok恆為1(insert之錯誤皆屬整批性而reject，不進逐筆)；reject回傳Error物件
     */
    async function insertCore(getIn) {
        let isErr = false
        let data = null

        //res
        let res = null
        try {

            //getIn, 取呼叫當下所讀得者(insertIn), 讀取時拋錯者於此重拋, 走同一錯誤路徑(error事件恰一次後reject, data為null, 帳本R-WRITE-ERR-01)
            let r = getIn()
            let returnList = r.returnList
            data = r.data

            //check, 無數據者直接回傳, 不經catch之後之收尾且不發事件
            if (data === null) {
                if (returnList) {
                    //輸入無效, 對齊save與del之空陣列規定
                    return []
                }
                return {
                    n: 0,
                    nInserted: 0,
                    ok: 1,
                }
            }

            //check, 各元素須為物件, 先於主鍵之判定(帳本R-ROWSHAPE-01)
            assertRows(data)

            //check id
            data = procPk(data, 'insert')

            //check Date, 複本內任何深度之Date年份須介於0000-9999, 範圍外整批reject(帳本R-DATE-01); 讀取複本而拋錯者轉固定詞彙(guardRead, A2)
            guardRead(() => chkDataDate(data))

            //check well-formed, 主鍵(併入NUL)與資料之孤立代理字元, 須於任何讀取與寫入之前完成, 只用上方cloneDeep之複本;
            //置於Date檢核之後: 兩者並存時先報Date(既有行為與測試不變)
            guardRead(() => procWellFormed(data))

            //check BigInt, 含不能存入之BigInt者整批reject(帳本R-BIGINT-01)
            chkBigInt(data)

            //rows, 各筆實際存入之列, 其主鍵須與給了者相同(帳本R-ROWKEY-01), 檢查與存入為同一份
            let rows = map(data, (v, k) => toRow(v, 'insert', k))

            //waitOpen
            await waitOpen()

            //kp, 一次取回各主鍵之現值
            let kp = await getKpValues(map(data, 'id'))

            //each
            let nAll = size(data)
            let ltdone = []
            let ops = []
            each(data, (v, k) => {

                //check
                if (!kp.has(v.id)) {
                    //未存在v.id

                    //push
                    ops.push({ type: 'put', key: v.id, value: rows[k] })

                    //update, 須同步更新kp, 否則同批含重複主鍵者會全數寫入而僅存最末筆
                    kp.set(v.id, v)

                    ltdone.push(true)
                }
                else {
                    //已存在v.id(含同批重複之非首筆)則不寫入
                    ltdone.push(false)
                }

            })

            //write, 未有須插入者即不寫入, 全數已存在屬正常結果
            //batch為LevelDB之WriteBatch, 各筆之[檢查主鍵不存在]已於本臨界區內完成, 與寫入不會被他者交錯
            if (size(ops) > 0) {
                await client.batch(ops)
            }

            //res
            if (returnList) {
                //逐筆結果, 與輸入等長保序, 元素沿用逐筆結果之家族形狀(同save與del之元素)
                //n恆為1(主鍵命中既有或經插入而產生), ok恆為1(insert之錯誤皆屬整批性而reject, 不進逐筆),
                //資訊由nInserted承載, filter(v=>v.nInserted===1)之長度必等於聚合模式之nInserted
                res = map(ltdone, function(done) {
                    return {
                        n: 1,
                        nInserted: done ? 1 : 0,
                        ok: 1,
                    }
                })
            }
            else {
                res = {
                    n: nAll,
                    nInserted: size(ops),
                    ok: 1,
                }
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)

            //error事件之data: 呼叫端給的值不可讀之拒絕(option或data不可讀、複製階段拋錯等)傳null(A4)
            if (inErrs.has(err)) {
                data = null
            }
        }

        //update, 不能保證插入多少, 一律重設快取
        _cache = null

        //emit, 於change可能須使用select, 故須放在重設快取之後
        if (!isErr) {
            emitChange('insert', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('insert', data, res)

            return Promise.reject(res)
        }

        return res
    }
    async function insert(data, option = {}) {

        //check client, closed為終態, 於任何檢查與寫入之前先行攔下(T4: 實例已關閉屬整批性錯誤)
        if (isClosed()) {
            return procClosed('insert', data)
        }

        //getIn, 於呼叫當下讀取輸入, 不等佇列輪到
        let getIn = insertIn(data, option)

        return serialize(() => insertCore(getIn))
    }

    /**
     * 批次插入數據，全批視為一個單位，全部插入成功或一筆都不寫入
     * 註: 本函數非insert之加速版，兩者衝突政策不同。insert於主鍵已存在時跳過該筆而整批ok為1，
     * 本函數則整批reject且不寫入任何一筆；同批含重複主鍵者亦視為衝突。確無衝突時兩者結果相同
     * 註: 於本套件不會較insert快，因兩者皆為一次批次取值與一次批次寫入，
     * 提供本函數係為與其他w-orm系列套件維持同一組函數，令呼叫端得於各套件間替換而不須改寫呼叫
     * 註: 數據內任何深度之Date年份須介於0000-9999，範圍外(如new Date(8.64e15))整批reject且不寫入任何一筆，規則同insert，詳見insert與README
     *
     * @memberOf WOrmLevel
     * @param {Object|Array} data 輸入數據物件或陣列；各筆主鍵id未帶(含繼承而非自有可列舉者)依autoGenPk補值或整批reject，給了而非字串者整批reject(訊息invalid id: not a string at [data[k].id])，詳見類別說明
     * @returns {Promise} 回傳Promise，resolve回傳插入結果物件{n,nInserted,ok}，n為輸入筆數、nInserted成功時恆等於n，任一筆主鍵已存在則reject回傳Error物件
     */
    async function insertBulkCore(getIn) {
        let isErr = false
        let data = null

        //res
        let res = null
        try {

            //getIn, 取呼叫當下所讀得者(rowsIn), 讀取時拋錯者於此重拋, 走同一錯誤路徑(同insert)
            data = getIn()

            //check, 無數據者直接回傳, 不經catch之後之收尾且不發事件
            if (data === null) {
                return {
                    n: 0,
                    nInserted: 0,
                    ok: 1,
                }
            }

            //check, 各元素須為物件, 先於主鍵之判定(帳本R-ROWSHAPE-01)
            assertRows(data)

            //check id
            data = procPk(data, 'insertBulk')

            //check Date, 複本內任何深度之Date年份須介於0000-9999, 範圍外整批reject(帳本R-DATE-01)
            guardRead(() => chkDataDate(data))

            //check well-formed, 同insert(置於Date檢核之後)
            guardRead(() => procWellFormed(data))

            //check BigInt, 含不能存入之BigInt者整批reject(帳本R-BIGINT-01)
            chkBigInt(data)

            //rows, 各筆實際存入之列, 其主鍵須與給了者相同(帳本R-ROWKEY-01), 檢查與存入為同一份
            let rows = map(data, (v, k) => toRow(v, 'insertBulk', k))

            //waitOpen
            await waitOpen()

            //kp, 一次取回各主鍵之現值
            let kp = await getKpValues(map(data, 'id'))

            //nAll
            let nAll = size(data)

            //check, 主鍵檢查於任何寫入之前一次完成, 任一筆衝突即整批中止,
            //同批含重複主鍵者亦於此被偵測為衝突(kp隨檢查同步更新)
            let pkConflict = null
            each(data, (v) => {
                if (kp.has(v.id)) {
                    pkConflict = v.id
                    return false //中止each
                }
                kp.set(v.id, v)
            })

            //check
            if (pkConflict !== null) {
                throw mkOwnErr(`can not insertBulk by existed id[${pkConflict}]`)
            }

            //write, 全部通過檢查方寫入, 且寫入為單次batch(LevelDB之WriteBatch為原子, 不會被拆為多次送出),
            //故全有全無成立: 檢查失敗時尚未寫入任何一筆, 無須交易亦無須補償動作
            await client.batch(map(data, function(v, k) {
                return { type: 'put', key: v.id, value: rows[k] }
            }))

            //res, 未衝突則全數插入, 故nInserted恆等於n
            res = {
                n: nAll,
                nInserted: nAll,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)

            //error事件之data: 呼叫端給的值不可讀之拒絕傳null(A4)
            if (inErrs.has(err)) {
                data = null
            }
        }

        //update, 不能保證插入多少, 一律重設快取
        _cache = null

        //emit, 於change可能須使用select, 故須放在重設快取之後
        if (!isErr) {
            emitChange('insertBulk', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('insertBulk', data, res)

            return Promise.reject(res)
        }

        return res
    }
    async function insertBulk(data) {

        //check client, closed為終態, 於任何檢查與寫入之前先行攔下(T4: 實例已關閉屬整批性錯誤)
        if (isClosed()) {
            return procClosed('insertBulk', data)
        }

        //getIn, 於呼叫當下讀取輸入, 不等佇列輪到
        let getIn = rowsIn(data)

        return serialize(() => insertBulkCore(getIn))
    }

    /**
     * 儲存數據，以主鍵為準更新既有數據：有給之欄位(自有可列舉且值不為undefined)以新值整個取代，不分純量、陣列、物件，未給之欄位保留；主鍵不存在且autoInsert為true時改為插入
     *
     * 數據內任何深度之Date年份須介於0000-9999，範圍外(如new Date(8.64e15))整批reject且不寫入任何一筆(逐筆失敗之ok為0機制不適用)，規則同insert，詳見insert與README；
     * autoInsert為false而主鍵不存在(不會寫入)者亦先經同一檢核；寫入之Date皆來自已檢核之數據，已存在於資料庫之字串不檢核
     *
     * @memberOf WOrmLevel
     * @param {Object|Array} data 輸入數據物件或陣列；各筆主鍵id未帶(含繼承而非自有可列舉者)依autoGenPk補值或整批reject，給了而非字串者該筆ok為0並附err(訊息invalid id: not a string at [data[k].id])，詳見類別說明
     * @param {Object} [option={}] 輸入設定物件，預設為{}；讀取即拋錯者(option本身不可讀，或成員為拋錯之存取器或不可讀之值)整批reject(invalid option: must be a readable value、invalid option.autoInsert: must be a readable value)
     * @param {boolean} [option.autoInsert=true] 輸入是否於儲存時發現原本無數據，則自動改以插入處理，預設為true；僅嚴格給false才不插入，其餘可讀之值(含null、0、''、'false')一律視同true，值本身不可讀者整批reject(invalid option.autoInsert: must be a readable value)
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之儲存結果陣列，各筆為{n,nInserted,nModified,ok}，n為命中或新增之筆數(未命中且不插入者為0)，單筆失敗者n為1、ok為0並附err，reject回傳Error物件
     */
    async function saveCore(getIn) {
        let isErr = false
        let data = null

        //res
        let res = null
        try {

            //getIn, 取呼叫當下所讀得者(saveIn), 讀取時拋錯者於此重拋, 走同一錯誤路徑(同insert)
            let r = getIn()
            let autoInsert = r.autoInsert
            data = r.data

            //check, 無數據者於選項檢核(saveIn)之後才回傳(帳本R-EMPTYOPT-01), 不經catch之後之收尾且不發事件
            if (data === null) {
                return []
            }

            //check, 各元素須為物件, 先於主鍵之判定(帳本R-ROWSHAPE-01)
            assertRows(data)

            //check id
            data = procPk(data, 'save')

            //check Date, 複本內任何深度之Date年份須介於0000-9999, 範圍外整批reject(帳本R-DATE-01); 其後寫入之Date皆來自此複本
            guardRead(() => chkDataDate(data))

            //msgs, 各筆主鍵(併入NUL)與資料之良構檢核結果(合格者為null), 於任何讀取與寫入之前完成, 只用上方cloneDeep之複本;
            //save為逐筆函數, 不合格者僅該筆失敗(ok為0並附err), 同批其他筆照常處理; 讀取複本而拋錯者(guardRead)為整批性錯誤(固定詞彙)
            let msgs = guardRead(() => map(data, function(v, k) {
                return getWellFormedMsg(v, k)
            }))

            //check BigInt, 含不能存入之BigInt者整批reject(帳本R-BIGINT-01); 已判為該筆失敗者不寫入, 不檢核
            chkBigInt(filter(data, (v, k) => msgs[k] === null))

            //waitOpen
            await waitOpen()

            //kp, 一次取回各主鍵之現值, 隨逐筆處理同步更新, 令同批同主鍵之後筆得見前筆之結果;
            //不合格(msgs非null)者其主鍵不送進查詢(同delCore之ids): 孤立代理字元之主鍵經UTF-8編碼後會被改寫為U+FFFD而讀到他筆
            let kp = await getKpValues(map(filter(data, (v, k) => msgs[k] === null), 'id'))

            //news, 本批已寫入之主鍵
            let news = new Set()

            //pmSeries, 回呼之第二參數為批次索引
            let ops = []
            res = await pmSeries(data, async(v, k) => {

                //rest
                let rest = null

                try {

                    //不合格者以該筆失敗回報(下方catch組成ok為0之結果), 先於該筆之任何讀取與寫入
                    if (msgs[k] !== null) {
                        throw mkOwnErr(msgs[k])
                    }

                    //查找資料表內v.id
                    let existed = kp.has(v.id)

                    //check
                    if (existed) {
                        //已存在v.id

                        //vv, 現值; 本批前筆所寫入者取其存入後之內容
                        let vv = news.has(v.id) ? toStored(kp.get(v.id)) : kp.get(v.id)

                        //vIn, 有給之欄: v之自有可列舉欄位去除值為undefined者(帳本R-MERGETYPE-01), 原型上之欄位不屬該列(同insert);
                        //已於入口檢核(msgs); 現值vv之既有內容不檢核: 舊資料之孤立代理字元不遷移(level之JSON值保真而留存), 不得使對該列之無關更新被拒
                        let vIn = Object.fromEntries(Object.entries(v).filter((e) => e[1] !== undefined))

                        //vm, 更新後實際存入之列, 另建新物件以免污染原數據: 有給之欄以新值整個取代, 未給之欄保留現值(帳本R-MERGETYPE-01);
                        //合併後仍有toJSON者先取其輸出, 令比對與寫入為同一份而toJSON只執行一次, 其主鍵須與給了者相同(帳本R-ROWKEY-01)
                        let vm = toRow({ ...vv, ...vIn }, 'save', k)

                        //判定基準為[更新後之列與現值相同], 而非[待寫入物件與現值全等],
                        //令nModified忠實反映是否真的寫入, 僅給部份欄位且值皆相同者不應回報已修改
                        if (isSameStored(vm, vv)) {
                            //更新後與現值相同不須寫入, 惟已命中v.id故n為1
                            rest = {
                                n: 1,
                                nInserted: 0,
                                nModified: 0,
                                ok: 1,
                            }
                        }
                        else {
                            //更新後與現值不同須寫入

                            //update
                            ops.push({ type: 'put', key: v.id, value: vm })
                            kp.set(v.id, vm)
                            news.add(v.id)

                            rest = {
                                n: 1,
                                nInserted: 0,
                                nModified: 1,
                                ok: 1,
                            }
                        }

                    }
                    else {
                        //不存在v.id, 若autoInsert則須插入
                        if (autoInsert) {

                            //row, 其主鍵須與給了者相同(帳本R-ROWKEY-01)
                            let row = toRow(v, 'save', k)

                            //push
                            ops.push({ type: 'put', key: v.id, value: row })
                            kp.set(v.id, row)
                            news.add(v.id)

                            rest = {
                                n: 1,
                                nInserted: 1,
                                nModified: 0,
                                ok: 1,
                            }

                        }
                        else {
                            //未命中且未開啟autoInsert, 未命中故n為0
                            rest = {
                                n: 0,
                                nInserted: 0,
                                nModified: 0,
                                ok: 1,
                            }
                        }
                    }

                }
                catch (err) {

                    //本筆失敗不中斷整批, 以ok為0並附err回報, 由呼叫端逐筆檢查
                    rest = {
                        n: 1,
                        nInserted: 0,
                        nModified: 0,
                        ok: 0,
                        err: outMsg(err),
                    }

                }

                return rest
            })

            //write, 逐筆判定與寫入同於本臨界區內完成, 不會與他者交錯
            if (size(ops) > 0) {
                await client.batch(ops)
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)

            //error事件之data: 呼叫端給的值不可讀之拒絕傳null(A4)
            if (inErrs.has(err)) {
                data = null
            }
        }

        //update, 不能保證變更多少, 一律重設快取
        _cache = null

        //emit, 於change可能須使用select, 故須放在重設快取之後
        if (!isErr) {

            //emit, 逐筆失敗於該筆結果定案後發出, 每筆一次
            //此事件之發出不表示整批失敗, 整批仍resolve, 該筆以ok為0回報
            each(res, (rest, k) => {
                if (get(rest, 'ok') === 0) {
                    emitError('save', [get(data, k)], get(rest, 'err'))
                }
            })

            //emit, 逐筆插入另發出mode為insert之事件, 供呼叫端區辨新增與更新
            //逐筆結果與輸入等長保序, 故由nInserted即可定位係哪幾筆走插入, 不須另行記錄
            each(res, (rest, k) => {
                if (get(rest, 'nInserted') === 1) {
                    emitChange('insert', [get(data, k)], rest)
                }
            })

            //emit, 逐筆失敗之error事件已於上方發出, 故必早於本整批change
            emitChange('save', data, res)

        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('save', data, res)

            return Promise.reject(res)
        }

        return res
    }
    async function save(data, option = {}) {

        //check client, closed為終態, 於任何檢查與寫入之前先行攔下(T4: 實例已關閉屬整批性錯誤)
        //不可降為逐筆ok:0之resolve, 否則呼叫端只看Promise是否reject即誤判整批成功
        if (isClosed()) {
            return procClosed('save', data)
        }

        //getIn, 於呼叫當下讀取輸入, 不等佇列輪到
        let getIn = saveIn(data, option)

        return serialize(() => saveCore(getIn))
    }

    /**
     * 刪除數據，依主鍵刪除
     *
     * @memberOf WOrmLevel
     * @param {Object|Array} data 輸入數據物件或陣列；各筆主鍵id須為自有可列舉之字串，繼承(原型鏈上)或自有不可列舉者視為未給，該筆ok為0並附err(訊息invalid id: not a string at [data[k].id])且不刪除同值之既有列，詳見類別說明
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之刪除結果陣列，各筆為{n,nDeleted,ok}，n為主鍵命中筆數，未給有效id者n為0、ok為0並附err，處理時拋錯者n為1、ok為0並附err，reject回傳Error物件
     */
    async function delCore(getIn) {
        let isErr = false
        let data = null

        //res
        let res = null
        try {

            //getIn, 取呼叫當下所讀得者(rowsIn), 讀取時拋錯者於此重拋, 走同一錯誤路徑(同insert)
            data = getIn()

            //check, 無數據者直接回傳, 不經catch之後之收尾且不發事件
            if (data === null) {
                return []
            }

            //waitOpen
            await waitOpen()

            //ids, 僅取具有效主鍵值者(chkPk: 非字串、空字串、含NUL、含孤立代理字元者無效), 不可將無效主鍵送進查詢(del不受autoGenPk影響, 於任一設定下皆不補值);
            //孤立代理字元之主鍵經UTF-8編碼後會改寫為U+FFFD而命中他筆
            let ids = []
            each(data, (v) => {

                //主鍵只認自有可列舉之屬性(帳本R-PKOWN-01): 繼承者視為未給, 不送進查詢(與下方逐筆之判定一致)
                let id = getRowId(v)
                if (chkPk(id) === null && isOwnPk(v)) {
                    ids.push(id)
                }
            })

            //kp, 一次取回各主鍵之現值
            let kp = await getKpValues(ids)

            //pmSeries, 回呼之第二參數為批次索引
            let ops = []
            res = await pmSeries(data, async(v, k) => {

                //rest
                let rest = null

                try {

                    //id
                    let id = getRowId(v)

                    //check, 主鍵之檢核(chkPk)
                    let msgPk = chkPk(id)

                    //check, 主鍵只認自有可列舉之屬性(帳本R-PKOWN-01): 有效字串而為繼承者視為未給, 同未給id之處置(chkPk(undefined), 訊息not a string),
                    //不得以原型上之值刪除同值之既有列; 已為無效者(繼承之空字串、數字等)沿用上方原訊息
                    if (msgPk === null && !isOwnPk(v)) {
                        msgPk = chkPk(undefined)
                    }

                    //check
                    if (msgPk !== null) {
                        //未給有效v.id視為該筆數據有問題而無法處理, 以ok為0並附err回報,
                        //與[已給v.id但查無數據]之ok為1有別, 二者須可由ok分辨; 訊息為固定詞彙, 含批次索引而不回顯值
                        //註: 亦不可將無效主鍵送進查詢條件, 故於此直接定案
                        rest = {
                            n: 0,
                            nDeleted: 0,
                            ok: 0,
                            err: `invalid id: ${msgPk} at [data[${k}].id]`,
                        }
                    }
                    else {

                        //check
                        if (kp.has(id)) {
                            //已存在v.id則須刪除

                            //push
                            ops.push({ type: 'del', key: id })

                            //update, 須同步移除, 否則同批重複主鍵者會重複計入nDeleted
                            kp.delete(id)

                            rest = {
                                n: 1,
                                nDeleted: 1,
                                ok: 1,
                            }

                        }
                        else {
                            //不存在v.id則不刪除, 未命中故n為0
                            rest = {
                                n: 0,
                                nDeleted: 0,
                                ok: 1,
                            }

                        }

                    }

                }
                catch (err) {

                    //本筆失敗不中斷整批, 以ok為0並附err回報, 由呼叫端逐筆檢查
                    rest = {
                        n: 1,
                        nDeleted: 0,
                        ok: 0,
                        err: outMsg(err),
                    }

                }

                return rest
            })

            //write
            if (size(ops) > 0) {
                await client.batch(ops)
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)

            //error事件之data: 呼叫端給的值不可讀之拒絕傳null(A4)
            if (inErrs.has(err)) {
                data = null
            }
        }

        //update, 不能保證刪除多少, 一律重設快取
        _cache = null

        //emit, 於change可能須使用select, 故須放在重設快取之後
        if (!isErr) {

            //emit, 逐筆失敗於該筆結果定案後發出, 每筆一次
            //此事件之發出不表示整批失敗, 整批仍resolve, 該筆以ok為0回報
            each(res, (rest, k) => {
                if (get(rest, 'ok') === 0) {
                    emitError('del', [get(data, k)], get(rest, 'err'))
                }
            })

            //emit, 逐筆失敗之error事件已於上方發出, 故必早於本整批change
            emitChange('del', data, res)

        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('del', data, res)

            return Promise.reject(res)
        }

        return res
    }
    async function del(data) {

        //check client, closed為終態, 於任何檢查與寫入之前先行攔下(T4: 實例已關閉屬整批性錯誤)
        //不可回[{n:0,nDeleted:0,ok:1}]之正常未命中結果, 否則[已關閉]與[查無資料]同形而fail-open
        if (isClosed()) {
            return procClosed('del', data)
        }

        //getIn, 於呼叫當下讀取輸入, 不等佇列輪到
        let getIn = rowsIn(data)

        return serialize(() => delCore(getIn))
    }

    /**
     * 依條件刪除多筆數據(破壞性操作，須審慎使用，非必要不用；刪除單筆請用del)
     *
     * 使用須知:
     * 1. 不給條件即刪除全部數據: find未給、為undefined或為{}時，刪除資料表內全部數據，不另行確認。
     *    給了條件才是部分刪除。
     * 2. 傳了值卻不是條件物件(null、陣列含[]與[{...}]、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等)
     *    一律整批reject，不視為{}，不刪除任何數據。
     * 3. 條件僅支援系列白名單: 欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與
     *    $in $nin(值為純量陣列)、文件層$and $or(值為條件物件之非空陣列)。純量為字串(不含NUL字元與孤立代理字元)、有限數字、布林、有效Date(年份須介於0000-9999，範圍外整批reject，見第6點)；
     *    null僅可用於欄位等值、$eq、$ne。白名單外之運算子($not $nor $regex $options $exists $where $expr $like $ilike等)、
     *    欄位層$and/$or、子查詢、函數值、Symbol鍵、undefined值、空的$nin/$and/$or等一律整批reject，
     *    訊息為invalid find: 原因 at [路徑]，且不刪除任何數據。
     * 4. 與select共用同一檢核與同一條件，select(find)命中之數據即本函數刪除之數據；
     *    建議先以select(find)確認命中範圍再刪除。
     * 5. 條件值若來自可能為undefined、null或空陣列之變數，呼叫端須先自行判斷；undefined值會reject而非被忽略，
     *    空的$nin會reject，$in:[]則為恆假(刪除0筆)。
     * 6. 語意差異(依後端，見README): MongoDB式: $ne(比較值非null時)與$nin會命中欄位為null或缺欄之數據，$ne:null則排除之；
     *    欄名同於Object.prototype成員(constructor、toString等)者，數據無此自有欄位時視為缺欄；
     *    Date條件於本後端轉為ISO字串後以字典序比較(與字串型欄位亦會比較)：條件內任何位置之Date其年份須介於0000-9999，
     *    範圍外(年份小於0或大於9999，如new Date(8.64e15)、new Date(-8.64e15))整批reject，訊息為invalid find: Date year is out of range 0000-9999 at [路徑]，
     *    不回顯值，不讀取、不刪除任何數據；數據側自1.0.34起insert、insertBulk與save寫入時已拒收範圍外Date，
     *    但資料庫內既有之範圍外Date字串(舊版以new Date(8.64e15)作永不過期哨兵存入者)仍無法以Date條件正確比較
     *    (例如{t:{$lt:現在}}會命中哨兵並將其刪除)，請自行清理或改寫，見README。
     *    需明確表達時可用可攜寫法: 排除NULL為{$and:[{f:{$ne:null}},{f:{$ne:x}}]}，含NULL為{$or:[{f:null},{f:{$ne:x}}]}。
     *
     * 7. 條件以字串限定主鍵者只讀取該些主鍵之列: 最上層或最上層$and之任一項，對id為字串等值、$eq字串或$in全為字串。
     *    此時他列之內容無法解碼者不影響本次操作；列以其鍵查找，鍵與列內id不同之列(他方直接寫入，或1.0.117及以前之版本以toJSON回傳另一id之物件存入者)不能以其列內id查得，須以其他欄位為條件。
     *
     * n與nDeleted皆為實際刪除筆數，不取全表筆數。條件無命中時回{n:0,nDeleted:0,ok:1}，不視為錯誤。
     *
     * @memberOf WOrmLevel
     * @param {Object} [find={}] 輸入刪除條件物件，不給予find則代表刪除全部數據
     * @returns {Promise} 回傳Promise，resolve回傳刪除結果物件{n,nDeleted,ok}，reject回傳Error物件
     */
    async function delAllCore(find) {

        //find, 入口檢核後之複本(procFind), 不再讀取呼叫端之條件
        let isErr = false

        //res
        let res = null
        try {

            //waitOpen
            await waitOpen()

            //filter, 一律由資料庫直讀而不使用快取, 避免依過期數據決定刪除對象, 複本無自有鍵(未給、undefined、{})為全部
            let nDel = 0
            if (Reflect.ownKeys(find).length > 0) {

                //match, 與select共用同一逐筆判定
                let match = mkMatch(find)

                //ops, 以與select同一條件逐筆判定
                let ops = []
                for await (let [key, dt] of await readKvs(find)) {
                    if (match(dt)) {
                        ops.push({ type: 'del', key })
                    }
                }

                //nDel
                nDel = size(ops)
                // console.log('nDel', nDel)

                //del, 無命中即不寫入, 屬正常結果
                if (nDel > 0) {
                    await client.batch(ops)
                }

            }
            else {
                //find未給或為空物件時刪除全部數據

                //nDel, 先計數方能回報實際刪除筆數
                let ks = await client.keys().all()
                nDel = size(ks)

                //clear
                if (nDel > 0) {
                    await client.clear()
                }

            }

            //res, n為實際刪除筆數而非全表筆數, 故與nDeleted同值
            res = {
                n: nDel,
                nDeleted: nDel,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }

        //update, 不能保證刪除多少, 一律重設快取
        _cache = null

        //emit, 於change可能須使用select, 故須放在重設快取之後
        if (!isErr) {
            emitChange('delAll', null, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('delAll', null, res)

            return Promise.reject(res)
        }

        return res
    }
    async function delAll(find = {}) {

        //check client, closed為終態, 於任何檢查與寫入之前先行攔下(T4: 實例已關閉屬整批性錯誤)
        if (isClosed()) {
            return procClosed('delAll', null)
        }

        //check find, 入口順序為closed→find檢核→讀取; 置於serialize佇列之外, 錯誤不占佇列(R-FIND-01)
        let pf = procFind('delAll', find)
        if (pf.err) {
            return Promise.reject(pf.err)
        }

        return serialize(() => delAllCore(pf.fc))
    }

    /**
     * 關閉資料庫，因LevelDB對資料庫目錄為OS層之獨佔鎖，用畢須關閉方能令該目錄再被開啟
     * 註: 關閉為終態，呼叫本函數後(不待其完成)之各操作一律以整批性錯誤reject，不可再以本實例操作；呼叫前已送出之操作照常完成後才關閉
     *
     * @memberOf WOrmLevel
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳Error物件
     */
    async function close() {

        //closed, 其後之操作一律視為已關閉, 已在佇列中者照常完成
        closed = true

        //check, 已關閉則不重複關閉
        if (client.status === 'closed') {
            return
        }

        //close, 納入佇列, 令已排隊之操作皆完成後方關閉
        return serialize(async() => {
            try {
                await client.close()
            }
            catch (err) {
                //後端關閉失敗之reject為外來值
                throw diag.err(err)
            }
            _cache = null
        })
    }

    //bind
    ee.select = select
    ee.selectByPk = selectByPk
    ee.insert = insert
    ee.insertBulk = insertBulk
    ee.save = save
    ee.del = del
    ee.delAll = delAll
    ee.close = close

    return ee
}


export default WOrmLevel
