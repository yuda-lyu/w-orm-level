import { types } from 'util'


//chkBigInt, 寫入前之BigInt檢核(帳本R-BIGINT-01), 供insert、insertBulk與save於讀取資料庫之前呼叫: 含JSON不能存入之BigInt者拋錯而整批拒絕, 不論其後是否需要寫入;
//走訪範圍同JSON之序列化: 含包裝物件與BigInt之型別陣列, 不含Map與Set之內容; 帶toJSON者之輸出由寫入時判定, 其餘型別陣列不含BigInt而不走訪
//對該值本身呼叫JSON.stringify而拋出原生之錯誤: 使用端定義了BigInt.prototype.toJSON者不拋錯, 照其輸出存入
let chkBigInt = (v, seen = new WeakSet()) => {
    if (typeof v === 'bigint' || types.isBigIntObject(v)) {
        JSON.stringify(v)
        return
    }
    if (v === null || typeof v !== 'object' || seen.has(v)) {
        return
    }
    seen.add(v)
    if (typeof v.toJSON === 'function' || (ArrayBuffer.isView(v) && !types.isBigInt64Array(v) && !types.isBigUint64Array(v))) {
        return
    }
    for (let k of Object.keys(v)) {
        chkBigInt(v[k], seen)
    }
}


export default chkBigInt
