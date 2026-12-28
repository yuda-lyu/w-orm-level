import fs from 'fs'
import WOrm from '../../src/WOrmLevel.mjs'


//mkStore, 供w-orm-lowdb、w-orm-level、w-orm-lmdb內容相同之測試檔共用之介面, 只有本檔隨後端而異
//  name為測試之名稱, 資料庫一律建於test/_tmp/<name>; mk()每次給一個空的資料表, 並記錄其事件; clean()先關閉全部實例再刪除
export let mkStore = (name) => {
    let root = `./test/_tmp/${name}`
    let n = 0
    let wos = []
    let init = () => {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
    }
    //pool, 開庫須建立資料夾與鎖檔而耗時, 故選項相同者輪流使用3個實例, 每次先清空其資料與訂閱函數; 同一選項同時使用者不得逾3個
    let pool = []
    let isSameOpt = (a, b) => {
        let ks = Object.keys(a)
        return ks.length === Object.keys(b).length && ks.every((k) => a[k] === b[k])
    }
    let take = async (opt) => {
        let g = pool.find((v) => isSameOpt(v.opt, opt))
        if (g === undefined) {
            g = { opt, wos: [], k: 0 }
            pool.push(g)
        }
        let i = g.k % 3
        g.k++
        if (g.wos[i] === undefined) {
            n++
            g.wos[i] = WOrm({ url: root, db: 'worm', cl: `t${n}`, ...opt })
            wos.push(g.wos[i])
        }
        let wo = g.wos[i]
        wo.removeAllListeners()
        await wo.delAll()
        return wo
    }
    let mk = async (opt = {}) => {
        let wo = await take(opt)
        let evs = []
        wo.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
        wo.on('change', (mode, data, res) => evs.push(['change', mode, data, res]))
        return { wo, evs }
    }
    let clean = async () => {
        for (let wo of wos) {
            await wo.close()
        }
        fs.rmSync(root, { recursive: true, force: true })
    }
    return { init, mk, clean }
}


//isJson, 是否以JSON存放: 為true者位元組值與Map等經JSON存入後會改變
export let isJson = true
