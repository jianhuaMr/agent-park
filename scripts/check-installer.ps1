<#
  What a person does with the Windows installer, end to end, on a throw-away machine (CI only):
  install it, start the installed app, install over it, uninstall it, look at what is left.

    pwsh scripts/check-installer.ps1 -Pictures artifacts/screenshots/windows

  1. the installer in release/ installs without questions and without administrator rights, with
     its shortcuts and its entry in Windows' list of apps;
  2. the installed app starts in an isolated profile and its main window draws the park
     (scripts/smoke-packaged.mjs): once as on the very first start, once with the demo people.
     Software WebGL is used only when the machine has no usable WebGL 2 of its own;
  3. installed again over itself, precise mode's entries in Claude Code's settings.json stay;
  4. uninstalled, the program, the shortcuts, the list entry and the login item are gone, and so
     are this app's own entries in settings.json; the user's and Agent Office's are untouched.
#>
param([string]$Pictures = 'artifacts/screenshots/windows')

$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'This installs and uninstalls Agent Park for the current user. It runs on CI machines only.' }

$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

function Say([string]$text) { Write-Host "[installer] $text" }
function Assert([bool]$ok, [string]$text) {
  if (-not $ok) { throw "FAILED: $text" }
  Say "ok: $text"
}
function Wait-Until([scriptblock]$probe, [int]$seconds) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) {
    if (& $probe) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return [bool](& $probe)
}
function Get-Entry {
  Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Agent Park*' }
}
function Install-App([string]$file) {
  $p = Start-Process -FilePath $file -ArgumentList '/S' -PassThru -Wait
  Assert ($p.ExitCode -eq 0) "the installer ends with 0 (got $($p.ExitCode))"
}

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$setup = Join-Path $root "release\Agent-Park-$version-setup.exe"
Assert (Test-Path $setup) "there is an installer called Agent-Park-$version-setup.exe"
Say ("size: {0:N1} MB" -f ((Get-Item $setup).Length / 1MB))
Assert ($null -eq (Get-Entry)) 'Agent Park is not installed yet'

# ---------------------------------------------------------------- install
Install-App $setup
Assert (Wait-Until { $null -ne (Get-Entry) } 30) 'it is in the list of installed apps'
$entry = Get-Entry
Assert ($entry.DisplayVersion -eq $version) "the list says version $version"
Assert ($entry.UninstallString -match '^"([^"]+)"') 'the list knows the uninstaller'
$uninstaller = $Matches[1]
$dir = Split-Path $uninstaller -Parent
$exe = Join-Path $dir 'Agent Park.exe'
Assert ($dir.StartsWith($env:LOCALAPPDATA, [StringComparison]::OrdinalIgnoreCase)) "installed for this user only: $dir"
Assert (Test-Path $exe) 'Agent Park.exe is there'
$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Agent Park.lnk'
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Agent Park.lnk'
Assert (Test-Path $desktop) 'there is a desktop shortcut'
Assert (Test-Path $menu) 'there is a start menu shortcut'

# ---------------------------------------------------------------- run
New-Item -ItemType Directory -Force $Pictures | Out-Null
$soft = @()
function Start-Installed([string]$name, [string[]]$options) {
  $all = @('scripts/smoke-packaged.mjs', $exe, '--park', '--seconds', '25', '--shot', "$Pictures/$name.png", '--desktop-shot', "$Pictures/$name-screen.png") + $options
  if ($script:soft.Count) { $all += @('--') + $script:soft }
  & node @all | Out-Host
  return $LASTEXITCODE
}
$code = Start-Installed 'first-start' @()
if ($code -eq 3) {
  Say 'this machine has no usable WebGL 2 of its own: again with software WebGL'
  $soft = @('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  $code = Start-Installed 'first-start' @()
}
Assert ($code -eq 0) 'the installed app starts and draws the park (first start)'
$code = Start-Installed 'demo' @('--demo')
Assert ($code -eq 0) 'the installed app starts and draws the park (demo people)'

# ---------------------------------------------------------------- over itself, then away
$claude = Join-Path ([IO.Path]::GetTempPath()) ("agent-park-check-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $claude | Out-Null
$settings = Join-Path $claude 'settings.json'
$user = '{ "hooks": [ { "type": "command", "command": "echo done" } ] }'
$office = '{ "hooks": [ { "type": "http", "url": "http://127.0.0.1:47821/hooks/another-app-token_0123456789", "timeout": 2 } ] }'
$park = '{ "hooks": [ { "type": "http", "url": "http://127.0.0.1:47831/park-hooks/check-token_0123456789", "timeout": 2 } ] }'
$without = "{`n  `"model`": `"sonnet`",`n  `"hooks`": {`n    `"Stop`": [ $user, $office ]`n  }`n}`n"
$with = "{`n  `"model`": `"sonnet`",`n  `"hooks`": {`n    `"Stop`": [ $user, $office, $park ]`n  }`n}`n"
[IO.File]::WriteAllText($settings, $with)
$env:CLAUDE_CONFIG_DIR = $claude
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }
New-ItemProperty $run -Name 'com.agentpark.app' -Value "`"$exe`" --hidden" -Force | Out-Null

Install-App $setup
Assert (Wait-Until { (Test-Path $exe) -and $null -ne (Get-Entry) } 30) 'installed again over itself, it is still there'
Assert ([IO.File]::ReadAllText($settings) -ceq $with) 'an upgrade leaves the precise mode entries alone'
Assert ($null -ne (Get-ItemProperty $run).PSObject.Properties['com.agentpark.app']) 'an upgrade leaves the login item alone'

# the uninstaller copies itself away and returns at once: wait for what it does
Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
Assert (Wait-Until { -not (Test-Path $exe) -and $null -eq (Get-Entry) } 90) 'uninstalled: the program and its list entry are gone'
Assert (Wait-Until { -not (Test-Path $dir) } 30) 'uninstalled: its folder is gone'
Assert (-not (Test-Path $desktop) -and -not (Test-Path $menu)) 'uninstalled: the shortcuts are gone'
Assert ($null -eq (Get-ItemProperty $run).PSObject.Properties['com.agentpark.app']) 'uninstalled: the login item is gone'
$left = [IO.File]::ReadAllText($settings)
if ($left -cne $without) { Say "settings.json now:`n$left" }
Assert ($left -ceq $without) 'uninstalled: only our entries left settings.json, everything else byte for byte'
Assert (-not (Get-Process 'Agent Park' -ErrorAction SilentlyContinue)) 'nothing of it is running'
Remove-Item -Recurse -Force $claude
Say 'all good'
