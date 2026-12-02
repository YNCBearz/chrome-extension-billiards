# DoReMi 撞球小教室

桌面 Chrome 的離線單人 3D 九號球練習。

## 用終端機安裝

把 `billiards-chrome.zip` 和對應的安裝腳本放在同一個資料夾，切換到該資料夾後執行。

**macOS / Linux**

```sh
sh install.sh --zip billiards-chrome.zip
```

**Windows PowerShell**

```powershell
powershell -File .\install.ps1 -Zip .\billiards-chrome.zip
```

腳本會解壓縮並印出安裝路徑。首次安裝時，在 Chrome 開啟 `chrome://extensions`，打開「開發人員模式」，點「載入未封裝項目」，選擇腳本印出的資料夾。更新時，對新 ZIP 再執行一次腳本，然後在同一頁點「重新載入」。

### 從 GitHub 下載並安裝

正式版本開放公開下載後，可以只下載對應的安裝腳本，讓腳本下載並解壓最新版。 [GitHub Releases](https://github.com/YNCBearz/chrome-extension-billiards/releases)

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
