[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source

Push-Location $root
try {
    & $npm run clean
    if ($LASTEXITCODE -ne 0) { throw 'clean failed' }

    & $npm run compile
    if ($LASTEXITCODE -ne 0) { throw 'compile failed' }

    node (Join-Path $root 'out\test\screenshots\runTest.js')
    if ($LASTEXITCODE -ne 0) { throw 'screenshot test host failed' }
}
finally {
    Pop-Location
}
