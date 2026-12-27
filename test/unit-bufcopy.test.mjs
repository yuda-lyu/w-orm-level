import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'


//寫入入口之複本不與呼叫端共用位元組值之記憶體(帳本R-VIEWBYTES-01規則3), 於打包後之dist亦然:
//打包後之lodash得見exports與module, 其cloneDeep即改以buffer.slice()複製Buffer而與原值共用記憶體, 直接使用src時則不共用;
//於子行程造出相同條件, 並以cloneDeep之結果證明條件成立. 直接使用src之條件(packed為false)一併驗證
describe('bufcopy', function() {
    let root = './test/_tmp/bufcopy'

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    //run, 於子行程執行code, r以JSON回傳
    let run = (packed, code) => {
        let s = `
            if (${packed}) {
                globalThis.exports = {}
                globalThis.module = { exports: globalThis.exports }
            }
            let { default: cloneDeep } = await import('lodash-es/cloneDeep.js')
            let { default: WOrm } = await import(process.argv[1])
            let isShared = (() => {
                let b = Buffer.alloc(4, 1)
                let c = cloneDeep({ b }).b
                b.fill(0)
                return c[0] === 0
            })()
            let r = []
            ${code}
            console.log(JSON.stringify([isShared, r]))`
        let q = spawnSync(process.execPath, ['--input-type=module', '-e', s, new URL('../src/WOrmLevel.mjs', import.meta.url).href, path.resolve(root, `db-${packed}`)], { encoding: 'utf8', timeout: 60000, windowsHide: true })
        assert.equal(q.stderr, '')
        return JSON.parse(q.stdout)
    }

    for (let packed of [false, true]) {

        //z被讀取即複製已到最後一欄, 其後(寫入完成前)才改動Buffer: 存入者須為複製當時之值
        it(`${packed ? 'packed' : 'src'}: changing a Buffer after the call and before it resolves does not change what is stored`, function() {
            let r = run(packed, `
                let wo = WOrm({ url: process.argv[2], db: 'worm', cl: 'u' })
                await wo.insert({ id: 'd', v: 0 })
                for (let [fn, id] of [['insert', 'a'], ['insertBulk', 'b'], ['save', 'c'], ['save', 'd']]) {
                    let x = Buffer.alloc(2, 1)
                    let p = null
                    await new Promise((resolve) => {
                        p = wo[fn]({ id, x, get z() {
                            resolve()
                            return 1
                        } })
                    })
                    x.fill(9)
                    await p
                    r.push((await wo.selectByPk(id)).x)
                }
                await wo.close()`)
            assert.deepEqual(r, [packed, Array(4).fill({ type: 'Buffer', data: [1, 1] })])
        })

        //z排於各值之後, 複製至z時各值皆已複製完畢, 其存取器此時才改動原值; 各值讀回為存入JSON後之形式
        it(`${packed ? 'packed' : 'src'}: changing the bytes after they are copied does not change what is stored`, function() {
            let r = run(packed, `
                let wo = WOrm({ url: process.argv[2], db: 'worm', cl: 't' })
                await wo.insert({ id: 'd', v: 0 })
                for (let [fn, id] of [['insert', 'a'], ['insertBulk', 'b'], ['save', 'c'], ['save', 'd']]) {
                    let vs = [Buffer.alloc(2, 1), new Uint8Array(2).fill(1), new Float64Array(2).fill(1)]
                    let n = 0
                    await wo[fn]({ id, x: vs, o: { b: vs[0] }, get z() {
                        vs.forEach((v) => v.fill(9))
                        return ++n
                    } })
                    let { x, o, z } = await wo.selectByPk(id)
                    r.push([n, z, x, o])
                }
                await wo.close()`)
            let b = { type: 'Buffer', data: [1, 1] }
            assert.deepEqual(r, [packed, Array(4).fill([1, 1, [b, { 0: 1, 1: 1 }, { 0: 1, 1: 1 }], { b }])])
        })
    }

})
