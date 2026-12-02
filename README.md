# DoReMi 撞球小教室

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

安裝腳本會解壓縮，並印出擴充功能的安裝資料夾。

### 在 Chrome 載入（只有第一次）

1. 開啟 `chrome://extensions`
2. 打開右上角「開發人員模式」
3. 點「載入未封裝項目」，選擇安裝腳本印出的資料夾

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

然後到 `chrome://extensions`，在這個擴充功能上點「重新載入」。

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
