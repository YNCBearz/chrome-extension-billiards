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
    Join-Path $env:LOCALAPPDATA 'NineBallPractice'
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
    if (Test-Path -PathType Container -LiteralPath $destination) {
        Move-Item -LiteralPath $destination -Destination $previous
    }
    Move-Item -LiteralPath $next -Destination $destination

    Write-Output "Chrome extension folder:`n$destination"
    Write-Output 'First install: open chrome://extensions, turn on Developer mode, and choose Load unpacked.'
    Write-Output 'Update: open chrome://extensions and click Reload on the extension.'
} finally {
    if (!(Test-Path -LiteralPath $destination) -and (Test-Path -LiteralPath $previous)) {
        Move-Item -LiteralPath $previous -Destination $destination
    }
    Remove-Item -LiteralPath $staging -Recurse -Force
}
