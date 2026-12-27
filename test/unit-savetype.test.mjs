import assert from 'assert/strict'
import { isDeepStrictEqual } from 'util'
import fs from 'fs'
import { Level } from 'level'
import WOrm from '../src/WOrmLevel.mjs'
import isSameJson from '../src/isSameJson.mjs'


//rulebook R-MERGETYPE-01: save更新既有之列, 有給之欄以新值整個取代而不往內合併, 未給之欄保留庫內之值
//rulebook R-AUTOINS-01: option.autoInsert僅嚴格等於false者不插入, 其餘可讀之值一律視同true(不可讀者整批拒絕, 見unit-align-readable)
//rulebook R-SAMEJSON-01: 內容相同以存入JSON後之內容比對, 含Date、NaN、Map等欄者同值再存不計為變更
//  每案使用全新資料庫資料夾, 寫入結果一律於關閉後以level直讀資料庫驗證


//save各筆之結果: 新增、更新、內容相同、未命中
let INS = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
let MOD = { n: 1, nInserted: 0, nModified: 1, ok: 1 }
let SAME = { n: 1, nInserted: 0, nModified: 0, ok: 1 }
let NONE = { n: 0, nInserted: 0, nModified: 0, ok: 1 }

//KINDS, 存入值之型別: mk產生該值, always為同值再存仍計為變更者(編碼器改變其型別)
//  陣列與物件各含彼此前段相同或鍵互為子集者, 往內合併與整個取代之結果因此不同
class Point {
    constructor() {
        this.x = 1
    }
}
let KINDS = {
    'an object': { mk: () => ({ p: 1 }) },
    'an object with more keys': { mk: () => ({ p: 1, q: [1], r: 2 }) },
    'an empty object': { mk: () => ({}) },
    'an object without prototype': { mk: () => Object.assign(Object.create(null), { r: 1 }) },
    'a nested object': { mk: () => ({ p: { a: 1, b: { c: 1, d: [1, 2] } } }) },
    'a nested object with fewer keys': { mk: () => ({ p: { b: { d: [1] } } }) },
    'an array': { mk: () => [1, 2] },
    'a longer array': { mk: () => [1, 2, 5] },
    'an empty array': { mk: () => [] },
    'an array of objects': { mk: () => [{ a: 1, b: 2 }, { a: 3 }] },
    'an array of objects with fewer keys': { mk: () => [{ a: 1 }] },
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

    //同一值置於三處: 列之欄、巢狀物件之欄(另有一個同層之鍵)、陣列之元素
    let put3 = (id, mk) => ({ id, c: mk(), n: { c: mk() }, l: [mk()] })

    describe('R-MERGETYPE-01: save replaces a given field as a whole and keeps the fields that are not given', function() {

        for (let na of Object.keys(KINDS)) {
            let nbs = Object.keys(KINDS)

            //應然值為新值單獨存入另一列後讀回者, 不取自被測之更新
            it(`stored ${na}: every kind of new value gives what it gives when saved into a new row`, async function() {
                let c = mk()
                await c.wo.insert([...nbs.map((nb, i) => ({ ...put3(`x${i}`, KINDS[na].mk), k: i })), ...nbs.map((nb, i) => put3(`y${i}`, KINDS[nb].mk))])
                let before = byId(await c.wo.select())
                let r = await c.wo.save(nbs.map((nb, i) => put3(`x${i}`, KINDS[nb].mk)))
                let after = byId(await c.raw())
                nbs.forEach((nb, i) => {
                    let w = { ...before[`y${i}`], id: `x${i}`, k: i }
                    assert.deepEqual(after[`x${i}`], w, `${na} -> ${nb}`)
                    let changed = !isDeepStrictEqual(w, before[`x${i}`])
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
                    await c.wo.insert({ ...put3(`y-${nb}`, KINDS[nb].mk), c: { z: 1 }, l: [[9]] })
                }
                let rows = byId(await c.raw())
                for (let nb of nbs) {
                    for (let p of ['s', 't', 'u']) {
                        assert.deepEqual({ ...rows[`${p}-${nb}`], id: '' }, { ...rows[`y-${nb}`], id: '' }, `${na} -> ${nb}: ${p}`)
                    }
                }
            })
        }

        it('an object with a key __wrapped__: saving it again is no change, another value is', async function() {
            let c = mk()
            let f = (v) => ({ __wrapped__: v, __actions__: [], d: new Date(0) })
            await c.wo.insert([{ id: 'a', f: f(1) }, { id: 'b', f: f(1) }])
            assert.deepEqual(await c.wo.save([{ id: 'a', f: f(1) }, { id: 'b', f: f(2) }, { id: 'b', f: f(2) }]), [SAME, MOD, SAME])
            assert.deepEqual(await c.raw(), [1, 2].map((v, i) => ({ id: 'ab'[i], f: { ...f(v), d: '1970-01-01T00:00:00.000Z' } })))
        })

        it('a shorter array, an empty array and an object with fewer keys are a change, saving them again is not', async function() {
            let c = mk()
            await c.wo.insert({ id: 'a', tags: ['a', 'b', 'c'], conf: { theme: 'dark', size: 12 }, k: 1 })
            for (let [tags, conf, v] of [
                [['a'], { theme: 'dark', size: 12 }, { tags: ['a'] }],
                [[], { theme: 'dark', size: 12 }, { tags: [] }],
                [[], { size: 12 }, { conf: { size: 12 } }],
                [[], { size: 14 }, { conf: { size: 14 } }],
                [[], {}, { conf: {} }],
            ]) {
                assert.deepEqual(await c.wo.save({ id: 'a', ...v }), [MOD], JSON.stringify(v))
                assert.deepEqual(await c.wo.save({ id: 'a', ...v }), [SAME], `${JSON.stringify(v)}: again`)
                assert.deepEqual(await c.wo.selectByPk('a'), { id: 'a', tags, conf, k: 1 })
            }
            assert.deepEqual(await c.raw(), [{ id: 'a', tags: [], conf: {}, k: 1 }])
        })

        it('to change one key of an object field: read the row and give the whole field', async function() {
            let c = mk()
            await c.wo.insert({ id: 'a', conf: { theme: 'dark', size: 12 }, k: 1 })
            let u = (await c.wo.select({ id: 'a' }))[0]
            assert.deepEqual(await c.wo.save({ id: 'a', conf: { ...u.conf, size: 14 } }), [MOD])
            assert.deepEqual(await c.raw(), [{ id: 'a', conf: { theme: 'dark', size: 14 }, k: 1 }])
        })

        it('undefined inside a given value: the same as inserting the value, the stored nested key is not kept', async function() {
            let c = mk()
            let vs = [{ x: undefined }, { x: undefined, y: { p: undefined, q: 2 } }, [undefined], [undefined, { x: undefined }, undefined], [, 1]] // eslint-disable-line no-sparse-arrays
            let old = { x: 5, y: { p: 1, r: 1 }, 0: 'z' }
            await c.wo.insert([...vs.map((v, i) => ({ id: `y${i}`, f: v })), ...vs.flatMap((v, i) => [{ id: `o${i}`, f: old }, { id: `l${i}`, f: [7, { x: 5 }, 8] }])])
            for (let i = 0; i < vs.length; i++) {
                for (let p of ['o', 'l', 'n']) {
                    assert.deepEqual(await c.wo.save({ id: `${p}${i}`, f: vs[i] }), [p === 'n' ? INS : MOD], `${p}${i}`)
                    assert.deepEqual(await c.wo.save({ id: `${p}${i}`, f: vs[i] }), [SAME], `${p}${i}: again`)
                }
            }
            let rows = byId(await c.raw())
            for (let i = 0; i < vs.length; i++) {
                for (let p of ['o', 'l', 'n']) {
                    assert.deepEqual(rows[`${p}${i}`], { ...rows[`y${i}`], id: `${p}${i}` })
                }
            }
            assert.deepEqual([rows.o0.f, rows.o1.f, rows.l2.f, rows.l3.f, rows.l4.f], [{}, { y: { q: 2 } }, [null], [null, {}, null], [null, 1]])
        })

        it('rows with one key in one call: applied in order, a field that a later row does not give stays', async function() {
            for (let first of [false, true]) {
                let c = mk()
                if (first) {
                    await c.wo.insert({ id: 'a', old: { x: 1 }, o: { z: 1 } })
                }
                let rs = await c.wo.save([{ id: 'a', o: { x: 1 }, l: [1, 2, 3], k: 1 }, { id: 'a', o: { y: 2 }, k: undefined }, { id: 'a', l: [1] }, { id: 'a', l: [1], o: { y: 2 } }])
                assert.deepEqual(rs, [first ? MOD : INS, MOD, MOD, SAME])
                assert.deepEqual(await c.raw(), [{ id: 'a', ...(first ? { old: { x: 1 } } : {}), o: { y: 2 }, l: [1], k: 1 }])
            }
        })

        it('a row whose class has toJSON, then a row with the same key: one call gives the same as two calls', async function() {
            class Row {
                constructor() {
                    this.id = 'a'
                    this.x = 1
                }

                toJSON() {
                    return { id: this.id, y: { p: 2 } }
                }
            }
            let raws = []
            for (let calls of [[[new Row(), { id: 'a', g: 1 }]], [[new Row()], [{ id: 'a', g: 1 }]]]) {
                let c = mk()
                let rs = []
                for (let rows of calls) {
                    rs.push(...await c.wo.save(rows))
                }
                assert.deepEqual(rs, [INS, MOD])
                raws.push(await c.raw())
            }
            assert.deepEqual(raws, [[{ id: 'a', y: { p: 2 }, g: 1 }], [{ id: 'a', y: { p: 2 }, g: 1 }]])
        })

        it('fields on the prototype of a given row are not given: they are neither stored nor a change', async function() {
            let c = mk()
            await c.wo.insert({ id: 'a', x: 1, y: 1 })
            let make = (own) => Object.assign(Object.create({ y: 2, z: { p: 1 }, toJSON: () => ({ id: 'q' }) }), { id: 'a' }, own)
            assert.deepEqual(await c.wo.save(make({ x: 1 })), [SAME])
            assert.deepEqual(await c.wo.save(make({ x: 2 })), [MOD])
            assert.deepEqual(await c.raw(), [{ id: 'a', x: 2, y: 1 }])
        })

        //自有鍵名同Object.prototype成員者: 結果同insert同一列後讀回者, 原型不被改寫
        for (let key of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
            it(`an own key named ${key}: the same as inserting the row, no prototype is changed`, async function() {
                let c = mk()
                let own = (o, v) => Object.defineProperty(o, key, { value: v, enumerable: true, configurable: true, writable: true })
                let vs = [1, null, 's', { polluted: 1 }, [1, 2], {}, []]
                let mkRow = (id, v) => own({ id, n: own({}, v), l: [own({}, v)] }, v)
                await c.wo.insert([...vs.map((v, i) => mkRow(`y${i}`, v)), ...vs.map((v, i) => ({ id: `x${i}`, n: { a: 1 }, l: [{ a: 1 }] })), ...vs.map((v, i) => mkRow(`z${i}`, { polluted: 2, q: 1 }))])
                for (let i = 0; i < vs.length; i++) {
                    assert.deepEqual(await c.wo.save([mkRow(`x${i}`, vs[i]), mkRow(`z${i}`, vs[i])]), [MOD, MOD], `${i}`)
                }
                assert.equal({}.polluted, undefined)
                assert.equal(Object.polluted, undefined)
                let rows = byId(await c.raw())
                vs.forEach((v, i) => {
                    assert.deepEqual({ ...rows[`x${i}`], id: '' }, { ...rows[`y${i}`], id: '' }, `new key, ${JSON.stringify(v)}`)
                    assert.deepEqual({ ...rows[`z${i}`], id: '' }, { ...rows[`y${i}`], id: '' }, `stored key, ${JSON.stringify(v)}`)
                    assert.equal(Object.getPrototypeOf(rows[`x${i}`]), Object.prototype)
                })
            })
        }

        it('the given rows are not changed', async function() {
            let c = mk()
            let mkRow = () => ({ id: 'a', o: { p: 1, l: [1, 2] }, l: [{ k: 1 }], b: Buffer.from([1, 2]) })
            let v1 = mkRow()
            let v2 = { id: 'a', o: { q: 2, l: [3] }, l: [{ m: 1 }], b: [5], u: undefined }
            let s2 = JSON.stringify(v2)
            await c.wo.save([v1, v2])
            assert.deepEqual(v1, mkRow())
            assert.equal(JSON.stringify(v2), s2)
            assert.deepEqual(Object.keys(v2), ['id', 'o', 'l', 'b', 'u'])
            assert.deepEqual(await c.raw(), [{ id: 'a', o: { q: 2, l: [3] }, l: [{ m: 1 }], b: [5] }])
        })

        for (let useCache of [false, true]) {
            it(`useCache ${useCache}: changing the given objects, the objects of an event or what was read does not change what is stored`, async function() {
                let c = mk({ useCache })
                await c.wo.insert([{ id: 'a', o: { p: 1 }, l: [1] }, { id: 'b', o: { p: 1 }, l: [1] }])
                let spoil = (row) => {
                    row.o.list.push(9)
                    row.o.bad = 1
                    row.l.length = 0
                }
                let o = { p: 2, list: [1] }
                let l = [{ q: 1 }]
                let rows = [{ id: 'a', o, l }, { id: 'b', o, l }]
                let want = JSON.parse(JSON.stringify(rows))
                c.wo.on('change', (mode, data) => [...data, rows[0]].forEach(spoil)) //事件於寫入之後發出
                assert.deepEqual(await c.wo.save(rows), [MOD, MOD])
                assert.equal(o.bad, 1)
                let sort = (vs) => vs.sort((x, y) => (x.id < y.id ? -1 : 1))
                assert.deepEqual(sort(await c.wo.select()), want)
                spoil(rows[1])
                let got = await c.wo.select()
                assert.deepEqual(sort(got), want)
                got.forEach(spoil)
                assert.deepEqual(sort(await c.wo.select()), want)
                assert.deepEqual(await c.wo.save(want), [SAME, SAME])
                assert.deepEqual(await c.raw(), want)
            })
        }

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
