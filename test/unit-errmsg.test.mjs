import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import WOrm from '../src/WOrmLevel.mjs'


//帳本R-WRITE-ERR-01規則6: 錯誤訊息(error事件之第3引數、save與del之逐筆err)恆為非空字串, 任何拋出之值皆不使其拋錯(wsemi之getErrorMessage);
//  取不到訊息者(空訊息、null、undefined、NaN、不可讀者)為固定詞彙unknown error, 外層訊息為空而有cause者為cause之訊息
//帳本R-DIAG-01規則4: 補上之固定詞彙與本套件自身之錯誤不經遮罩, 只遮外來值之訊息(固定字串經遮罩若恰含密碼即被挖空而可反推)


let dirBase = './test/_tmp/errmsg'
let dirSrc = new URL('../src/', import.meta.url)

//settle, 取結算
let settle = (pm) => pm.then((val) => ({ val }), (err) => ({ err, isRej: true }))

let mkRevoked = () => {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}

//VALUES, [拋出之值之說明, 產生器, 訊息, 整批之訊息(不同者才給)]; 整批者先經對外錯誤值之處理(讀取即拋錯者以遮罩後之副本取代), 訊息取自該副本
let VALUES = [
    ['有訊息之Error', () => new Error('plain boom'), 'plain boom'],
    ['字串', () => 'str boom', 'str boom'],
    ['數字', () => 42, '42'],
    ['沒有訊息之Error', () => new Error(''), 'unknown error'],
    ['沒有訊息而有cause之Error', () => new Error('', { cause: new Error('inner cause') }), 'inner cause'],
    ['有訊息且有cause之Error', () => new Error('outer boom', { cause: new Error('inner cause') }), 'outer boom'],
    ['空字串', () => '', 'unknown error'],
    ['null', () => null, 'unknown error'],
    ['undefined', () => undefined, 'unknown error'],
    ['NaN', () => NaN, 'unknown error'],
    ['空物件', () => ({}), '{}'],
    ['沒有訊息之物件', () => ({ code: 'X' }), '{"code":"X"}'],
    ['訊息為數字之物件', () => ({ message: 5 }), '5'],
    ['陣列', () => [1, 2], '[1,2]'],
    ['沒有原型之物件', () => Object.create(null), '{}'],
    ['message讀取即拋錯之物件', () => ({ get message() { throw new Error('inner accessor') } }), 'unknown error', '[Getter/Setter]'], // eslint-disable-line
    ['已撤銷之Proxy', mkRevoked, 'unknown error', '***'],
]


