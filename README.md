# DoReMi 撞球

桌面 Chrome 的離線單人 3D 九號球練習。

## 從 repo 安裝

目前還沒有 GitHub Release，要先 clone repo 在本機建置。

**需要：** Git、Node.js 24 以上（用 `node -v` 確認）、Chrome。

**macOS / Linux**

```sh
git clone https://github.com/YNCBearz/chrome-extension-billiards.git
cd chrome-extension-billiards
npm ci
npm run package
sh release/install.sh --zip release/billiards-chrome.zip
```

**Windows PowerShell**

```powershell
git clone https://github.com/YNCBearz/chrome-extension-billiards.git
cd chrome-extension-billiards
npm ci
npm run package
powershell -File .\release\install.ps1 -Zip .\release\billiards-chrome.zip
```

安裝腳本會解壓縮、印出 `DoReMiBilliards` 安裝資料夾（Linux 為 `doremi-billiards`），並在 Chrome 打開 `chrome://extensions`。第一次安裝時，檔案管理員會打開安裝資料夾，裡面就能看到 `extension`。腳本也會把 `extension` 的完整路徑複製到剪貼簿。

### 在 Chrome 載入（只有第一次）

1. 在腳本打開的 `chrome://extensions` 頁面，打開右上角「開發人員模式」
2. 把整個 `extension` 資料夾拖到這個頁面，或點「載入未封裝項目」選取 `extension`
   - macOS：在選擇視窗按 `Cmd+Shift+G`，貼上路徑後按 Return
   - Windows：把路徑貼到選擇視窗上方的網址列

如果 Chrome 沒有自動打開，請自己開啟 `chrome://extensions`。不想讓腳本打開任何視窗，執行前設定環境變數 `BILLIARDS_NO_OPEN=1`。

### 更新

在 repo 資料夾執行：

**macOS / Linux**

```sh
git pull
npm ci
npm run package
sh release/install.sh --zip release/billiards-chrome.zip
```

**Windows PowerShell**

```powershell
git pull
npm ci
npm run package
powershell -File .\release\install.ps1 -Zip .\release\billiards-chrome.zip
```

腳本會打開 `chrome://extensions`，在這個擴充功能上點「重新載入」。

### 從 GitHub Release 安裝

發布 [GitHub Release](https://github.com/YNCBearz/chrome-extension-billiards/releases) 後，就不必 clone 或安裝 Node.js。只要下載對應的安裝腳本，腳本會下載並解壓縮最新版本。

**macOS / Linux**

```sh
sh install.sh YNCBearz/chrome-extension-billiards
```

**Windows PowerShell**

```powershell
powershell -File .\install.ps1 -Repo YNCBearz/chrome-extension-billiards
```

## 開發與玩法

- [本機建置與打包](spec/architecture.md#本機建置)
- [玩法與操作](spec/gameplay.md)
- [完整規格與目前狀態](spec/README.md)
