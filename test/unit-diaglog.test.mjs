import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import maskDiagText from 'wsemi/src/maskDiagText.mjs'
import getStoragePaths from '../src/getStoragePaths.mjs'


//診斷輸出(帳本R-DIAG-01, 規格〈診斷輸出與遮罩〉)之單元測試
//遮罩、摘要與出口之實作與形態測試在wsemi(getDiag系列與共用語料_diagCases), 本套件刪除自寫之src/getDiag.mjs(D1單一實作), 此處只測本套件自身之宣告與原始碼規則:
//1. getStoragePaths: 傳給getDiagSecrets之paths宣告; 2. 單一出口掃描: src不得自行輸出, 不得另寫getDiag; 3. 站點盤點: reject、throw、逐筆err與診斷出口之站點全集鎖定


let dirTest = path.dirname(fileURLToPath(import.meta.url))
let dirSrc = path.join(dirTest, '..', 'src')

//fwd, 正斜線形式
let fwd = (s) => s.replace(/\\/g, '/')


describe('diaglog: getStoragePaths(paths宣告)', function() {

    //FORMS, 各種寫法之url: 相對、絕對、含.與..、連續與尾端之分隔字元、單一字元之名稱
    let abs = path.resolve('./test/_tmp/x')
    let FORMS = ['./_db', '_db', '_db/', 'a', '../x/./y', './a//b/', abs, fwd(abs), `${abs}/`, `${abs}/a1/../s`, `${abs}//s/`, `${abs}/./s`]

    it('url、url/db與url/db/cl三層, 各含原樣與正規化後之絕對路徑(兩者皆含去除尾端分隔字元者; 推導而得而只剩一段名稱者除外), 沒有重複與空字串', function() {
        for (let u of FORMS) {
            let r = getStoragePaths(u, 'worm', 'users')
            for (let v of [u, `${u}/worm`, `${u}/worm/users`]) {
                assert.ok(r.includes(v), `${u}: 缺原樣${v}`)
                for (let s of [v.replace(/[\\/]+$/, ''), path.normalize(v)]) {
                    assert.strictEqual(r.includes(s), s === v || /[\\/]/.test(s), `${u}: ${s}`)
                }
                assert.ok(r.includes(path.resolve(v)), `${u}: 缺絕對路徑${path.resolve(v)}`)
            }
            assert.strictEqual(new Set(r).size, r.length, u)
            assert.ok(!r.includes(''), u)
        }
        assert.ok(!getStoragePaths('/', 'w', 'c').includes(''), '根去除尾端分隔字元後為空字串, 不列')
    })

    it('沒有名稱之url(.、./、..、磁碟機代號)不列其絕對路徑(即工作目錄、其上層或磁碟根, 列入會吞掉大量無關文字), 其下之兩層仍列', function() {
        let cwd = process.cwd()
        for (let u of ['.', './', '..', '../', '.\\', ' ', ...(path.sep === '\\' ? ['C:', 'C:/', 'c:', '..\\..'] : [])]) {
            let r = getStoragePaths(u, 'worm', 'users')
            for (let v of [`${u}/worm`, `${u}/worm/users`]) {
                assert.ok(r.includes(v), u)
                assert.ok(r.includes(path.resolve(v)), u)
            }
            for (let p of [cwd, path.resolve(cwd, '..'), path.resolve(cwd, '../..'), path.parse(cwd).root, path.resolve(u)].filter((v) => v !== path.normalize(u))) { //所給者本身即為根(C:/)時照列
                assert.ok(!r.includes(p) && !r.includes(fwd(p)), `${u}: 不得列入${p}`)
            }
        }
    })

    it('url以一段名稱表示者(./data、data/), 該名稱單獨出現時不遮, 其下之各層與絕對路徑照遮', function() {
        for (let u of ['./data', 'data/', './data/', '.\\data'].filter((v) => path.sep === '\\' || !v.includes('\\'))) {
            let ss = getDiagSecrets({ paths: getStoragePaths(u, 'worm', 'users') })
            assert.strictEqual(maskDiagText('invalid data: must be a readable value', ss), 'invalid data: must be a readable value', u)
            for (let p of [path.normalize('data/worm/users'), 'data/worm', path.resolve('data'), path.resolve('data/worm/users')]) {
                assert.ok(!maskDiagText(`IO error: ${p}`, ss).includes('data'), `${u}: ${p}`)
            }
        }
    })

    it('取不到工作目錄者不拋錯, 仍列原樣與正規化之寫法', function() {
        let orig = process.cwd
        let r = null
        process.cwd = () => {
            throw new Error('ENOENT: no such file or directory, uv_cwd')
        }
        try {
            r = getStoragePaths('./_db', 'worm', 'users')
        }
        finally {
            process.cwd = orig
        }
        for (let v of ['./_db', './_db/worm', './_db/worm/users', path.normalize('./_db/worm/users')]) {
            assert.ok(r.includes(v), v)
        }
    })

    it('與getDiagSecrets整合: detail清單含原樣、反斜線形式與絕對路徑形式; reject清單不含(Q3: 對外錯誤值不遮儲存路徑); 全為路徑符號者不收', function() {
        let ss = getDiagSecrets({ paths: getStoragePaths('./_db', 'worm', 'users') })
        let cwd = fwd(process.cwd())
        for (let p of ['./_db/worm/users', '.\\_db\\worm\\users', `${cwd}/_db/worm/users`, `${cwd}/_db/worm/users`.replace(/\//g, '\\'), './_db', `${cwd}/_db`]) {
            assert.ok(ss.detail.includes(p), `detail缺${p}`)
        }
        assert.deepStrictEqual(ss.reject, [], 'reject清單只含憑證, 本套件無憑證')
        let ss2 = getDiagSecrets({ paths: getStoragePaths('.', 'worm', 'users') })
        assert.ok(ss2.detail.includes('./worm/users'))
        assert.ok(!ss2.detail.includes('.') && !ss2.detail.includes(cwd))
    })

    it('db與cl單獨不列入(worm、test之類常用字會吞掉大量無關文字)', function() {
        let r = getStoragePaths('./_db', 'worm', 'users')
        assert.ok(!r.includes('worm') && !r.includes('users'))
    })

})


describe('diaglog: 單一出口掃描(規則①, D1單一實作)', function() {

    //strip, 移除區塊註解與行註解(//前須為行首或空白, 以免誤砍字串內之網址)
    let strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split(/\r?\n/).map((ln) => ln.replace(/(^|\s)\/\/.*$/, '$1')).join('\n')

    let files = fs.readdirSync(dirSrc).filter((fn) => fn.endsWith('.mjs') || fn.endsWith('.js'))

    //輸出類與環境類(任何檔皆不得出現)
    let reOut = [/\bconsole\b/, /\bstdout\b/, /\bstderr\b/, /\bemitWarning\b/, /\brequire\b/, /\bimport\s*\(/]
    let reEnv = [/\bprocess\b/, /\bglobalThis\b/, /\bglobal\b/]

    it('src只有WOrmLevel.mjs、getStoragePaths.mjs、儲存位置設定之檢核chkStoreOpt.mjs與轉絕對路徑toAbsPath.mjs, 及九個列處理函數: 無自寫之getDiag.mjs(遮罩、摘要與出口一律用wsemi之共用實作)', function() {
        assert.deepStrictEqual(files.sort(), ['WOrmLevel.mjs', 'chkBigInt.mjs', 'chkStoreOpt.mjs', 'cloneRows.mjs', 'copyBytes.mjs', 'copyRows.mjs', 'dropUndefined.mjs', 'getStoragePaths.mjs', 'hasRows.mjs', 'hideAccessors.mjs', 'isSameJson.mjs', 'toAbsPath.mjs', 'toJsonRow.mjs'])
    })

    it('WOrmLevel.mjs之診斷出口來自wsemi/src/getDiag.mjs與getDiagSecrets.mjs, 不另寫等價實作', function() {
        let code = strip(fs.readFileSync(path.join(dirSrc, 'WOrmLevel.mjs'), 'utf8'))
        assert.ok(/import getDiag from 'wsemi\/src\/getDiag\.mjs'/.test(code))
        assert.ok(/import getDiagSecrets from 'wsemi\/src\/getDiagSecrets\.mjs'/.test(code))
        assert.ok(!/\bfunction\s+(maskText|cpMask|getBriefErr|getSecrets|maskErr|cpDetail|swallow)\b/.test(code))
    })

    it('src不得出現console、stdout、stderr、emitWarning、require、動態import之實際用法(註解不計; 含console?.log、別名與括號存取); process、globalThis、global亦不得出現, 唯hasRows.mjs與hideAccessors.mjs之globalThis只用於以名稱取同名之全域類別', function() {
        let bad = []
        let classUses = {
            'hasRows.mjs': ['Object.getOwnPropertyDescriptor(globalThis, name)?.enumerable === false && globalThis[name] === C'],
            'hideAccessors.mjs': ['globalThis[getViewName.call(v) ?? \'DataView\']'],
        }
        for (let fn of files) {
            let code = strip(fs.readFileSync(path.join(dirSrc, fn), 'utf8'))
            for (let re of reOut) {
                if (re.test(code)) {
                    bad.push(`${fn}: ${re}`)
                }
            }
            let codeEnv = (classUses[fn] ?? []).reduce((s, use) => s.replace(use, ''), code)
            for (let re of reEnv) {
                if (re.test(codeEnv)) {
                    bad.push(`${fn}: ${re}`)
                }
            }
        }
        assert.deepStrictEqual(bad, [])
    })

    it('掃描非空轉: 掃描器對各種直接輸出寫法皆命中, 註解不計', function() {
        let res = [...reOut, ...reEnv]
        for (let s of ['console.log(1)', 'console?.log(1)', 'let c = console', 'console["log"](1)', 'process.stdout.write(1)', 'process["stderr"].write(1)', 'process.emitWarning(1)', 'globalThis.console.log(1)', 'global.console.log(1)', 'require(\'util\')', 'import(\'util\')']) {
            assert.ok(res.some((re) => re.test(strip(s))), s)
        }
        for (let eol of ['\n', '\r\n']) {
            assert.ok(!res.some((re) => re.test(strip(`// console.log(1)${eol}/* process.stdout */ let a = 1`))))
        }
    })

})


describe('diaglog: 站點盤點(R-DIAG-01站點全集, 原始碼鎖定; 行為由api-diagwire驗證)', function() {

    let code = strip2(fs.readFileSync(path.join(dirSrc, 'WOrmLevel.mjs'), 'utf8'))

    //strip2, 同上(移除註解)
    function strip2(s) {
        return s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((ln) => ln.replace(/(^|\s)\/\/.*$/, '$1')).join('\n')
    }

    //count, 子字串/樣式出現次數
    let count = (re) => (code.match(re) || []).length

    it('7個操作之catch站點一律res = outErr(err)(外來值經diag.err), 不得有res = err之原樣交出', function() {
        assert.strictEqual(count(/\bres = outErr\(err\)/g), 7)
        assert.strictEqual(count(/\bres = err\b/g), 0)
        assert.strictEqual(count(/isErr = true\n\s+res = /g), 8) //7個catch站點 + selectCore之can not select檢查(套件自身之固定詞彙, 不經outErr)
        assert.strictEqual(count(/\bcatch \(err\) \{\n\s+isErr = true\n\s+res = outErr\(err\)/g), 7)
    })

    it('逐筆結果之err欄位(save、del)皆經outMsg(建立時即遮), 不得有err: getErrMsg(...)', function() {
        assert.strictEqual(count(/\berr: outMsg\(err\)/g), 2)
        assert.strictEqual(count(/\berr: getErrMsg\(/g), 0)
        assert.strictEqual(count(/\berr: /g), 3) //另一處為del之固定詞彙invalid id(msgPk), 不遮
        assert.ok(/err: `invalid id: \$\{msgPk\} at \[data\[\$\{k\}\]\.id\]`/.test(code))
    })

    it('Promise.reject之引數全集: procClosed之固定詞彙1、procFind之pf.err 2(固定詞彙, 不包)、7個操作之outErr後之res', function() {
        let args = code.split('\n').filter((ln) => /Promise\.reject\(/.test(ln)).map((ln) => ln.replace(/^.*Promise\.reject\(/, '').replace(/\)\s*$/, ''))
        let m = {}
        for (let a of args) {
            m[a] = (m[a] || 0) + 1
        }
        assert.deepStrictEqual(m, { 'new Error(msg)': 1, 'pf.err': 2, 'res': 7 })
    })

    it('throw之全集: 固定詞彙mkOwnErr(8, 另有1處加上code)與mkInErr(8)、建構期固定訊息(4; 另有2處在chkStoreOpt.mjs, 見下案)、isoFind之固定訊息(1含於其中)、外來值經diag.err(2: Level建構與close)', function() {
        let ts = (code.match(/\bthrow\s+(?:new Error\(|mkOwnErr\(|mkInErr\(|diag\.err\()/g) || []).map((s) => s.replace(/\s+/g, ' '))
        let m = {}
        for (let t of ts) {
            m[t] = (m[t] || 0) + 1
        }
        assert.deepStrictEqual(m, {
            'throw mkOwnErr(': 8, //waitOpen(等待逾時)、assertRows(不是物件之元素)、procPk(未帶主鍵)、toRow(toJSON之輸出沒有同一主鍵)、procWellFormed、chkDataDate、insertBulk主鍵衝突、save逐筆
            'throw mkInErr(': 8, //呼叫端給的值不可讀(固定詞彙invalid <名稱>: must be a readable value, error事件之data為null): getOpt(2)、copyData、guardRead、chkDataReadable(2)、selectByPk之pk、getOptBol(option.returnList、option.autoInsert)
            'throw new Error(': 4, //chkOptReadable(invalid opt.<名>: must be a readable value)、getOptVal(2: invalid opt與invalid opt.<名>)與isoFind(invalid find: Date year...)
            'throw diag.err(': 2,
        })
        assert.strictEqual(count(/\bthrow Object\.assign\(mkOwnErr\([^\n]+\), \{ code: 'LEVEL_DATABASE_NOT_OPEN' \}\)/g), 1) //waitOpen(開啟失敗)
        assert.strictEqual(count(/\bthrow\b/g), 25) //上列23(8+8+4+2+1)＋throw err原樣重拋2(guardRead之本套件自身之錯誤、takeIn之輪到時重拋), 無其他throw

        //new Error之全集(7): mkOwnErr內1、chkOptReadable 1、getOptVal 2、isoFind 1、procClosed 1、selectCore之can not select 1, 皆為固定詞彙(不經遮罩)
        assert.strictEqual(count(/\bnew Error\(/g), 7)
        assert.strictEqual(count(/\bnew Error\(msg\)/g), 2) //mkOwnErr內與procClosed
    })

    it('chkStoreOpt.mjs之2處new Error皆為建構時之固定詞彙(R-STOREOPT-01)', function() {
        assert.deepStrictEqual(fs.readFileSync(path.join('./src', 'chkStoreOpt.mjs'), 'utf8').match(/new Error\(.*$/gm), [
            'new Error(`invalid ${name}: ${chkReadable(v) === \'\' ? want : \'must be a readable value\'}`)', // eslint-disable-line no-template-curly-in-string
            'new Error(`invalid opt.${key}: ${r}`)', // eslint-disable-line no-template-curly-in-string
        ])
    })

    it('診斷出口diag(...)之站點全集: 僅change handler threw、error handler threw兩站, 摘要為{ mode, ...diag.brief(err) }, 細節為拋出值, 第4參數level省略(皆為stdout之console.log)', function() {
        let calls = code.match(/\bdiag\([^\n]*/g) || []
        assert.deepStrictEqual(calls.map((s) => s.trim()), [
            'diag(\'change handler threw\', { mode, ...diag.brief(err) }, () => err)',
            'diag(\'error handler threw\', { mode, ...diag.brief(errEmit) }, () => errEmit)',
        ])
    })

    it('getDiag之宣告: secrets取自getDiagSecrets({ paths })、codes為[\'level\']、safeKeys為[\'mode\'](safe只用mode)', function() {
        assert.ok(/getDiag\(opt, \{\s*secrets: getDiagSecrets\(\{ paths: \[\.\.\.getStoragePaths\(url, db, cl\), storage\] \}\),\s*codes: \['level'\],\s*safeKeys: \['mode'\],\s*\}\)/.test(code))
    })

    it('外來值之diag.err站點: Level建構期(try/catch)與close()之後端reject', function() {
        assert.strictEqual(count(/\bdiag\.err\(err\)/g), 3) //outErr內1 + 建構期1 + close 1
        assert.ok(/client = new Level\(storage, \{ valueEncoding: 'json' \}\)\s*\}\s*catch \(err\) \{\s*throw diag\.err\(err\)/.test(code))
        assert.ok(/await client\.close\(\)\s*\}\s*catch \(err\) \{\s*throw diag\.err\(err\)\s*\}\s*_cache = null/.test(code))
    })

})
