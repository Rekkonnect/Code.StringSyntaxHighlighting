[CmdletBinding()]
param(
    [switch]$SkipPackage
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Push-Location $root
try {
    if (-not $SkipPackage) {
        $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
        & $npm run package
        if ($LASTEXITCODE -ne 0) {
            throw "vsce package failed with exit code $LASTEXITCODE"
        }
    }

    $package = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
    $vsix = Join-Path $root "string-syntax-colorizer-$($package.version).vsix"
    if (-not (Test-Path $vsix)) {
        throw "VSIX not found: $vsix"
    }

    $code = (Get-Command code -ErrorAction Stop).Source
    & $code --install-extension $vsix --force
    if ($LASTEXITCODE -ne 0) {
        throw "code --install-extension failed with exit code $LASTEXITCODE"
    }

    Write-Host "Installed $($package.version) from $vsix."
    Write-Host 'Reload existing VS Code windows (Developer: Reload Window) to pick up the update.'
}
finally {
    Pop-Location
}
