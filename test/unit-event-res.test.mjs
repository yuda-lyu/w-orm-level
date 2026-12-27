import assert from 'assert/strict'
import fs from 'fs'
import WOrm from '../src/WOrmLevel.mjs'


//change事件之res為本次結果之複本(統一規格T10.1第4條): 訂閱函數改寫所收到之res, 不影響呼叫端所得之結果, 亦不影響其他操作
describe('event-res', function() {
    let url = './test/_tmp/event-res'

    before(function() {
        fs.rmSync(url, { recursive: true, force: true })
    })

    after(function() {
        fs.rmSync(url, { recursive: true, force: true })
    })

    //已有a列: [操作, 呼叫, 結果, 其前另發之change事件(save自動插入之筆)之mode與res]
    let INS = { n: 1, nInserted: 1, ok: 1 }
    let ops = [
        ['insert', (wo) => wo.insert([{ id: 'a' }, { id: 'n' }]), { n: 2, nInserted: 1, ok: 1 }],
        ['insert with returnList', (wo) => wo.insert([{ id: 'a' }, { id: 'n' }], { returnList: true }), [{ n: 1, nInserted: 0, ok: 1 }, INS]],
        ['insertBulk', (wo) => wo.insertBulk([{ id: 'n' }]), INS],
        ['save', (wo) => wo.save([{ id: 'a', x: 2 }, { id: 'n' }]), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }, { ...INS, nModified: 0 }], [['insert', { ...INS, nModified: 0 }]]],
        ['del', (wo) => wo.del([{ id: 'a' }, { id: 'z' }]), [{ n: 1, nDeleted: 1, ok: 1 }, { n: 0, nDeleted: 0, ok: 1 }]],
        ['delAll', (wo) => wo.delAll(), { n: 1, nDeleted: 1, ok: 1 }],
    ]

    for (let [nm, call, want, more = []] of ops) {
        it(`${nm}: a listener changing the res it gets does not change the result`, async function() {
            let wo = WOrm({ url, db: 'worm', cl: nm })
            await wo.insert({ id: 'a', x: 1 })
            let evs = []
            wo.on('change', (mode, data, res) => {
                evs.push([mode, structuredClone(res)])
                for (let v of [res].flat()) {
                    for (let k of Object.keys(v)) {
                        v[k] = 'changed'
                    }
                }
                res.push?.('changed')
            })
            wo.on('error', (...args) => evs.push(args))
            let r = await call(wo)
            await wo.close()
            assert.deepEqual(r, want)
            assert.deepEqual(evs, [...more, [nm.split(' ')[0], want]])
        })
    }

})
