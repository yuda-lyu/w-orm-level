import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import WOrm from '../src/WOrmLevel.mjs'


//rulebook R-FILEKEY-01: 佇列與快取掛於實例層, 其前提為同一資料夾無從由第二個實例開啟
//LevelDB對資料夾為獨佔鎖, 不論以何種寫法給予; 此前提不成立時本檔轉紅


describe('unit-filekey', function() {
    let root = './test/_tmp/filekey'
    let n = 0

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    //SPELL, 同一資料夾之各種寫法
    let SPELL = {
        '相同寫法': (fd) => `${fd}/Db`,
        '絕對路徑': (fd) => path.resolve(fd, 'Db'),
        '含.之路徑': (fd) => `${fd}/./Db`,
        '含..之路徑': (fd) => `${fd}/x/../Db`,
        '連續之分隔字元': (fd) => `${fd}//Db`,
        '經目錄連結': (fd) => {
            let link = `${fd}-link`
            fs.symlinkSync(path.resolve(fd), link, 'junction')
            return `${link}/Db`
        },
    }
    if (process.platform === 'win32') {
        SPELL['大小寫不同'] = (fd) => `${fd.toUpperCase()}/dB`
    }

    for (let [name, spell] of Object.entries(SPELL)) {
        it(`${name}: 第二個實例之各操作皆reject而不影響第一個, 第一個關閉後始可開啟`, async function() {
            n++
            let fd = `${root}/d${n}`
            fs.mkdirSync(fd)
            let opt = { db: 'worm', cl: 't', useCache: true }
            let a = WOrm({ ...opt, url: `${fd}/Db` })
            let b = null
            let c = null
            let url = ''
            try {
                await a.insert({ id: 'k', v: 1 })
                url = spell(fd)
                b = WOrm({ ...opt, url })
                b.on('error', () => {})
                for (let f of [(w) => w.select(), (w) => w.insert({ id: 'k2' }), (w) => w.save({ id: 'k', v: 2 }), (w) => w.delAll()]) {
                    await assert.rejects(f(b))
                }
                assert.deepEqual(await a.select(), [{ id: 'k', v: 1 }])
            }
            finally {
                await b?.close().catch(() => {})
                await a.close()
            }
            try {
                c = WOrm({ ...opt, url })
                assert.deepEqual(await c.select(), [{ id: 'k', v: 1 }])
            }
            catch (err) {
                assert.fail(`關閉後應可開啟: ${err.message}`)
            }
            finally {
                await c?.close()
            }
        })
    }

})
