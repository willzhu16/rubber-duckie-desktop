$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$directory = Join-Path $root 'desktop/bin'
[void][IO.Directory]::CreateDirectory($directory)
foreach ($name in @('process-job', 'push-to-talk')) {
    $target = Join-Path $directory "duckie-$name.exe"
    $temporary = Join-Path $directory (([Guid]::NewGuid().ToString()) + '.exe')
    try {
        Add-Type -Path (Join-Path $root "desktop/$name.cs") -OutputAssembly $temporary -OutputType ConsoleApplication
        Move-Item -LiteralPath $temporary -Destination $target -Force
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    }
}
