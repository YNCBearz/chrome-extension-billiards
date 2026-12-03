[CmdletBinding(DefaultParameterSetName = 'Download')]
param(
    [Parameter(Mandatory, Position = 0, ParameterSetName = 'Download')]
    [ValidatePattern('^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$')]
    [string] $Repo,
    [Parameter(Position = 1, ParameterSetName = 'Download')]
    [ValidatePattern('^[a-zA-Z0-9_.-]+$')]
    [string] $Tag,
    [Parameter(Mandatory, ParameterSetName = 'Local')]
    [string] $Zip
)

$ErrorActionPreference = 'Stop'
$parent = if ($env:BILLIARDS_INSTALL_ROOT) {
    $env:BILLIARDS_INSTALL_ROOT
} else {
    Join-Path $env:LOCALAPPDATA 'DoReMiBilliards'
}
New-Item -ItemType Directory -Path $parent -Force | Out-Null
$parent = (Resolve-Path -LiteralPath $parent).Path
$destination = Join-Path $parent 'extension'
$staging = Join-Path $parent ('.install.' + [guid]::NewGuid().ToString('N'))
$next = Join-Path $staging 'next'
$previous = Join-Path $staging 'previous'
New-Item -ItemType Directory -Path $staging -Force | Out-Null

try {
    if ($PSCmdlet.ParameterSetName -eq 'Local') {
        $archive = (Resolve-Path -LiteralPath $Zip).Path
    } else {
        if ($Repo -match '(^|/)\.{1,2}(/|$)' -or $Tag -match '^\.{1,2}$') {
            throw 'Use a GitHub owner/repository and an optional release tag.'
        }
        $release = if ($Tag) { "download/$Tag" } else { 'latest/download' }
        $url = "https://github.com/$Repo/releases/$release/billiards-chrome.zip"
        $archive = Join-Path $staging 'billiards-chrome.zip'
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive
    }

    Expand-Archive -LiteralPath $archive -DestinationPath $next
    foreach ($file in @('manifest.json', 'index.html', 'background.js')) {
        if (!(Test-Path -PathType Leaf -LiteralPath (Join-Path $next $file))) {
            throw 'The ZIP does not contain the built extension.'
        }
    }
    $firstInstall = !(Test-Path -PathType Container -LiteralPath $destination)
    if (!$firstInstall) {
        Move-Item -LiteralPath $destination -Destination $previous
    }
    Move-Item -LiteralPath $next -Destination $destination

    Write-Output "Install folder:`n$parent"
    Write-Output 'First install: open chrome://extensions and turn on Developer mode.'
    Write-Output 'Drag the extension folder onto that page, or select it with Load unpacked.'
    Write-Output 'Update: open chrome://extensions and click Reload on the extension.'

    if ($env:BILLIARDS_NO_OPEN -ne '1') {
        try {
            Start-Process -FilePath 'chrome' -ArgumentList 'chrome://extensions'
            Write-Output "`nOpened chrome://extensions in Chrome."
        } catch {
            Write-Output "`nCould not open Chrome; open chrome://extensions yourself."
        }
        if ($firstInstall) {
            try {
                Set-Clipboard -Value $destination
                Write-Output 'The extension folder path is on the clipboard. Paste it into the Load unpacked dialog.'
            } catch {}
            try { Start-Process -FilePath 'explorer.exe' -ArgumentList "`"$parent`"" } catch {}
        }
    }
} finally {
    if (!(Test-Path -LiteralPath $destination) -and (Test-Path -LiteralPath $previous)) {
        Move-Item -LiteralPath $previous -Destination $destination
    }
    Remove-Item -LiteralPath $staging -Recurse -Force
}
