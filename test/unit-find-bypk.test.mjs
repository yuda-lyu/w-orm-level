import assert from 'assert/strict'
import fs from 'fs'
import { Level } from 'level'
import WOrm from '../src/WOrmLevel.mjs'


//條件可由主鍵限定者, select與delAll只取該些主鍵之列而不走訪整表(帳本R-PKFIND-01)
//案名標[修前紅]者, 於套用本規則前之src為紅; 標[對照]者為結果不變之對照, 套用前後皆綠
//不走訪整表以讀取次數驗(nIter為iterator之呼叫次數, keys為getMany之各鍵), 不以耗時驗
describe('find-bypk', function() {
    let root = './test/_tmp/find-bypk'
    let nCl = 0
    let closes = []
    let spy = { nIter: 0, keys: [] }
    let oris = {}

    //修改Level之原型以計次, 結束後還原
    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        for (let name of ['iterator', 'getMany']) {
            oris[name] = Object.getOwnPropertyDescriptor(Level.prototype, name)
            let fn = Level.prototype[name]
            Level.prototype[name] = function(...args) {
                if (name === 'iterator') {
                    spy.nIter++
                }
                else {
                    spy.keys.push(...args[0])
                }
                return fn.apply(this, args)
            }
        }
    })

    afterEach(async function() {
        for (let fn of closes.reverse()) {
            await fn()
        }
        closes = []
    })

    after(function() {
        for (let [name, d] of Object.entries(oris)) {
            delete Level.prototype[name]
            if (d !== undefined) {
                Object.defineProperty(Level.prototype, name, d)
            }
        }
        fs.rmSync(root, { recursive: true, force: true })
    })

    let newCl = () => `c${nCl++}`
    let mk = (cl, opt = {}) => {
        let wo = WOrm({ url: root, db: 'worm', cl, ...opt })
        closes.push(() => wo.close())
        return wo
    }

    //putRaw, 於實例開啟之前直接寫入各鍵之原始文字
    let putRaw = async (cl, kvs) => {
        fs.mkdirSync(`${root}/worm`, { recursive: true })
        let db = new Level(`${root}/worm/${cl}`, { valueEncoding: 'utf8' })
        await db.batch(kvs.map(([key, value]) => ({ type: 'put', key, value })))
        await db.close()
    }

    //counted, 執行fn期間之讀取
    let counted = async (fn) => {
        spy.nIter = 0
        spy.keys = []
        let r = await fn()
        return { r, nIter: spy.nIter, keys: spy.keys }
    }

    //ROWS, 鍵序為a、b、c、d、e
    let ROWS = ['c', 'a', 'e', 'b', 'd'].map((id) => ({ id, g: id < 'c' ? 'x' : 'y' }))
    let rowOf = (id) => ROWS.find((v) => v.id === id)


    describe('讀取範圍', function() {

        //KEYED, [條件, 所取之鍵, 命中之主鍵]
        let KEYED = [
            [{ id: 'b' }, ['b'], ['b']],
            [{ id: { $eq: 'b' } }, ['b'], ['b']],
            [{ id: { $in: ['d', 'a'] } }, ['a', 'd'], ['a', 'd']],
            [{ id: { $in: ['d', 'a', 'd', 'zz'] } }, ['a', 'd', 'zz'], ['a', 'd']],
            [{ id: { $in: [] } }, [], []],
            [{ id: 'zz' }, ['zz'], []],
            [{ id: '' }, [''], []],
            [{ id: 'b', g: 'y' }, ['b'], []],
            [{ id: { $eq: 'b', $ne: 'b' } }, ['b'], []],
            [{ id: { $in: ['a', 'b', 'c'], $gt: 'a' } }, ['a', 'b', 'c'], ['b', 'c']],
            [{ $and: [{ g: 'x' }, { id: { $in: ['a', 'c'] } }] }, ['a', 'c'], ['a']],
            [{ g: 'y', $and: [{ id: 'c' }, { id: { $ne: 'd' } }] }, ['c'], ['c']],
            [{ id: 'a', $or: [{ g: 'x' }, { g: 'y' }] }, ['a'], ['a']],
            [{ id: '\uFFFD' }, ['\uFFFD'], []],
            [{ id: new Date(0) }, ['1970-01-01T00:00:00.000Z'], []], //條件之Date先轉為ISO字串
        ]
        for (let [find, keys, hits] of KEYED) {
            let nm = JSON.stringify(find)
            it(`[修前紅] select(${nm}): 只取給定之主鍵`, async function() {
                let wo = mk(newCl())
                await wo.insert(ROWS)
                let t = await counted(() => wo.select(find))
                assert.deepEqual(t, { r: hits.map(rowOf), nIter: 0, keys })
            })
            it(`[修前紅] delAll(${nm}): 只取給定之主鍵, 只刪除命中者`, async function() {
                let wo = mk(newCl())
                await wo.insert(ROWS)
                let t = await counted(() => wo.delAll(find))
                assert.deepEqual(t, { r: { n: hits.length, nDeleted: hits.length, ok: 1 }, nIter: 0, keys })
                assert.deepEqual((await wo.select()).map((v) => v.id), ['a', 'b', 'c', 'd', 'e'].filter((v) => !hits.includes(v)))
            })
        }

        //WHOLE, 不能由主鍵限定者
        let WHOLE = [
            undefined,
            {},
            { g: 'x' },
            { id: null },
            { id: 5 },
            { id: { $ne: 'a' } },
            { id: { $gte: 'a' } },
            { id: { $in: ['a', 5] } },
            { id: { $nin: ['a'] } },
            { $or: [{ id: 'a' }, { id: 'b' }] },
            { $and: [{ $and: [{ id: 'a' }] }] },
        ]
        for (let find of WHOLE) {
            it(`[對照] select(${JSON.stringify(find)}): 走訪整表一次`, async function() {
                let wo = mk(newCl())
                await wo.insert(ROWS)
                let t = await counted(() => wo.select(find))
                assert.deepEqual([t.nIter, t.keys], [1, []])
            })
        }

        it('[對照] useCache為true者: 以主鍵為條件仍走訪整表一次, 其後取自快取', async function() {
            let wo = mk(newCl(), { useCache: true })
            await wo.insert(ROWS)
            let t = await counted(async () => [await wo.select({ id: 'b' }), await wo.select({ id: 'd' }), await wo.select()])
            assert.deepEqual([t.nIter, t.keys, t.r[0], t.r[1], t.r[2].length], [1, [], [rowOf('b')], [rowOf('d')], 5])
        })

        it('[修前紅] useCache為true者: delAll仍直讀資料庫, 以主鍵取列, 其後select不取舊快取', async function() {
            let wo = mk(newCl(), { useCache: true })
            await wo.insert(ROWS)
            await wo.select()
            let t = await counted(() => wo.delAll({ id: 'b' }))
            assert.deepEqual([t.nIter, t.keys, t.r.nDeleted], [0, ['b'], 1])
            assert.equal((await wo.select()).length, 4)
        })

    })


    describe('結果同走訪整表', function() {

        it('[對照] $in之結果次序同整表(鍵之位元組序), 不隨清單或字串之次序', async function() {
            //字串序(UTF-16)與UTF-8位元組序不同者: U+FFFD(EF BF BD)與emoji(F0 …)
            let ids = ['😀', '\uFFFD', 'z', '中', 'a', 'A', 'a\u0001', 'aa', '10', '9']
            let wo = mk(newCl())
            await wo.insert(ids.map((id) => ({ id })))
            let all = (await wo.select()).map((v) => v.id)
            assert.deepEqual((await wo.select({ id: { $in: ids } })).map((v) => v.id), all)
            assert.deepEqual((await wo.select({ id: { $in: [...ids].reverse() } })).map((v) => v.id), all)
            assert.notDeepEqual(all, [...ids].sort())
        })

        it('[對照] 隨機條件與隨機資料: 以主鍵取列者與走訪整表者之列、次序與刪除筆數皆同', async function() {
            let a = 7
            let rand = (n) => {
                a = (a * 1103515245 + 12345) % 2147483648
                return Math.floor(a / 2147483648 * n)
            }
            let IDS = ['a', 'b', 'c', 'constructor', '__proto__', 'toString', '中', '😀', '\uFFFD', '0']
            let id = () => IDS[rand(IDS.length)]
            let conds = [
                () => ({ id: id() }),
                () => ({ id: { $eq: id() } }),
                () => ({ id: { $in: Array.from({ length: rand(5) }, id) } }),
                () => ({ id: { $in: [id(), id()], $ne: id() } }),
                () => ({ id: id(), g: rand(3) }),
                () => ({ g: rand(3), $and: [{ id: { $in: [id(), id(), id()] } }] }),
            ]
            let nHit = 0
            for (let i = 0; i < 40; i++) {
                let wo = mk(newCl())
                await wo.save(IDS.filter(() => rand(4) > 0).map((v) => ({ id: v, g: rand(3) })))
                for (let j = 0; j < 10; j++) {
                    let find = conds[rand(conds.length)]()

                    //whole, 另加一個恆真之$or而置主鍵條件於其內, 令其走訪整表
                    let whole = { $or: [find, find] }
                    let r = await wo.select(find)
                    assert.deepEqual(r, await wo.select(whole), JSON.stringify(find))
                    nHit += r.length
                    if (j % 5 === 4) {
                        let left = (await wo.select()).filter((v) => !r.some((e) => e.id === v.id))
                        assert.equal((await wo.delAll(find)).nDeleted, r.length)
                        assert.deepEqual(await wo.select(), left)
                    }
                }
            }
            assert.ok(nHit > 200, `${nHit}`)
        })

    })


    describe('刻意之差異', function() {

        it('[修前紅] 他列無法解碼: 以主鍵為條件者不受影響, 讀到該列與走訪整表者reject', async function() {
            let cl = newCl()
            await putRaw(cl, [['a', '{"id":"a"}'], ['bad', '{'], ['c', '{"id":"c"}']])
            let wo = mk(cl)
            assert.deepEqual(await wo.select({ id: { $in: ['c', 'a'] } }), [{ id: 'a' }, { id: 'c' }])
            assert.deepEqual(await wo.delAll({ id: 'c' }), { n: 1, nDeleted: 1, ok: 1 })
            await assert.rejects(wo.select({ id: 'bad' }))
            await assert.rejects(wo.delAll({ id: 'bad' }))
            await assert.rejects(wo.select())
        })

        it('[修前紅] 他方以另一個鍵寫入之列: 不能以列內之id查得或刪除, 可以其他欄位為條件', async function() {
            let cl = newCl()
            await putRaw(cl, [['k1', '{"id":"other","v":1}']])
            let wo = mk(cl)
            assert.deepEqual([await wo.select({ id: 'other' }), await wo.select({ id: 'k1' })], [[], []])
            assert.equal((await wo.delAll({ id: 'other' })).nDeleted, 0)
            assert.deepEqual(await wo.select({ v: 1 }), [{ id: 'other', v: 1 }])
            assert.equal((await wo.delAll({ v: 1 })).nDeleted, 1)
        })

    })

})
