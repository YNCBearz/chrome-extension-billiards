# 技術、存檔與發佈

## 執行架構

- **TypeScript、Vite、Three.js、Manifest V3。** Three.js 負責球桌、球、球桿、相機與滑鼠選取。一般 HTML 負責力量條、打點、裁決提示與排行操作。 [Vite 建置文件](https://vite.dev/guide/build) · [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer)
- **物理與裁決分開。** Web Worker 在本機執行鎖定版本的 Openbilliards WASM，整桿算完後傳回事件、球路和停球位置。規則層結算整桿，Three.js 播放取樣資料。實體庫邊、袋角與落袋區的畫面共用核心幾何。
- **Chrome 工具列開遊戲分頁。** Manifest V3 的工具列 action 透過 service worker 打開遊戲。安裝包包含所有程式與資源，擴充功能 CSP 使用 `'wasm-unsafe-eval'` 載入本機 WASM。Manifest 內的固定公開金鑰讓重打包與原資料夾更新沿用同一 ID。 [Chrome Action API](https://developer.chrome.com/docs/extensions/reference/api/action) · [Chrome 內容安全政策](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)

## IndexedDB

| 資料 | 儲存內容 |
| --- | --- |
| 進行中的球局 | 球位、局面階段、母球自由球狀態、桿數、犯規數、已完成桿次的回放資料 |
| 排行榜 | 球局 ID、姓名或暱稱、完賽時間、桿數、犯規數、可用的回放 |
| 回放 | 初始球陣、每桿的重擺位置、瞄準方向、打點、力道、裁決、球路與停球狀態，並帶格式、桌型和物理版本 |

每桿結算後存檔。每個 Chrome 設定檔有一局目前球局，分頁以球局 ID 和已結算桿數比對進度，避免以較舊的局面覆蓋新存檔。關閉分頁或重開 Chrome 時，從最近一次已結算的球位與計數繼續。一桿尚未結算時關閉，恢復到該桿開始前的已存狀態，開球和自由球重新擺放。

回放格式 1 保存每桿 60 Hz 的 `Float32Array`，每顆球包含位置、方向四元數與運動狀態，並保留桌型、球路時長、球號順序、事件及裁決後球位。回放可逐桿選擇或從頭連播，使用保存的取樣資料和桌型播放。若日後升級回放格式，須保留格式 1 的讀取方式。

排名更新、新回放寫入和淘汰紀錄清理放在同一筆交易，以球局 ID 避免同一局重複上榜。資料保留於同一台電腦的同一個 Chrome 設定檔。 [Chrome 擴充功能儲存](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)

## GitHub Release

| 資產 | 內容 |
| --- | --- |
| `billiards-chrome.zip` | macOS、Windows、Linux 共用的可直接解壓載入成品，套件根目錄有 `manifest.json` |
| `install.sh` | macOS、Linux 的下載與解壓輔助腳本 |
| `install.ps1` | Windows 的下載與解壓輔助腳本 |

1. **首次安裝**。下載成品到固定資料夾。在 `chrome://extensions` 開啟「開發人員模式」，用「載入未封裝項目」選擇含 `manifest.json` 的資料夾。腳本協助下載、解壓與顯示應選路徑。 [Chrome 載入未封裝項目](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
2. **更新**。在原資料夾更新成品，再從 `chrome://extensions` 按「重新載入」。發佈包維持同一擴充功能 ID，保留既有球局、排行和回放。 [Chrome manifest 的 key](https://developer.chrome.com/docs/extensions/reference/manifest/key)
3. **發佈**。GitHub Release 附上編譯後的成品和簡短說明。安裝以桌面 Chrome 手動載入為基準，發佈通路是 GitHub Release。 [Chrome 發佈方式](https://developer.chrome.com/docs/extensions/how-to/distribute) · [GitHub Release 下載連結](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)

### 本機建置

使用 Node.js 24 以上版本。

```sh
npm ci
npm run package
```

Chrome 可直接載入 `dist/`。要測試從 ZIP 安裝，在 macOS 或 Linux 執行 `sh release/install.sh --zip release/billiards-chrome.zip`。Windows 可用 `powershell -File release/install.ps1 -Zip release/billiards-chrome.zip`。腳本會印出安裝根目錄，並在 Chrome 打開 `chrome://extensions`。第一次安裝時，腳本會開啟安裝根目錄，讓使用者將裡面的 `extension` 拖到已開啟開發人員模式的 Chrome 擴充功能頁面，也會把 `extension` 的路徑複製到剪貼簿供「載入未封裝項目」使用。測試時可將環境變數 `BILLIARDS_INSTALL_ROOT` 指向臨時的安裝根目錄，並設定 `BILLIARDS_NO_OPEN=1` 不開任何視窗。

GitHub 發佈後，macOS 或 Linux 可用 `sh install.sh OWNER/REPO [TAG]`，Windows 可用 `powershell -File install.ps1 -Repo OWNER/REPO [-Tag TAG]`。省略標籤時下載最新正式發佈。推送 `v*` 標籤時，GitHub Actions 跑測試、打包並建立附帶三項資產的 Release 草稿。 [GitHub CLI Release 指令](https://cli.github.com/manual/gh_release_create)