describe('unit-errmsg', function() {
    let n = 0
    let opened = []

    before(function() {
        fs.rmSync(dirBase, { recursive: true, force: true })
        fs.mkdirSync(dirBase, { recursive: true })
    })
    after(async function() {
        for (let wo of opened) {
            await wo.close()
        }
        fs.rmSync(dirBase, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //mkWo, 建立實例, 並記錄error事件與診斷輸出之標籤
    let mkWo = (Ctor) => {
        let labels = []
        let evs = []
        let wo = Ctor({ url: `${dirBase}/d${++n}`, db: 'worm', cl: 't', funLog: (label) => labels.push(label) })
        opened.push(wo)
        wo.on('error', (mode, data, msg) => evs.push([mode, msg]))
        return { wo, evs, labels }
    }

    describe('整批性之失敗: 使用端之toJSON拋出任意值', function() {
        for (let fn of ['insert', 'insertBulk', 'save']) {
            for (let [name, mk, msg, msgWhole = msg] of VALUES) {
                it(`${fn}, ${name}: reject, error事件恰一次, 訊息為${JSON.stringify(msgWhole)}`, async function() {
                    let { wo, evs, labels } = mkWo(WOrm)
                    class Row {
                        constructor() {
                            this.id = 'a'
                        }

                        toJSON() {
                            throw mk()
                        }
                    }
                    let r = await settle(wo[fn]([new Row()]))
                    assert.equal(r.isRej, true)
                    assert.deepEqual(evs, [[fn, msgWhole]])
                    assert.deepEqual(labels, [])
                    assert.deepEqual(await wo.select(), [])
                })
            }
        }
    })

    //逐筆處理內沒有使用端或後端之程式可拋錯, 公開介面走不到逐筆err為外來值之情形; 秘密只有儲存路徑(只用於診斷輸出), 亦無從宣告密碼.
    //故以src之原文產生變體, 只換三個匯入: 秘密清單另加一個密碼, 取列內容(save)與主鍵檢核(del)之函數可指定拋出之值
    describe('逐筆err為外來值, 與宣告之密碼恰為固定詞彙或其部分者(變體)', function() {
        let WOrmV = null
        let seam = { pw: '', at: '', nth: 0, mk: null }

        before(async function() {
            let dirVar = `${dirBase}/variant`
            fs.mkdirSync(dirVar)
            for (let f of fs.readdirSync(dirSrc)) {
                fs.copyFileSync(new URL(f, dirSrc), `${dirVar}/${f}`)
            }
            let src = fs.readFileSync(new URL('WOrmLevel.mjs', dirSrc), 'utf8')
            for (let [a, b] of [
                ['\'wsemi/src/getDiagSecrets.mjs\'', '\'./seamSecrets.mjs\''],
                ['\'wsemi/src/chkOrmStr.mjs\'', '\'./seamChkOrmStr.mjs\''],
                ['\'./toJsonRow.mjs\'', '\'./seamToJsonRow.mjs\''],
            ]) {
                assert.equal(src.split(a).length - 1, 1, `${a}應恰匯入一次`)
                src = src.replace(a, () => b)
            }
            fs.writeFileSync(`${dirVar}/WOrmLevel.mjs`, src)
            fs.writeFileSync(`${dirVar}/seamSecrets.mjs`, [
                'import getDiagSecrets from \'wsemi/src/getDiagSecrets.mjs\'',
                'export default (src, opt) => getDiagSecrets({ ...src, password: globalThis.__errmsgSeam.pw }, opt)',
                '',
            ].join('\n'))
            for (let [f, from] of [['chkOrmStr', 'wsemi/src/chkOrmStr.mjs'], ['toJsonRow', './toJsonRow.mjs']]) {
                fs.writeFileSync(`${dirVar}/seam${f[0].toUpperCase()}${f.slice(1)}.mjs`, [
                    `import f from '${from}'`,
                    'export default (...args) => {',
                    '    let s = globalThis.__errmsgSeam',
                    `    if (s.at === '${f}' && --s.nth === 0) {`,
                    '        throw s.mk()',
                    '    }',
                    '    return f(...args)',
                    '}',
                    '',
                ].join('\n'))
            }
            globalThis.__errmsgSeam = seam
            WOrmV = (await import(pathToFileURL(path.resolve(dirVar, 'WOrmLevel.mjs')).href)).default
        })
        after(function() {
            delete globalThis.__errmsgSeam
        })
        afterEach(function() {
            Object.assign(seam, { pw: '', at: '', nth: 0, mk: null })
        })

        //SITES, 各操作拋出之處; nth為第幾次呼叫時拋出(del於逐筆之前先檢核一次, 供一次取回現值)
        let SITES = [
            { name: 'save(新增)', fn: 'save', at: 'toJsonRow', nth: 1, hasRow: false },
            { name: 'save(更新)', fn: 'save', at: 'toJsonRow', nth: 1, hasRow: true },
            { name: 'del', fn: 'del', at: 'chkOrmStr', nth: 2, hasRow: true },
        ]
        let runItem = async (site, pw, mk) => {
            seam.pw = pw
            let { wo, evs, labels } = mkWo(WOrmV)
            if (site.hasRow) {
                await wo.insert({ id: 'a', v: 1 })
            }
            Object.assign(seam, { at: site.at, nth: site.nth, mk })
            let r = await settle(wo[site.fn]([{ id: 'a', v: 2 }]))
            seam.at = ''
            assert.equal(r.isRej, undefined, `應resolve逐筆結果: ${r.err?.message}`)
            assert.deepEqual(labels, [])
            return { item: r.val[0], evs, rows: await wo.select() }
        }

        for (let site of SITES) {
            for (let [name, mk, msg] of VALUES) {
                it(`${site.name}, ${name}: 逐筆err與error事件之訊息皆為${JSON.stringify(msg)}, 資料不變`, async function() {
                    let { item, evs, rows } = await runItem(site, '', mk)
                    assert.deepEqual([item.n, item.ok, item.err], [1, 0, msg])
                    assert.deepEqual(evs, [[site.fn, msg]])
                    assert.deepEqual(rows, site.hasRow ? [{ id: 'a', v: 1 }] : [])
                })
            }
        }

        for (let pw of ['error', 'Error', 'null', 'unknown', 'unknown error']) {
            let KINDS = [
                ['沒有訊息之Error', () => new Error(''), 'unknown error'],
                ['null', () => null, 'unknown error'],
                ['訊息含密碼之Error', () => new Error(`denied for ${pw}`), 'denied for ***'], //對照: 宣告之密碼有效, 外來值之訊息照常遮罩
            ]
            for (let [name, mk, msg] of KINDS) {
                for (let site of SITES) {
                    it(`密碼${pw}, ${site.name}, ${name}: 訊息為${JSON.stringify(msg)}`, async function() {
                        let { item, evs } = await runItem(site, pw, mk)
                        assert.equal(item.err, msg)
                        assert.deepEqual(evs, [[site.fn, msg]])
                    })
                }
                for (let fn of ['insert', 'insertBulk']) {
                    it(`密碼${pw}, ${fn}, ${name}: error事件之訊息為${JSON.stringify(msg)}`, async function() {
                        seam.pw = pw
                        let { wo, evs } = mkWo(WOrmV)
                        Object.assign(seam, { at: 'toJsonRow', nth: 1, mk })
                        let r = await settle(wo[fn]([{ id: 'a', v: 2 }]))
                        assert.equal(r.isRej, true)
                        assert.deepEqual(evs, [[fn, msg]])
                    })
                }
            }
        }

        it('本套件自身之錯誤含密碼之文字者原樣: 逐筆err與error事件', async function() {
            seam.pw = 'surrogate'
            let { wo, evs } = mkWo(WOrmV)
            let msg = 'invalid id: string contains lone surrogate at [data[0].id]'
            let rs = await wo.save([{ id: 'a\uD800' }])
            assert.equal(rs[0].err, msg)
            await assert.rejects(wo.insert([{ id: 'a\uD800' }]), { message: msg })
            assert.deepEqual(evs, [['save', msg], ['insert', msg]])
        })
    })

})
