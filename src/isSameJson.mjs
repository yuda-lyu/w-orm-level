import { isDeepStrictEqual } from 'util'


//toText, 單一欄位存入之JSON文字; 沒有該欄, 或其值不會存入(undefined、函數、Symbol)者為'{}'
let toText = (o, k) => {
    return Object.prototype.hasOwnProperty.call(o, k) ? JSON.stringify({ [k]: o[k] }) : '{}'
}


//isSameJson, 兩列以JSON存入後之內容是否相同(帳本R-SAMEJSON-01): Date、NaN、Map、類別實例等經JSON存入後會改變之值, 以改變後者比對
//逐欄比對, 相同之欄不序列化, 遇第一個不同者即結束; 鍵序不同者視為相同; 無法序列化者(BigInt、循環參照、toJSON拋錯)拋錯
let isSameJson = (a, b) => {
    for (let k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        let ta = toText(a, k)
        let tb = toText(b, k)
        if (ta !== tb && !isDeepStrictEqual(JSON.parse(ta), JSON.parse(tb))) {
            return false
        }
    }
    return true
}


export default isSameJson
