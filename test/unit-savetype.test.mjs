import assert from 'assert/strict'
import { isDeepStrictEqual } from 'util'
import fs from 'fs'
import { Level } from 'level'
import WOrm from '../src/WOrmLevel.mjs'
import mergeRow from '../src/mergeRow.mjs'
import isSameJson from '../src/isSameJson.mjs'


//rulebook R-MERGETYPE-01: save之合併, 只有庫內之值與新值皆為一般物件或皆為陣列時往內合併, 其餘以新值整個取代
//rulebook R-AUTOINS-01: option.autoInsert僅嚴格等於false者不插入, 其餘一律視同true
//rulebook R-SAMEJSON-01: 內容相同以存入JSON後之內容比對, 含Date、NaN、Map等欄者同值再存不計為變更
//  每案使用全新資料庫資料夾, 寫入結果一律於關閉後以level直讀資料庫驗證


//save各筆之結果: 新增、更新、內容相同、未命中
let INS = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
let MOD = { n: 1, nInserted: 0, nModified: 1, ok: 1 }
let SAME = { n: 1, nInserted: 0, nModified: 0, ok: 1 }
let NONE = { n: 0, nInserted: 0, nModified: 0, ok: 1 }

//KINDS, 存入值之型別: mk產生該值, obj為輸入時視為一般物件者, always為同值再存仍計為變更者(編碼器改變其型別)
class Point {
    constructor() {
        this.x = 1
    }
}
let KINDS = {
    'an object': { mk: () => ({ p: 1 }), obj: true },
    'another object': { mk: () => ({ q: [1], p: 2 }), obj: true },
    'an empty object': { mk: () => ({}), obj: true },
    'an object without prototype': { mk: () => Object.assign(Object.create(null), { r: 1 }), obj: true },
    'an array': { mk: () => [1, 2] },
    'a longer array': { mk: () => [3, 4, 5] },
    'an empty array': { mk: () => [] },
    'a Date': { mk: () => new Date(1.7e12) },
    'a Buffer': { mk: () => Buffer.from([7, 8, 9]) },
    'a Uint8Array': { mk: () => new Uint8Array([4, 5]) },
    'a Float64Array': { mk: () => new Float64Array([1.5, 2.5]) },
    'a DataView': { mk: () => new DataView(new Uint8Array([1, 2]).buffer) },
    'a Map': { mk: () => new Map([['a', 1]]) },
    'a Set': { mk: () => new Set([1, 2]) },
    'a RegExp': { mk: () => /a/g },
    'a class instance': { mk: () => new Point() },
    'a string': { mk: () => 's' },
    'a number': { mk: () => 3 },
    'a boolean': { mk: () => false },
    'null': { mk: () => null },
}


