import assert from 'assert/strict'
import fs from 'fs'
import { mock } from 'node:test'
import { Level } from 'level'
import WOrm from '../src/WOrmLevel.mjs'


//rulebook R-CLOSE-01: close()一呼叫即視為已關閉, 其後之操作一律以已關閉之固定訊息拒絕, 已在佇列中之操作照常完成
//rulebook R-OPEN-01: 開啟失敗者, 各操作以帶code之Error拒絕; 等待開啟有上限, 逾時以固定訊息之Error拒絕


describe('unit-openclose', function() {
    let root = './test/_tmp/openclose'
    let n = 0
    let proto = { _open: Level.prototype._open, _close: Level.prototype._close }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })
    afterEach(function() {
        mock.timers.reset()
        Object.assign(Level.prototype, proto)
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    let getUrl = () => {
        n++
        return `${root}/d${n}`
    }
    let mk = (url = getUrl()) => {
        let wo = WOrm({ url, db: 'worm', cl: 't' })
        let evs = []
        wo.on('error', (...args) => evs.push(args))
        return { wo, evs, url }
    }
    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        assert.ok(r.err instanceof Error, `應為Error而實際為${typeof r.err}`)
        return r.err
    }

    let ROW = { id: 'b' }
    let ACTS = {
        select: (wo) => wo.select(),
        selectByPk: (wo) => wo.selectByPk('a'),
        insert: (wo) => wo.insert(ROW),
        insertBulk: (wo) => wo.insertBulk(ROW),
        save: (wo) => wo.save(ROW),
        del: (wo) => wo.del(ROW),
        delAll: (wo) => wo.delAll(),
    }
    let MSG_OPEN = 'client is closed, instance can not be used after close() or failed to open'
    let msgClosed = (mode) => `can not ${mode} by closed client, instance can not be used after close()`

    describe('開啟失敗', function() {

        //mkFail, 使開啟失敗之各種情形, 回傳[實例, 收尾函數]
        let FAILS = {
            '同一資料夾已由另一實例開啟': async () => {
                let a = mk()
                await a.wo.insert({ id: 'a' })
                return [mk(a.url), async () => {
                    assert.deepEqual(await a.wo.select(), [{ id: 'a' }])
                    await a.wo.close()
                }]
            },
            '儲存位置之上層為檔案': async () => {
                let url = getUrl()
                fs.writeFileSync(url, '')
                return [mk(url), async () => {}]
            },
        }
        for (let [name, mkFail] of Object.entries(FAILS)) {
            it(`${name}: 各操作(不論第幾次)皆以帶code之Error拒絕, error事件恰一次; 關閉後改以已關閉之訊息拒絕`, async function() {
                let [{ wo, evs }, done] = await mkFail()
                for (let i = 0; i < 2; i++) {
                    for (let [mode, act] of Object.entries(ACTS)) {
                        evs.length = 0
                        let err = await rej(act(wo))
                        assert.deepEqual([err.message, err.code], [MSG_OPEN, 'LEVEL_DATABASE_NOT_OPEN'], mode)
                        assert.deepEqual(evs.map((v) => [v[0], v[2]]), [[mode, MSG_OPEN]])
                    }
                }
                await wo.close()
                for (let [mode, act] of Object.entries(ACTS)) {
                    let err = await rej(act(wo))
                    assert.deepEqual([err.message, err.code], [msgClosed(mode), undefined])
                }
                await done()
            })
        }
    })

    describe('等待開啟', function() {

        //step, 使受控之計時器前進一個輪詢週期, 並讓出至其後之微任務皆完成
        let step = async (ms) => {
            mock.timers.tick(ms)
            for (let i = 0; i < 20; i++) {
                await Promise.resolve()
            }
        }

        it('逾10秒未開啟者以固定訊息之Error拒絕而不寫入, 之後開啟完成者照常可用', async function() {
            let release = null
            let gate = new Promise((resolve) => {
                release = resolve
            })
            Level.prototype._open = async function(...args) {
                await gate
                return proto._open.apply(this, args)
            }
            mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
            let { wo, evs } = mk()
            let got = null
            let pm = rej(wo.insert({ id: 'a' })).then((err) => {
                got = err
            })

            //先讓出至等待開始, 其後計時器之時刻即為已等待之時間
            await step(0)
            for (let t = 0; t < 10000; t += 200) {
                await step(200)
            }
            assert.equal(got, null, '滿10秒時應仍在等待')

            //每0.2秒查一次, 故於滿10秒後之下一次查詢拒絕
            await step(199)
            assert.equal(got, null, '10.199秒時應仍在等待')
            await step(1)
            assert.ok(got !== null, '10.2秒時應已拒絕')
            await pm
            assert.equal(got.message, 'client is not opened within 10 seconds')
            assert.deepEqual(evs, [['insert', [{ id: 'a' }], 'client is not opened within 10 seconds']])

            mock.timers.reset()
            release()
            assert.deepEqual(await wo.insert({ id: 'b' }), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(await wo.select(), [{ id: 'b' }])
            await wo.close()
        })
    })

    describe('關閉', function() {

        it('close()呼叫後同一輪之各操作: 以已關閉之訊息拒絕, 先於條件、選項與資料之檢核, error事件之data為所給之原值', async function() {
            let { wo, evs } = mk()
            await wo.insert({ id: 'a' })
            let bad = Proxy.revocable({}, {})
            bad.revoke()
            let acts = [
                ...Object.entries(ACTS),
                ['select', (w) => w.select({ age: undefined })],
                ['delAll', (w) => w.delAll(null)],
                ['insert', (w) => w.insert(ROW, bad.proxy)],
                ['save', (w) => w.save(ROW, bad.proxy)],
            ]
            let pm = wo.close()
            let errs = acts.map(([, act]) => rej(act(wo)))
            await pm
            for (let [k, [mode]] of acts.entries()) {
                assert.equal((await errs[k]).message, msgClosed(mode), `${k} ${mode}`)
            }
            assert.deepEqual(evs.map((v) => [v[0], v[2]]), acts.map(([mode]) => [mode, msgClosed(mode)]))
            assert.ok(evs.filter((v) => ['insert', 'insertBulk', 'save', 'del'].includes(v[0])).every((v) => v[1] === ROW))
        })

        it('close()之前送出之操作照常完成, 重複呼叫close()無妨', async function() {
            let { wo, evs, url } = mk()
            let pms = [wo.insert({ id: 'a' }), wo.save({ id: 'b' }), wo.del({ id: 'a' }), wo.select()]
            await Promise.all([wo.close(), wo.close()])
            assert.deepEqual(await Promise.all(pms), [
                { n: 1, nInserted: 1, ok: 1 },
                [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }],
                [{ n: 1, nDeleted: 1, ok: 1 }],
                [{ id: 'b' }],
            ])
            assert.equal(await wo.close(), undefined)
            assert.deepEqual(evs, [])
            let b = mk(url)
            assert.deepEqual(await b.wo.select(), [{ id: 'b' }])
            await b.wo.close()
        })

        it('後端關閉失敗: close()以該錯誤拒絕, 其後之操作仍視為已關閉, 再次呼叫close()可完成關閉', async function() {
            let { wo, url } = mk()
            await wo.insert({ id: 'a' })
            let boom = Object.assign(new Error('close-boom'), { code: 'EBUSY' })
            Level.prototype._close = async function() {
                throw boom
            }
            let err = await rej(wo.close())
            assert.deepEqual([err.message, err.code, err.cause === boom], ['Database failed to close', 'LEVEL_DATABASE_NOT_CLOSED', true])
            assert.equal((await rej(wo.select())).message, msgClosed('select'))
            Object.assign(Level.prototype, proto)
            await wo.close()
            let b = mk(url)
            assert.deepEqual(await b.wo.select(), [{ id: 'a' }])
            await b.wo.close()
        })
    })

})
