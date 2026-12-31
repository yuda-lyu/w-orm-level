import assert from 'assert/strict'
import { mkStore } from './tools/mkStore.mjs'


//rulebook R-ROWKEY-01: 帶toJSON之列存入其輸出, 該輸出須保有同一主鍵, 否則insert、insertBulk整批拒絕, save該筆ok為0
//rulebook R-BIGINT-01: 含BigInt之寫入於入口整批拒絕, 不論是否需要寫入
//README〈各型別存入後之內容〉: 內建型別之值另掛之自有可列舉屬性
//  本檔與w-orm-lowdb、w-orm-level之同名檔內容相同


describe('unit-jsonrow', function() {
    let store = mkStore('jsonrow')
    before(store.init)
    after(store.clean)

    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        assert.ok(r.err instanceof Error)
        return r.err.message
    }
    let all = async (wo) => (await wo.select()).sort((a, b) => (a.id < b.id ? -1 : 1))
    let WRITES = ['insert', 'insertBulk', 'save']

    describe('toJSON之輸出', function() {

        //KINDS, 帶toJSON之列之兩種給法: 類別實例, 與自有toJSON函數之物件
        let KINDS = {
            '類別實例': (f) => {
                class Row {

                    toJSON() {
                        return f()
                    }

                }
                return Object.assign(new Row(), { id: 'a', v: 1 })
            },
            '自有toJSON函數之物件': (f) => ({ id: 'a', v: 1, toJSON: f }),
        }

        //OTHERS, 沒有同一主鍵之輸出
        let OTHERS = {
            '另一主鍵': () => ({ id: 'other', v: 2 }),
            '沒有主鍵': () => ({ v: 2 }),
            '主鍵為數字': () => ({ id: 5 }),
            '主鍵為null': () => ({ id: null }),
            '主鍵為繼承': () => Object.assign(Object.create({ id: 'a' }), { v: 2 }),
            '空物件': () => ({}),
            '陣列': () => ['a'],
            '字串': () => 'a',
            'null': () => null,
            'undefined': () => undefined,
            '函數': () => () => 1,
        }

        for (let [kind, mkRow] of Object.entries(KINDS)) {
            for (let fn of WRITES) {
                it(`${fn}: ${kind}之輸出沒有同一主鍵者拒絕, 資料庫不變`, async function() {
                    for (let [name, f] of Object.entries(OTHERS)) {
                        let { wo, evs } = await store.mk()
                        await wo.insert({ id: 'other', v: 0 })
                        evs.length = 0
                        let msg = `can not ${fn} by data[1] whose toJSON does not keep the id`
                        let rows = [{ id: 'ok', v: 0 }, mkRow(f)]
                        if (fn !== 'save') {
                            assert.equal(await rej(wo[fn](rows)), msg, name)
                            assert.deepEqual(evs.map((v) => [v[0], v[1], v[2].map((r) => r.id), v[3]]), [['error', fn, ['ok', 'a'], msg]], name)
                            assert.deepEqual(await all(wo), [{ id: 'other', v: 0 }], name)
                            continue
                        }
                        assert.deepEqual(await wo.save(rows), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }, { n: 1, nInserted: 0, nModified: 0, ok: 0, err: msg }], name)
                        assert.deepEqual(evs.map((v) => [v[0], v[1], v[2].map((r) => r.id)]), [['error', 'save', ['a']], ['change', 'insert', ['ok']], ['change', 'save', ['ok', 'a']]], name)
                        assert.equal(evs[0][3], msg)
                        assert.deepEqual(await all(wo), [{ id: 'ok', v: 0 }, { id: 'other', v: 0 }], name)
                    }
                })

                it(`${fn}: ${kind}之輸出保有同一主鍵者存入該輸出, 檢查與存入為同一份, toJSON只執行一次`, async function() {
                    let { wo } = await store.mk()
                    let n = 0
                    await wo[fn](mkRow(() => {
                        n++
                        return n === 1 ? { id: 'a', v: 2, w: { x: 1 } } : { id: 'other' }
                    }))
                    assert.equal(n, 1)
                    assert.deepEqual(await wo.select(), [{ id: 'a', v: 2, w: { x: 1 } }])
                    assert.deepEqual(await wo.selectByPk('a'), { id: 'a', v: 2, w: { x: 1 } })
                    assert.deepEqual(await wo.save({ id: 'a', v: 3 }), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                    assert.deepEqual(await wo.del({ id: 'a' }), [{ n: 1, nDeleted: 1, ok: 1 }])
                    assert.deepEqual(await wo.select(), [])
                })
            }
        }

        it('insert: 主鍵已存在而不寫入之列亦須檢查', async function() {
            let { wo } = await store.mk()
            await wo.insert({ id: 'a', v: 0 })
            assert.equal(await rej(wo.insert(KINDS['類別實例'](() => ({ id: 'other' })))), 'can not insert by data[0] whose toJSON does not keep the id')
            assert.deepEqual(await wo.select(), [{ id: 'a', v: 0 }])
        })

        it('save更新既有之列: 自有toJSON函數之輸出沒有同一主鍵者該筆ok為0而原列不變; 有者存入該輸出; 類別實例只取其自有欄位', async function() {
            let { wo } = await store.mk()
            await wo.insert({ id: 'a', v: 0, k: 1 })
            let own = KINDS['自有toJSON函數之物件']
            assert.deepEqual(await wo.save(own(() => ({ id: 'other' }))), [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: 'can not save by data[0] whose toJSON does not keep the id' }])
            assert.deepEqual(await wo.select(), [{ id: 'a', v: 0, k: 1 }])
            let n = 0
            assert.deepEqual(await wo.save(own(() => {
                n++
                return n === 1 ? { id: 'a', v: 5 } : { id: 'other' }
            })), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
            assert.deepEqual([n, await wo.select()], [1, [{ id: 'a', v: 5 }]])
            await wo.save(KINDS['類別實例'](() => ({ id: 'other' })))
            assert.deepEqual(await wo.select(), [{ id: 'a', v: 1 }])
        })

        it('save更新既有之列: 自有欄位與庫內相同而只有自有toJSON函數之輸出不同者, 仍依其輸出處理', async function() {
            let own = KINDS['自有toJSON函數之物件']
            let MSG = 'can not save by data[0] whose toJSON does not keep the id'
            let boom = () => {
                throw new Error('tojson-boom')
            }
            for (let [f, res, rows] of [
                [() => ({ id: 'a', v: 999 }), { n: 1, nInserted: 0, nModified: 1, ok: 1 }, [{ id: 'a', v: 999 }]],
                [() => ({ id: 'other' }), { n: 1, nInserted: 0, nModified: 0, ok: 0, err: MSG }, [{ id: 'a', v: 1 }]],
                [boom, null, [{ id: 'a', v: 1 }]],
            ]) {
                let { wo } = await store.mk()
                await wo.insert({ id: 'a', v: 1 })
                if (res === null) {
                    assert.equal(await rej(wo.save(own(f))), 'tojson-boom')
                }
                else {
                    assert.deepEqual(await wo.save(own(f)), [res])
                }
                assert.deepEqual(await wo.select(), rows)
            }
        })

        describe('save更新既有之列, 列自有toJSON函數: 只執行一次, 以其輸出判定是否變更並存入同一份', function() {
            let ROW = { id: 'a', v: 1, t: '1970-01-01T00:00:00.000Z' }
            let MSG = 'can not save by data[0] whose toJSON does not keep the id'
            let same = { n: 1, nInserted: 0, nModified: 0, ok: 1 }
            let mod = { n: 1, nInserted: 0, nModified: 1, ok: 1 }
            let bad = { n: 1, nInserted: 0, nModified: 0, ok: 0, err: MSG }

            //ONES, 單筆: [自有欄位, toJSON, 該筆結果(RegExp為整批拒絕之訊息), 其後之列]
            let ONES = {
                '輸出與現值相同': [{ v: 1 }, () => ({ ...ROW }), same, ROW],
                '輸出與現值相同, 自有欄位不同': [{ v: 99, z: 1 }, () => ({ ...ROW }), same, ROW],
                '輸出與現值相同, 只有鍵序不同': [{ v: 1 }, () => ({ t: ROW.t, v: 1, id: 'a' }), same, ROW],
                '輸出經JSON存入後始與現值相同': [{ v: 1 }, () => ({ ...ROW, t: new Date(0), u: undefined, f: () => 1 }), same, ROW],
                '輸出為合併後之自有欄位, 與現值相同': [{ v: 1 }, function() {
                    let { toJSON, ...r } = this
                    return r
                }, same, ROW],
                '輸出為合併後之自有欄位, 與現值不同': [{ v: 2 }, function() {
                    let { toJSON, ...r } = this
                    return r
                }, mod, { ...ROW, v: 2 }],
                '輸出與現值不同': [{ v: 1 }, () => ({ id: 'a', v: 5 }), mod, { id: 'a', v: 5 }],
                '輸出之主鍵不同': [{ v: 1 }, () => ({ ...ROW, id: 'other' }), bad, ROW],
                '輸出沒有主鍵': [{ v: 1 }, () => ({ v: 1, t: ROW.t }), bad, ROW],
                '輸出為undefined': [{ v: 1 }, () => undefined, bad, ROW],
                '拋錯': [{ v: 1 }, () => {
                    throw new Error('tojson-boom')
                }, /^tojson-boom$/, ROW],
                '輸出含BigInt': [{ v: 1 }, () => ({ ...ROW, b: 5n }), /BigInt/, ROW],
            }
            for (let [name, [own, f, want, row]] of Object.entries(ONES)) {
                it(name, async function() {
                    let { wo, evs } = await store.mk()
                    await wo.insert(ROW)
                    evs.length = 0
                    let n = 0
                    let toJSON = function() {
                        n++
                        return f.call(this)
                    }
                    let p = wo.save({ id: 'a', ...own, toJSON })
                    if (want instanceof RegExp) {
                        assert.match(await rej(p), want)
                        assert.deepEqual(evs.map((v) => [v[0], v[1]]), [['error', 'save']])
                    }
                    else {
                        assert.deepEqual(await p, [want])
                        assert.deepEqual(evs.map((v) => [v[0], v[1]]), want.ok === 1 ? [['change', 'save']] : [['error', 'save'], ['change', 'save']])
                    }
                    assert.equal(n, 1)
                    assert.deepEqual(await wo.select(), [row])
                })
            }

            //PAIRS, 同批兩筆同主鍵: [二筆之輸出, 各筆[nInserted, nModified, ok](主鍵已存在者, 不存在者), 其後之列]
            let PAIRS = {
                '後筆之輸出與前筆所存者相同': [[{ id: 'a', v: 7 }, { id: 'a', v: 7 }], [[0, 1, 1], [0, 0, 1]], [[1, 0, 1], [0, 0, 1]], { id: 'a', v: 7 }],
                '後筆之輸出與前筆所存者不同': [[{ id: 'a', v: 7 }, { id: 'a', v: 8 }], [[0, 1, 1], [0, 1, 1]], [[1, 0, 1], [0, 1, 1]], { id: 'a', v: 8 }],
                '前筆之輸出與現值相同': [[ROW, { id: 'a', v: 8 }], [[0, 0, 1], [0, 1, 1]], [[1, 0, 1], [0, 1, 1]], { id: 'a', v: 8 }],
                '後筆之輸出沒有同一主鍵': [[{ id: 'a', v: 7 }, { id: 'b', v: 7 }], [[0, 1, 1], [0, 0, 0]], [[1, 0, 1], [0, 0, 0]], { id: 'a', v: 7 }],
            }
            for (let [name, [outs, wantUpd, wantNew, row]] of Object.entries(PAIRS)) {
                for (let existed of [true, false]) {
                    it(`同批兩筆同主鍵, 主鍵${existed ? '已存在' : '不存在'}: ${name}`, async function() {
                        let { wo } = await store.mk()
                        if (existed) {
                            await wo.insert(ROW)
                        }
                        let ns = [0, 0]
                        let mkOut = (out, i) => () => {
                            ns[i]++
                            return out
                        }
                        let r = await wo.save(outs.map((out, i) => ({ id: 'a', v: 1, toJSON: mkOut(out, i) })))
                        assert.deepEqual(r.map((v) => [v.nInserted, v.nModified, v.ok]), existed ? wantUpd : wantNew)
                        assert.deepEqual(ns, [1, 1])
                        assert.deepEqual(await wo.select(), [row])
                    })
                }
            }

            it('對照: 類別原型上之toJSON不執行, 以自有欄位判定', async function() {
                let { wo } = await store.mk()
                await wo.insert({ id: 'a', v: 1 })
                let n = 0
                let mk = (v) => Object.assign(KINDS['類別實例'](() => {
                    n++
                    return { id: 'a', v: 9 }
                }), { v })
                assert.deepEqual(await wo.save(mk(1)), [same])
                assert.deepEqual(await wo.save(mk(2)), [mod])
                assert.deepEqual([n, await wo.select()], [0, [{ id: 'a', v: 2 }]])
            })
        })

        it('save同批同主鍵: 前筆須寫入而無法序列化者, 不論後筆是否取代其欄位, 皆以前筆之原錯誤整批拒絕, 資料庫不變', async function() {
            let cyc = {}
            cyc.self = cyc
            let boom = () => {
                throw new Error('tojson-boom')
            }
            let FIRSTS = {
                '自有toJSON拋錯': [() => ({ id: 'a', v: 2, toJSON: boom }), /^tojson-boom$/],
                '原型之toJSON拋錯': [() => KINDS['類別實例'](boom), /^tojson-boom$/, true],
                '自有toJSON之輸出含BigInt': [() => ({ id: 'a', v: 2, toJSON: () => ({ id: 'a', v: 5n }) }), /BigInt/],
                '欄位之toJSON拋錯': [() => ({ id: 'a', o: { toJSON: boom } }), /^tojson-boom$/],
                '循環參照之欄位': [() => ({ id: 'a', o: cyc }), /circular/],
            }
            let LATERS = {
                '取代toJSON與欄位': { id: 'a', v: 3, o: 1, toJSON: null },
                '另一可序列化之toJSON': { id: 'a', o: 1, toJSON: () => ({ id: 'a', v: 4 }) },
                '其他欄位': { id: 'a', z: 1 },
            }
            for (let existed of [false, true]) {
                for (let [n1, [mk, msg, bNew]] of Object.entries(FIRSTS)) {
                    if (existed && bNew) {
                        continue //更新時不使用原型之toJSON
                    }
                    for (let [n2, later] of Object.entries(LATERS)) {
                        let name = `${existed} ${n1} ${n2}`
                        let { wo, evs } = await store.mk()
                        await wo.insert({ id: existed ? 'a' : 'k', v: 1 })
                        let before = await wo.select()
                        evs.length = 0
                        assert.match(await rej(wo.save([{ id: 'b' }, mk(), later])), msg, name)
                        assert.deepEqual(evs.map((v) => [v[0], v[1], v[2].length]), [['error', 'save', 3]], name)
                        assert.deepEqual(await wo.select(), before, name)
                    }
                }
            }
        })

        it('對照: save同批同主鍵, 前筆不須寫入(內容相同)或該筆失敗(主鍵不同)者, 後筆照常處理', async function() {
            let { wo } = await store.mk()
            await wo.insert({ id: 'a', v: 1 })
            let r = await wo.save([{ id: 'a', v: 1 }, { id: 'a', toJSON: () => ({ id: 'other' }) }, { id: 'a', v: 2 }])
            assert.deepEqual(r.map((v) => [v.nModified, v.ok]), [[0, 1], [0, 0], [1, 1]])
            assert.deepEqual(await wo.select(), [{ id: 'a', v: 2 }])
        })

        it('save同批同主鍵: 後筆依前筆存入之內容處理, 被拒之前筆不影響後筆', async function() {
            let { wo } = await store.mk()
            let own = KINDS['自有toJSON函數之物件']
            let r = await wo.save([own(() => ({ id: 'other' })), own(() => ({ id: 'a', v: 7 })), { id: 'a', z: 1 }, own(() => ({ id: 'a', v: 8 })), { id: 'a', y: 2 }])
            assert.deepEqual(r.map((v) => [v.nInserted, v.nModified, v.ok]), [[0, 0, 0], [1, 0, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])
            assert.deepEqual(await wo.select(), [{ id: 'a', v: 8, y: 2 }])
        })

        it('save同批同主鍵: 後筆合併者為處理該筆當時前筆之輸出, 欄位之toJSON其後改變者不影響', async function() {
            for (let existed of [false, true]) {
                let { wo } = await store.mk()
                if (existed) {
                    await wo.insert({ id: 'a' })
                }
                let when = 'early'
                let late = {
                    toJSON: () => {
                        when = 'late'
                        return 1
                    }
                }
                await wo.save([{ id: 'a', o: { toJSON: () => when } }, { id: 'a', k: late }])
                assert.deepEqual(await wo.select(), [{ id: 'a', o: 'early', k: 1 }], `existed ${existed}`)
            }
        })

        it('不寫入者不檢查: save未命中而不插入', async function() {
            let { wo, evs } = await store.mk()
            assert.deepEqual(await wo.save(KINDS['類別實例'](() => ({ id: 'other' })), { autoInsert: false }), [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }])
            assert.deepEqual([evs.map((v) => v[0]), await wo.select()], [['change'], []])
        })

        for (let [kind, mkRow] of Object.entries(KINDS)) {
            it(`對照: ${kind}之toJSON拋錯或輸出不能存入者, 須寫入時以原錯誤整批拒絕, 不須寫入時不受影響`, async function() {
                let boom = new Error('tojson-boom')
                let cases = {
                    '拋錯': [() => {
                        throw boom
                    }, 'tojson-boom'],
                    'BigInt': [() => ({ id: 'a', v: 5n }), 'Do not know how to serialize a BigInt'],
                }
                for (let [name, [f, msg]] of Object.entries(cases)) {
                    let { wo, evs } = await store.mk()
                    for (let fn of WRITES) {
                        evs.length = 0
                        assert.equal(await rej(wo[fn]([{ id: 'n' }, mkRow(f)])), msg, `${name} ${fn}`)
                        assert.deepEqual(evs.map((v) => [v[0], v[1], v[2].length, v[3]]), [['error', fn, 2, msg]])
                        assert.deepEqual(await wo.select(), [])
                    }
                    await wo.insert({ id: 'a', v: 0 })
                    assert.deepEqual(await wo.insert(mkRow(f)), { n: 1, nInserted: 0, ok: 1 }, name)
                    assert.equal(await rej(wo.insertBulk(mkRow(f))), 'can not insertBulk by existed id[a]', name)
                    assert.deepEqual(await wo.save({ ...mkRow(f), id: 'b' }, { autoInsert: false }), [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }])
                    assert.deepEqual(await wo.select(), [{ id: 'a', v: 0 }])
                }
            })
        }
    })

    describe('BigInt', function() {
        let MSG = 'Do not know how to serialize a BigInt'
        let VALS = {
            '欄位值': () => 5n,
            '包裝物件': () => Object(5n),
            '巢狀物件內': () => ({ p: { q: 5n } }),
            '陣列內': () => [1, [5n]],
            'BigInt64Array': () => new BigInt64Array([5n]),
            'BigUint64Array': () => new BigUint64Array([5n]),
        }
        for (let [name, mkVal] of Object.entries(VALS)) {
            it(`${name}: 不論是否需要寫入, insert、insertBulk、save皆整批拒絕, error事件恰一次, 資料庫不變`, async function() {
                let { wo, evs } = await store.mk()
                await wo.insert({ id: 'k0', v: 1 })
                let ps = {
                    '主鍵已存在而不寫入': ['insert', () => wo.insert({ id: 'k0', v: mkVal() })],
                    '新列': ['insert', () => wo.insert([{ id: 'a' }, { id: 'b', v: mkVal() }])],
                    'insertBulk': ['insertBulk', () => wo.insertBulk([{ id: 'a' }, { id: 'b', v: mkVal() }])],
                    'insertBulk主鍵已存在': ['insertBulk', () => wo.insertBulk([{ id: 'k0', v: mkVal() }])],
                    'save未命中而不插入': ['save', () => wo.save({ id: 'b', v: mkVal() }, { autoInsert: false })],
                    'save更新': ['save', () => wo.save([{ id: 'a' }, { id: 'k0', v: mkVal() }])],
                    'save後筆覆蓋': ['save', () => wo.save([{ id: 'k0', v: mkVal() }, { id: 'k0', v: 1 }])],
                }
                for (let [key, [fn, f]] of Object.entries(ps)) {
                    evs.length = 0
                    assert.equal(await rej(f()), MSG, key)
                    assert.deepEqual(evs.map((v) => [v[0], v[1], v[3]]), [['error', fn, MSG]], key)
                    assert.ok(evs[0][2].length > 0, key)
                    assert.deepEqual(await wo.select(), [{ id: 'k0', v: 1 }], key)
                }
            })
        }

        //CELLS, 原型有toJSON之列: [是否更新, 輸出是否含BigInt, 自有欄位是否含BigInt, 存入之v(null為整批拒絕)]
        //新增時存入toJSON之輸出, 更新時存入以自有欄位合併所得者而不使用原型之toJSON, 故只看實際存入者是否含BigInt
        let CELLS = [
            [false, false, false, 'out'],
            [false, false, true, 'out'],
            [false, true, false, null],
            [false, true, true, null],
            [true, false, false, 'own'],
            [true, false, true, null],
            [true, true, false, 'own'],
            [true, true, true, null],
        ]
        for (let [bUpd, bOut, bOwn, want] of CELLS) {
            it(`save: 原型有toJSON之列, ${bUpd ? '更新' : '新增'}, 輸出${bOut ? '含' : '不含'}BigInt, 自有欄位${bOwn ? '含' : '不含'}BigInt: ${want === null ? '整批拒絕, 後筆取代該欄者亦同' : '存入'}`, async function() {
                class Row {

                    constructor() {
                        this.id = 'a'
                        this.v = bOwn ? 5n : 'own'
                    }

                    toJSON() {
                        return { id: 'a', v: bOut ? 5n : 'out' }
                    }

                }
                for (let laters of [[], [{ id: 'a', v: 'later' }]]) {
                    let { wo, evs } = await store.mk()
                    await wo.insert({ id: bUpd ? 'a' : 'k', v: 0 })
                    evs.length = 0
                    let rows = [{ id: 'b' }, new Row(), ...laters]
                    if (want === null) {
                        assert.equal(await rej(wo.save(rows)), MSG)
                        assert.deepEqual(evs.map((v) => [v[0], v[1], v[2].length, v[3]]), [['error', 'save', rows.length, MSG]])
                        assert.deepEqual(await wo.select(), [{ id: bUpd ? 'a' : 'k', v: 0 }])
                        continue
                    }
                    assert.deepEqual((await wo.save(rows)).map((v) => v.ok), rows.map(() => 1))
                    assert.deepEqual(await wo.selectByPk('a'), { id: 'a', v: laters.length > 0 ? 'later' : want })
                }
            })
        }

        it('save: 同批有二筆無法序列化者, 回報批次內最先者之錯誤: 更新時自有欄位含BigInt之類別實例, 先於被後筆取代之循環參照', async function() {
            class Row {

                constructor(v) {
                    this.id = 'a'
                    this.v = v
                }

                toJSON() {
                    return { id: 'a', v: 'out' }
                }

            }
            let cyc = {}
            cyc.self = cyc
            let ps = {
                'BigInt在前': [[new Row(5n), { id: 'c', o: cyc }, { id: 'c', o: 1 }], /BigInt/],
                '循環參照在前': [[{ id: 'c', o: cyc }, { id: 'c', o: 1 }, new Row(5n)], /circular/],
            }
            for (let [name, [rows, msg]] of Object.entries(ps)) {
                let { wo } = await store.mk()
                await wo.insert({ id: 'a', v: 0 })
                assert.match(await rej(wo.save(rows)), msg, name)
                assert.deepEqual(await wo.select(), [{ id: 'a', v: 0 }], name)
            }
        })

        it('save: 已判為該筆失敗之列(主鍵不是字串、文字不良構)不寫入, 其BigInt不使整批拒絕, 其餘之列照常存入', async function() {
            let { wo } = await store.mk()
            let r = await wo.save([{ id: 5n }, { id: 5, v: 5n }, { id: 'a', s: '\uD800', v: 5n }, { id: 'b', v: 1 }])
            assert.deepEqual(r.map((v) => v.ok), [0, 0, 0, 1])
            assert.deepEqual(await wo.select(), [{ id: 'b', v: 1 }])
        })

        it('對照: 不寫入JSON之處(Map內、del之欄位)不檢; 使用端定義了BigInt之toJSON者照其輸出存入; 循環參照仍為既有之錯誤', async function() {
            let { wo } = await store.mk()
            await wo.insert({ id: 'a', m: new Map([['k', 5n]]) })
            assert.deepEqual(await wo.select(), [{ id: 'a', m: {} }])
            assert.deepEqual(await wo.del({ id: 'a', v: 5n }), [{ n: 1, nDeleted: 1, ok: 1 }])
            BigInt.prototype.toJSON = function() { // eslint-disable-line no-extend-native
                return `${this}n`
            }
            try {
                await wo.insert({ id: 'b', v: 5n, o: Object(6n) })
                await wo.save({ id: 'b', v: 7n })
            }
            finally {
                delete BigInt.prototype.toJSON
            }
            assert.deepEqual(await wo.select(), [{ id: 'b', v: '7n', o: '6n' }])

            let c = { id: 'c' }
            c.self = c
            assert.match(await rej(wo.insert(c)), /circular/)

            //檢核只找BigInt而不提前序列化: 不需寫入者不因循環參照而拒絕
            assert.deepEqual(await wo.save(c, { autoInsert: false }), [{ n: 0, nModified: 0, nInserted: 0, ok: 1 }])

            //帶toJSON之物件由其輸出決定
            await wo.insert({ id: 'd', o: { v: 5n, toJSON: () => 'five' } })
            assert.equal((await wo.selectByPk('d')).o, 'five')
        })
    })

    describe('內建型別另掛之自有屬性', function() {

        //KEEPS, 存入另掛之自有可列舉屬性者; DROPS, 不存入者
        let KEEPS = {
            Map: () => new Map([['k', 1]]),
            Set: () => new Set([1]),
            RegExp: () => /a/,
            Error: () => new Error('m'),
            Blob: () => new Blob(['x']),
            File: () => new File(['x'], 'f'),
        }
        let DROPS = {
            ArrayBuffer: () => new ArrayBuffer(2),
            SharedArrayBuffer: () => new SharedArrayBuffer(2),
            DataView: () => new DataView(new ArrayBuffer(2)),
        }

        for (let fn of WRITES) {
            it(`${fn}: ${Object.keys(KEEPS).join('、')}存入該屬性, ${Object.keys(DROPS).join('、')}不存入; 沒有另掛者皆為{}`, async function() {
                let { wo } = await store.mk()
                for (let [name, mk] of Object.entries({ ...KEEPS, ...DROPS })) {
                    let extra = { code: 'E1', info: { n: 1 } }
                    await wo[fn]([{ id: `${name}0`, v: mk() }, { id: `${name}1`, v: Object.assign(mk(), extra) }])
                    assert.deepEqual((await wo.selectByPk(`${name}0`)).v, {}, name)
                    assert.deepEqual((await wo.selectByPk(`${name}1`)).v, name in KEEPS ? extra : {}, name)
                }
            })
        }

        it('存入之屬性與一般欄位同樣檢核: 範圍外之Date、不良構之文字、BigInt者拒絕; 系統錯誤之code、path照常存入', async function() {
            let { wo } = await store.mk()
            for (let [name, mk] of Object.entries(KEEPS)) {
                for (let bad of [new Date(8.64e15), '\uD800', 5n]) {
                    await rej(wo.insert({ id: 'a', v: Object.assign(mk(), { bad }) }))
                    assert.deepEqual(await wo.select(), [], `${name} ${String(bad)}`)
                }
            }
            await wo.insert({ id: 'e', v: Object.assign(new Error('m'), { code: 'ENOENT', path: 'p' }) })
            assert.deepEqual(await wo.select(), [{ id: 'e', v: { code: 'ENOENT', path: 'p' } }])
        })
    })

})
