import path from 'path'
import toAbsPath from './toAbsPath.mjs'


//reNoName, 沒有名稱之路徑(如'.'、'../'、'C:'、'C:/')
let reNoName = /^(?:[A-Za-z]:)?[./\\\s]*$/


//getStoragePaths, 儲存路徑清單, 供getDiagSecrets之paths宣告(診斷輸出遮罩用; 依規格〈診斷輸出與遮罩〉Q3, 對外錯誤值不遮儲存路徑)
//取url、`${url}/${db}`、`${url}/${db}/${cl}`三層, 各取原樣、正規化與正規化後之絕對路徑, 及三者去除尾端分隔字元者: 後端之訊息所載為正規化後之路徑, 與使用端所給之寫法(含..、.、連續之分隔字元)可不同;
//正反斜線、磁碟機代號大小寫、UNC等字串變體, 以及過短或全為路徑符號者之剔除, 皆由wsemi之getDiagSecrets處理, 此處不重做;
//沒有名稱之路徑不取絕對路徑: 其絕對路徑為工作目錄、其上層或磁碟根, 列入會吞掉大量無關文字;
//推導而得之形式只剩一段名稱者(如./data得data)不列: 與一般文字無從區分; 使用端所給之寫法照列
function getStoragePaths(url, db, cl) {
    let forms = [url, `${url}/${db}`, `${url}/${db}/${cl}`].flatMap((v) => {
        let vs = [v, path.normalize(v)]
        if (!reNoName.test(v)) {
            vs.push(path.normalize(toAbsPath(v)))
        }
        return vs.flatMap((s) => [s, s.replace(/[\\/]+$/, '')]).filter((s) => s === v || /[\\/]/.test(s))
    })
    return [...new Set(forms)].filter((s) => s !== '')
}


export default getStoragePaths
