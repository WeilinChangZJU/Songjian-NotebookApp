$ErrorActionPreference = 'Stop'
$payload = Join-Path $PSScriptRoot 'dist\app'
$target = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Songjian'
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
$link = Join-Path $desktop '松笺.lnk'
$exe = Join-Path $target 'Songjian.exe'
if (-not (Test-Path -LiteralPath (Join-Path $payload 'Songjian.exe'))) { throw '请先生成 dist/app 目录。' }
$shell = New-Object -ComObject WScript.Shell
$stage = Join-Path $target ('Songjian-' + [Guid]::NewGuid().ToString('N') + '.lnk')
if (Test-Path -LiteralPath $link) {
    $folder = (New-Object -ComObject Shell.Application).NameSpace($desktop)
    if ($folder.ParseName('松笺.lnk').GetLink.Path -ne $exe) { throw '桌面已有其他同名快捷方式。' }
}
if ((Test-Path -LiteralPath $target) -and -not ((Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath (Join-Path $target 'Songjian.dll')))) { throw '安装位置已有其他文件。' }
if (Get-Process -Name Songjian -ErrorAction SilentlyContinue) { throw '请先关闭松笺再更新。' }
New-Item -ItemType Directory -Force -Path $target | Out-Null
Get-ChildItem -LiteralPath $payload | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $target -Recurse -Force }
foreach ($file in (Get-ChildItem -LiteralPath $payload -File -Recurse)) {
    $dest = Join-Path $target ([IO.Path]::GetRelativePath($payload,$file.FullName))
    if ((Get-FileHash -LiteralPath $dest).Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash) {throw "复制失败 $dest"}
}
$shortcut = $shell.CreateShortcut($stage)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $target
$shortcut.IconLocation = "$exe,0"
$shortcut.Description = 'Songjian - Unicode TXT'
$shortcut.Save()
if ($shell.CreateShortcut($stage).TargetPath -ne $exe) {throw '快捷方式创建失败。'}
[IO.File]::Move($stage,$link,$true)
$folder = (New-Object -ComObject Shell.Application).NameSpace($desktop)
if ($folder.ParseName('松笺.lnk').GetLink.Path -ne $exe) { throw '快捷方式验证失败。' }
Write-Output $link
Write-Output $exe
