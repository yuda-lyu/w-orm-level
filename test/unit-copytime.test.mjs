import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import WOrm from '../src/WOrmLevel.mjs'
import { cases, runCode } from './tools/copyTimeCases.mjs'


//輸入於呼叫當下複製(統一規格T12, 帳本R-ORMSTR-01): 呼叫返回後改動所給之資料、條件或選項, 不影響該次呼叫之結果、事件與存入之值
//  規則1 資料、find、option皆是, 不因前面尚有未完成之呼叫而異; 逐案與不改動者比對, 並以呼叫之前即改動者證明該改動確會改變結果
//  規則2 直接使用src與打包後之dist皆是
//  規則3 呼叫端之存取器於呼叫返回前讀畢, 其後不再讀
//  規則4 不可讀之輸入仍輪到時才回報: 其error事件晚於先前各呼叫之事件, 恰一次, 訊息不變
describe('copytime', function() {
    let root = './test/_tmp/copytime'
    let nUrl = 0
    let urlOf = () => path.resolve(root, `u${nUrl++}`)

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    for (let packed of [false, true]) {
        describe(packed ? 'packed' : 'src', function() {
            let isShared = null
            let rs = null

            before(function() {
                [isShared, rs] = runCode(new URL('../src/WOrmLevel.mjs', import.meta.url).href, urlOf(), packed, `
                let wo = WOrm({ url, db: 'worm', cl: 'test' })
                r = await runCases(wo)
                await wo.close()`)
            })

            it('the child runs under the intended condition', function() {
                assert.equal(isShared, packed)
            })

            for (let { name } of cases) {
                for (let nWait of [0, 5]) {
                    it(`${name}; ${nWait} calls pending`, function() {
                        let { none, after, before } = rs[`${name}; ${nWait} calls pending`]
                        assert.deepEqual(after, none)
                        assert.notDeepEqual(before, none)
                    })
                }
            }
        })
    }

    for (let nWait of [0, 3]) {
        it(`accessors of the data and of the option are read before the call returns; ${nWait} calls pending`, async function() {
            let wo = WOrm({ url: urlOf(), db: 'worm', cl: 'test' })
            let ns = []
            let end = []
            for (let [fn, key] of [['insert', 'returnList'], ['insertBulk'], ['save', 'autoInsert'], ['del']]) {
                let pms = Array.from({ length: nWait }, (v, k) => wo.insert({ id: `w${k}` }))
                let n = [0, 0]
                let args = [[{
                    get id() {
                        n[0]++
                        return fn
                    }
                }, { id: `${fn}2` }]]
                if (key) {
                    args.push({
                        get [key]() {
                            n[1]++
                            return true
                        }
                    })
                }
                let p = wo[fn](...args)
                ns.push([...n])
                await Promise.all([p, ...pms])
                end.push(n)
            }
            await wo.close()
            assert.deepEqual(ns, [[1, 1], [1, 0], [1, 1], [1, 0]])
            assert.deepEqual(end, ns)
        })
    }

    it('unreadable input is refused in turn: one error event, after the events of the earlier calls', async function() {
        let bad = () => {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            return proxy
        }
        let wo = WOrm({ url: urlOf(), db: 'worm', cl: 'test' })
        let evs = []
        wo.on('change', (mode, data) => evs.push(['change', mode, data[0].id]))
        wo.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
        let calls = [
            ['insert', [{ id: 'a', v: bad() }]],
            ['insert', [{ id: 'a' }, bad()]],
            ['insert', [{ id: 'a' }, {
                get returnList() {
                    throw new Error('x')
                }
            }]],
            ['insertBulk', [bad()]],
            ['save', [[{ id: 'a' }, bad()]]],
            ['save', [{ id: 'a' }, { autoInsert: bad() }]],
            ['del', [bad()]],
        ]
        let msgs = []
        for (let [k, [fn, args]] of calls.entries()) {
            let p1 = wo.insert({ id: `p${k}` })
            let p2 = wo[fn](...args).catch((err) => msgs.push(err.message))
            let p3 = wo.insert({ id: `q${k}` })
            await Promise.all([p1, p2, p3])
        }
        let ids = (await wo.select()).map((v) => v.id).sort()
        await wo.close()
        let names = ['data', 'option', 'option.returnList', 'data', 'data', 'option.autoInsert', 'data']
        assert.deepEqual(msgs, names.map((v) => `invalid ${v}: must be a readable value`))
        assert.deepEqual(evs, calls.flatMap(([fn], k) => [
            ['change', 'insert', `p${k}`],
            ['error', fn, null, msgs[k]],
            ['change', 'insert', `q${k}`],
        ]))
        assert.deepEqual(ids, calls.flatMap((v, k) => [`p${k}`, `q${k}`]).sort())
    })

})