describe('unit-savetype', function() {
    let url = './test/_tmp/savetype'
    let nCase = 0
    let wos = []

    //mk, 每案全新資料庫資料夾; raw為關閉後(LevelDB對資料夾為獨佔鎖)直讀資料庫所得之全部列(依主鍵排序), 並驗證各列存於其主鍵之下
    let mk = (opt = {}) => {
        nCase++
        let cl = `c${nCase}`
        let wo = WOrm({ url, db: 'worm', cl, ...opt })
        wos.push(wo)
        let evs = []
        wo.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
        wo.on('change', (mode, data, res) => evs.push(['change', mode, data, res]))
        let raw = async () => {
            await wo.close()
            let db = new Level(`${url}/worm/${cl}`, { valueEncoding: 'json' })
            let rows = []
            for await (let [k, v] of db.iterator()) {
                assert.equal(k, v.id)
                rows.push(v)
            }
            await db.close()
            return rows.sort((a, b) => (a.id < b.id ? -1 : 1))
        }
        return { wo, evs, raw }
    }

    before(function() {
        fs.rmSync(url, { recursive: true, force: true })
        fs.mkdirSync(url, { recursive: true })
    })
    after(async function() {
        for (let wo of wos) {
            await wo.close()
        }
        fs.rmSync(url, { recursive: true, force: true })
    })

    //byId, 直讀資料庫所得之列, 以主鍵為鍵
    let byId = (rows) => Object.fromEntries(rows.map((v) => [v.id, v]))

    //isObj, 讀回之值是否為一般物件
    let isObj = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

    //inward, 往內合併之應然值(各值僅一層): 陣列依索引, 物件依鍵
    let inward = (a, b) => (Array.isArray(a) ? a.map((v, i) => (i < b.length ? b[i] : v)).concat(b.slice(a.length)) : { ...a, ...b })

    //want, 庫內之值cur(讀回者)與新值(型別代號nb, 單獨存入另一列後讀回為alone)之應然值
    let want = (cur, nb, alone) => {
        let b = KINDS[nb].mk()
        if (Array.isArray(cur) && Array.isArray(b)) {
            return inward(cur, alone)
        }
        return isObj(cur) && KINDS[nb].obj ? inward(cur, alone) : alone
    }

    //同一值置於三處: 列之欄、巢狀物件之欄、陣列之元素
    let put3 = (id, mk) => ({ id, c: mk(), n: { c: mk() }, l: [mk()] })

    describe('R-MERGETYPE-01: save merges into a stored value only when both are plain objects or both are arrays', function() {

        for (let na of Object.keys(KINDS)) {
            let nbs = Object.keys(KINDS)

            it(`stored ${na}: every other kind of new value replaces it as if saved into a new row`, async function() {
                let c = mk()
                await c.wo.insert([...nbs.map((nb, i) => put3(`x${i}`, KINDS[na].mk)), ...nbs.map((nb, i) => put3(`y${i}`, KINDS[nb].mk))])
                let before = byId(await c.wo.select())
                let r = await c.wo.save(nbs.map((nb, i) => put3(`x${i}`, KINDS[nb].mk)))
                let after = byId(await c.raw())
                nbs.forEach((nb, i) => {
                    let cur = before[`x${i}`]
                    let alone = before[`y${i}`]
                    let w = { id: `x${i}`, c: want(cur.c, nb, alone.c), n: { c: want(cur.n.c, nb, alone.n.c) }, l: [want(cur.l[0], nb, alone.l[0])] }
                    assert.deepEqual(after[`x${i}`], w, `${na} -> ${nb}`)
                    let changed = !isDeepStrictEqual(w, cur)
                    if (changed || !KINDS[nb].always) {
                        assert.deepEqual(r[i], changed ? MOD : SAME, `${na} -> ${nb}: result`)
                    }
                })
            })

            it(`stored ${na}: two rows with one key in one call give the same as two calls`, async function() {
                let c = mk()
                for (let nb of nbs) {
                    let id = `s-${nb}`
                    let r1 = [...await c.wo.save(put3(id, KINDS[na].mk)), ...await c.wo.save(put3(id, KINDS[nb].mk)), ...await c.wo.save({ id, c: { z: 1 }, l: [[9]] })]
                    let r2 = await c.wo.save([put3(`t-${nb}`, KINDS[na].mk), put3(`t-${nb}`, KINDS[nb].mk), { id: `t-${nb}`, c: { z: 1 }, l: [[9]] }])
                    assert.deepEqual(r2, r1, `${na} -> ${nb}: result`)
                    //已有該列者, 同批各筆皆為更新
                    await c.wo.insert({ id: `u-${nb}` })
                    let r3 = await c.wo.save([put3(`u-${nb}`, KINDS[na].mk), put3(`u-${nb}`, KINDS[nb].mk), { id: `u-${nb}`, c: { z: 1 }, l: [[9]] }])
                    assert.deepEqual(r3, [MOD, ...r1.slice(1)], `${na} -> ${nb}: result, existing row`)
                }
                let rows = byId(await c.raw())
                for (let nb of nbs) {
                    assert.deepEqual({ ...rows[`t-${nb}`], id: '' }, { ...rows[`s-${nb}`], id: '' }, `${na} -> ${nb}`)
                    assert.deepEqual({ ...rows[`u-${nb}`], id: '' }, { ...rows[`s-${nb}`], id: '' }, `${na} -> ${nb}: existing row`)
                }
            })
        }

        it('the given rows are not changed', async function() {
            let c = mk()
            let mkRow = () => ({ id: 'a', o: { p: 1, l: [1, 2] }, l: [{ k: 1 }], b: Buffer.from([1, 2]) })
            let v1 = mkRow()
            let v2 = { id: 'a', o: { q: 2, l: [3] }, l: [{ m: 1 }], b: [5] }
            let s2 = JSON.stringify(v2)
            await c.wo.save([v1, v2])
            assert.deepEqual(v1, mkRow())
            assert.equal(JSON.stringify(v2), s2)
            assert.deepEqual(await c.raw(), [{ id: 'a', o: { p: 1, l: [3, 2], q: 2 }, l: [{ k: 1, m: 1 }], b: [5] }])
        })

    })

    describe('option.autoInsert of save', function() {

        for (let [nm, v] of [['undefined', undefined], ['null', null], ['0', 0], ['NaN', NaN], ['an empty string', ''], ['\'false\'', 'false'], ['new Boolean(false)', Object(false)], ['{}', {}], ['[]', []], ['true', true]]) {
            it(`${nm}: the default true, a row that does not exist is inserted`, async function() {
                let c = mk()
                assert.deepEqual(await c.wo.save({ id: 'a', x: 1 }, { autoInsert: v }), [INS])
                assert.deepEqual(await c.raw(), [{ id: 'a', x: 1 }])
            })
        }

        it('false: a row that does not exist is not inserted, an existing row is updated', async function() {
            let c = mk()
            await c.wo.insert({ id: 'b', x: 1 })
            assert.deepEqual(await c.wo.save([{ id: 'a', x: 1 }, { id: 'b', x: 2 }], { autoInsert: false }), [NONE, MOD])
            assert.deepEqual(await c.raw(), [{ id: 'b', x: 2 }])
        })

    })

    describe('mergeRow', function() {

        it('merges plain objects by key and arrays by index at any depth, everything else is replaced', function() {
            let d = new Date(0)
            assert.deepEqual(mergeRow({ a: { b: [1, { c: 1 }, 3] }, k: 1 }, { a: { b: [undefined, { d: 2 }] }, k: undefined }), { a: { b: [1, { c: 1, d: 2 }, 3] }, k: 1 })
            assert.deepEqual(mergeRow({ a: [1, 2] }, { a: { p: 1 } }), { a: { p: 1 } })
            assert.deepEqual(mergeRow({ a: { p: 1 } }, { a: [1] }), { a: [1] })
            assert.deepEqual(mergeRow({ a: { 0: 'x', 1: 'y', length: 2 } }, { a: [1] }), { a: [1] })
            assert.deepEqual(mergeRow({ a: d }, { a: {} }), { a: {} })
            assert.deepEqual(mergeRow({ a: new Map([['x', 1]]) }, { a: new Map([['y', 2]]) }), { a: new Map([['y', 2]]) })
            assert.deepEqual(mergeRow({ a: [1, 2, 3] }, { a: new Uint8Array([7]) }), { a: new Uint8Array([7]) })
            assert.deepEqual(mergeRow({ a: { p: 1 } }, { a: null }), { a: null })
            assert.deepEqual(mergeRow({}, { a: undefined }), { a: undefined })
            assert.deepEqual(mergeRow({ a: { p: 1 } }, { a: Object.assign(Object.create(null), { q: 2 }) }), { a: { p: 1, q: 2 } })
        })

        it('changes neither argument, also when one object is used in several places', function() {
            let s = { p: { q: 1 } }
            let vv = { a: s, b: s, l: [s] }
            let vIn = { a: { p: { r: 2 } }, l: [{ p: { t: 3 } }], n: { u: 1 } }
            let r = mergeRow(vv, vIn)
            assert.deepEqual(r, { a: { p: { q: 1, r: 2 } }, b: { p: { q: 1 } }, l: [{ p: { q: 1, t: 3 } }], n: { u: 1 } })
            assert.deepEqual(vv, { a: { p: { q: 1 } }, b: { p: { q: 1 } }, l: [{ p: { q: 1 } }] })
            assert.deepEqual(vIn, { a: { p: { r: 2 } }, l: [{ p: { t: 3 } }], n: { u: 1 } })
        })

    })

    describe('R-SAMEJSON-01: saving the same content again is no change, also for values that change when they are stored as JSON', function() {

        //CHANGING, 存入JSON後會改變之值: [名稱, 產生器, 另一個存入後不同之值]
        class Pt {
            constructor(x) {
                this.x = x
            }
        }
        class Js {
            constructor(x) {
                this.x = x
            }

            toJSON() {
                return { j: this.x }
            }
        }
        let CHANGING = [
            ['Date', () => new Date(1.7e12), () => new Date(1.7e12 + 1)],
            ['an invalid Date', () => new Date(NaN), () => new Date(0)],
            ['NaN', () => NaN, () => 1],
            ['Infinity', () => Infinity, () => 1],
            ['-0', () => -0, () => 1],
            ['Map', () => new Map([['a', 1]]), () => 1],
            ['Set', () => new Set([1]), () => 1],
            ['RegExp', () => /a/g, () => 1],
            ['Buffer', () => Buffer.from([1, 2]), () => Buffer.from([1, 3])],
            ['Float64Array', () => new Float64Array([1.5]), () => new Float64Array([2.5])],
            ['a function', () => () => 1, () => 1],
            ['a Symbol', () => Symbol('s'), () => 1],
            ['a class instance', () => new Pt(1), () => new Pt(2)],
            ['a class instance with toJSON', () => new Js(1), () => new Js(2)],
            ['URL', () => new URL('http://a.b/'), () => new URL('http://a.c/')],
            ['a Boolean object', () => Object(true), () => Object(false)],
        ]

        for (let [nm, mkv, mkOther] of CHANGING) {

            it(`${nm}: no change in a field, in a nested object and in an array`, async function() {
                let c = mk()
                let v = () => ({ id: 'a', f: mkv(), n: { f: mkv(), g: 1 }, l: [mkv(), 2] })
                assert.deepEqual(await c.wo.save(v()), [INS])
                assert.deepEqual(await c.wo.save(v()), [SAME])
                assert.deepEqual(await c.wo.save([v(), v()]), [SAME, SAME])
                let [{ id, ...rest }] = await c.wo.select()
                assert.deepEqual(await c.wo.save({ id, ...rest }), [SAME])
                assert.deepEqual(await c.wo.save([{ ...v(), id: 'b' }, { ...v(), id: 'b' }]), [INS, SAME])
                let rows = await c.raw()
                assert.deepEqual(rows, [JSON.parse(JSON.stringify(v())), JSON.parse(JSON.stringify({ ...v(), id: 'b' }))])
            })

            it(`${nm}: another value next to it is a change, and so is another value of it`, async function() {
                let c = mk()
                let v = () => ({ id: 'a', f: mkv(), k: 1 })
                await c.wo.save(v())
                assert.deepEqual(await c.wo.save({ ...v(), k: 2 }), [MOD])
                assert.deepEqual(await c.wo.save({ id: 'a', f: mkOther() }), [MOD])
                assert.deepEqual(await c.raw(), [JSON.parse(JSON.stringify({ id: 'a', f: mkOther(), k: 2 }))])
            })
        }

        it('content that cannot be stored still rejects', async function() {
            let c = mk()
            await c.wo.insert({ id: 'a', f: 1 })
            let r = await c.wo.save({ id: 'a', f: 5n }).then((v) => ({ v }), (err) => ({ err }))
            assert.ok('err' in r)
            assert.equal(c.evs.filter((v) => v[0] === 'error').length, 1)
            assert.deepEqual(await c.raw(), [{ id: 'a', f: 1 }])
        })

        it('content that cannot be stored, and is replaced by a later row with the same id: every row is serialized, so the call rejects', async function() {
            let c = mk()
            let rows = [{ id: 'a', f: 5n }, { id: 'a', g: 1 }, { id: 'a', f: 1 }]
            await assert.rejects(c.wo.save(rows), TypeError)
            assert.equal(c.evs.filter((v) => v[0] === 'error').length, 1)
            assert.deepEqual(await c.raw(), [])
        })

        it('isSameJson: fields that are not stored count as absent, the order of keys does not matter', function() {
            assert.equal(isSameJson({ a: 1, b: () => 1, c: undefined }, { a: 1 }), true)
            assert.equal(isSameJson({ a: { x: 1, y: new Date(0) } }, { a: { y: '1970-01-01T00:00:00.000Z', x: 1 } }), true)
            assert.equal(isSameJson({ a: NaN }, { a: null }), true)
            assert.equal(isSameJson({ a: null }, {}), false)
            assert.equal(isSameJson({}, { a: 1 }), false)
            assert.equal(isSameJson({ a: 1 }, { a: '1' }), false)
            assert.equal(isSameJson(JSON.parse('{"__proto__":{"x":1}}'), {}), false)
            assert.throws(() => isSameJson({ a: 5n }, { a: 5 }), TypeError)
        })

    })

})
