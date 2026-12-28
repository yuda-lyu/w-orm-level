
//toJsonRow, 取一列實際存入之內容(帳本R-ROWKEY-01), 供insert、insertBulk與save於寫入之前呼叫; v為已具主鍵之列
//沒有toJSON函數者即為v; 有者存入其輸出, 故先取其輸出, 令檢查與寫入為同一份而toJSON只執行一次;
//輸出之id須與v.id相同, 不同或沒有者回傳null, 由呼叫端拒絕: 查找、更新、刪除與主鍵重複之判定皆依存入之id;
//toJSON拋錯或其輸出無法序列化者, 回傳寫入時才拋出原錯誤之物件, 令不須寫入者不受影響, 須寫入者以既有通道回報
let toJsonRow = (v) => {
    if (typeof v.toJSON !== 'function') {
        return v
    }
    let s = ''
    try {
        s = JSON.stringify(v)
    }
    catch (err) {
        return {
            toJSON: () => {
                throw err
            },
        }
    }

    //toJSON回傳undefined、函數或Symbol者, 沒有可存入之內容
    let row = s === undefined ? null : JSON.parse(s)
    return row?.id === v.id ? row : null
}


export default toJsonRow
