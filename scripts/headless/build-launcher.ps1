[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$OutDir
)

# Compiles PrivateDesktop.cs into <OutDir>\PrivateDesktop.exe with the .NET Framework 4
# C# compiler that ships with Windows. No SDK, NuGet package or install is needed, and the
# binary is rebuilt on every run so it can never be stale. Binaries are not committed.
$ErrorActionPreference = 'Stop'

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) {
    throw "The .NET Framework 4 C# compiler was not found at $csc."
}

$source = Join-Path $PSScriptRoot 'PrivateDesktop.cs'
$exe = Join-Path $OutDir 'PrivateDesktop.exe'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

& $csc /nologo /target:exe /platform:anycpu /optimize+ /reference:System.Drawing.dll "/out:$exe" $source
if ($LASTEXITCODE -ne 0) {
    throw "csc failed with exit code $LASTEXITCODE while building $source."
}

Write-Host "Built $exe"
