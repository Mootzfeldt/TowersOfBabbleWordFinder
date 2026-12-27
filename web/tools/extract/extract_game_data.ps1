# Rebuilds web/data/levels.bin.gz, semantic_bare.bin.gz and mystery_defs.json from an installed copy
# of Towers of Babble. Windows only (uses the .NET Framework compiler that ships with Windows).
# The game folder is only read. Run after a game update, from the repository root:
#   powershell -ExecutionPolicy Bypass -File web\tools\extract\extract_game_data.ps1
param(
  [string]$Game = "${env:ProgramFiles(x86)}\Steam\steamapps\common\Towers of Babble",
  [ValidateSet('all','levels','semantic')][string]$Only = 'all',
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
$data = Join-Path $Game 'TowersOfBabble_Data'
$out = if ($Out) { $Out } else { (Resolve-Path (Join-Path $PSScriptRoot '..\..\data')).Path }
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'tob_extract'
New-Item -ItemType Directory -Force $tmp | Out-Null
Copy-Item "$data\Managed\*.dll" $tmp -Force
# These come from Windows' own .NET; the game's copies only work inside Unity.
Get-ChildItem $tmp -Filter *.dll | Where-Object { $_.Name -match '^(mscorlib|System.*|Microsoft.*|Mono.*)\.dll$' } | Remove-Item
$exe = Join-Path $tmp 'ExtractLevels.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /platform:x64 /r:System.Web.Extensions.dll "/out:$exe" (Join-Path $PSScriptRoot 'ExtractLevels.cs')
if ($LASTEXITCODE) { throw 'Compile failed' }
& $exe $tmp $data $out $Only
if ($LASTEXITCODE) { throw 'Extraction failed' }
